import { useEffect } from 'react'
import Dexie, { type ObservabilitySet } from 'dexie'
import { useAuth } from '../auth/AuthProvider'
import { db, mergeAll, replaceTablesFromPayload } from '../db/schema'
import i18n from '../i18n'
import { toast } from '../ui/toast'
import { applyBackupProfile, PROFILE_EVENT } from './profile'
import {
  CloudError,
  backupToCloud,
  inspectLatestBackup,
  listCloudBackups,
  markCloudSynced,
  pruneOldestAny,
  pruneOwnBackups,
} from './cloudBackup'
import { SUPABASE_URL } from './supabase'
import {
  markSyncDirty,
  readSyncDirtyKeys,
  seenCloudStamp,
  setSeenCloudStamp,
  syncDirtyVersion,
  type SyncDirtyChange,
} from './syncState'

const INTERVAL_MS = 10 * 60 * 1000
const MIN_GAP_MS = 60 * 1000
const CHANGE_DEBOUNCE_MS = 30 * 1000

const SYNCED_TABLES = new Set([
  'spaces',
  'projects',
  'tasks',
  'workers',
  'attendances',
  'payments',
  'financeEntries',
  'stages',
  'projectPhotos',
  'dayLogs',
  'rateItems',
  'measurements',
  'transactions',
  'budgets',
  'funds',
  'assets',
  'prices',
])

let running: string | null = null
let applyingCloud = false
let dirtyTimer: number | undefined
let offlineToastAt = 0
let needKeyToastAt = 0
const lastAttempts = new Map<string, number>()

interface Session {
  uid: string
  email: string | null
  getToken: () => Promise<string | null>
}

interface RangeNode {
  d?: number
  from?: unknown
  to?: unknown
  l?: RangeNode | null
  r?: RangeNode | null
}

function dirtyChanges(parts: ObservabilitySet): SyncDirtyChange[] {
  const prefix = `idb://${db.name}/`
  const tables = new Map<string, { all: boolean; keys: Set<number | string>; primary: boolean }>()

  const visit = (node: RangeNode | null | undefined, table: string): void => {
    if (!node || node.d === 0) return
    const entry = tables.get(table)!
    if (
      (typeof node.from === 'number' || typeof node.from === 'string') &&
      node.from === node.to
    ) {
      entry.keys.add(node.from)
    } else {
      entry.all = true
    }
    visit(node.l, table)
    visit(node.r, table)
  }

  for (const part of Object.keys(parts)) {
    if (!part.startsWith(prefix)) continue
    const rest = part.slice(prefix.length)
    const slash = rest.indexOf('/')
    const table = slash < 0 ? rest : rest.slice(0, slash)
    if (!SYNCED_TABLES.has(table)) continue
    const entry = tables.get(table) ?? { all: false, keys: new Set<number | string>(), primary: false }
    tables.set(table, entry)
    if (slash < 0) {
      entry.all = true
      continue
    }
    if (rest.slice(slash + 1) !== '') continue
    entry.primary = true
    visit(parts[part] as RangeNode, table)
  }

  const changes: SyncDirtyChange[] = []
  for (const [table, entry] of tables) {
    if (entry.all || !entry.primary) {
      changes.push({ table, all: true })
      continue
    }
    for (const key of entry.keys) changes.push({ table, key })
  }
  return changes
}

function scheduleDirtySync(session: Session): void {
  window.clearTimeout(dirtyTimer)
  dirtyTimer = window.setTimeout(() => {
    const retry = () => {
      if (running) {
        dirtyTimer = window.setTimeout(retry, MIN_GAP_MS)
      } else {
        void syncNow(session, true)
      }
    }
    retry()
  }, CHANGE_DEBOUNCE_MS)
}

function notifyOffline(): void {
  const now = Date.now()
  if (now - offlineToastAt < 10 * 60 * 1000) return
  offlineToastAt = now
  toast(i18n.t('settings.cloudAutoOffline'))
}

function notifyNeedKey(): void {
  const now = Date.now()
  if (now - needKeyToastAt < 30 * 60 * 1000) return
  needKeyToastAt = now
  toast(i18n.t('settings.cloudAutoNeedKey'))
}

/* دسترسی واقعی به اینترنت؛ navigator.onLine می‌تواند با وای‌فای بدون اینترنت true باشد. */
let netState = { at: 0, ok: false }
async function ensureInternet(force = false): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false
  if (!force && Date.now() - netState.at < 10_000) return netState.ok
  const ctrl = new AbortController()
  const timer = window.setTimeout(() => ctrl.abort(), 5000)
  let ok = false
  try {
    // no-cors: هر پاسخ شبکه‌ای یعنی اینترنت هست؛ CORS مانع تشخیص نمی‌شود
    await fetch(`${SUPABASE_URL}/auth/v1/health`, {
      mode: 'no-cors',
      cache: 'no-store',
      signal: ctrl.signal,
    })
    ok = true
  } catch {
    ok = false
  } finally {
    window.clearTimeout(timer)
  }
  netState = { at: Date.now(), ok }
  return ok
}

let retryTimer: number | undefined
function scheduleRetry(session: Session): void {
  window.clearTimeout(retryTimer)
  retryTimer = window.setTimeout(() => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
    void syncNow(session, true)
  }, 45_000)
}

async function uploadNow(
  session: Session,
  token: string,
): Promise<'ok' | 'offline' | 'needkey' | 'error'> {
  const attempt = async (): Promise<'ok'> => {
    await backupToCloud(session.uid, token, session.email)
    void pruneOwnBackups(session.uid, token, 40).catch(() => undefined)
    return 'ok'
  }
  try {
    return await attempt()
  } catch (err) {
    if (err instanceof CloudError) {
      if (err.code === 'offline' || err.code === 'timeout') {
        notifyOffline()
        return 'offline'
      }
      if (err.code === 'need_key' || err.code === 'wrong_key' || err.code === 'bad_key') {
        notifyNeedKey()
        return 'needkey'
      }
      if (err.code === 'storage_full') {
        try {
          await pruneOldestAny(session.uid, token, 8)
          return await attempt()
        } catch (err2) {
          if (err2 instanceof CloudError) {
            if (err2.code === 'offline' || err2.code === 'timeout') {
              notifyOffline()
              return 'offline'
            }
            if (err2.code === 'need_key' || err2.code === 'wrong_key' || err2.code === 'bad_key') {
              notifyNeedKey()
              return 'needkey'
            }
            console.warn('SAZORA sync upload:', err2.code)
          }
          return 'error'
        }
      }
      console.warn('SAZORA sync upload:', err.code)
    }
    return 'error'
  }
}

/**
 * ابتدا اینترنت و سپس تغییرات ابر بررسی می‌شود.
 * اگر تغییری محلی در انتظار ارسال نباشد، ابر مرجع است و جایگزینی کامل انجام می‌شود
 * (حذف‌ها هم به موبایل منتقل می‌شوند)؛ با تغییر محلی، ادغام محافظه‌کارانه انجام می‌شود.
 */
export async function syncNow(session: Session | null, force = false): Promise<void> {
  if (!session || running) return
  const now = Date.now()
  if (!force && now - (lastAttempts.get(session.uid) ?? 0) < MIN_GAP_MS) return

  running = session.uid
  lastAttempts.set(session.uid, now)
  let cloudEmpty = false

  try {
    const token = await session.getToken()
    if (!token) return
    if (!(await ensureInternet(force))) {
      notifyOffline()
      scheduleRetry(session)
      return
    }
    window.clearTimeout(retryTimer)

    try {
      const list = await listCloudBackups(session.uid, token)
      const top = list[0] ?? null
      cloudEmpty = !top
      if (top) {
        const seen = seenCloudStamp(session.uid)
        if (top.stamp !== seen) {
          const latest = await inspectLatestBackup(session.uid, token, undefined, list)
          if (latest) {
            const dirty = syncDirtyVersion(session.uid) > 0
            const preserveKeys = dirty ? readSyncDirtyKeys(session.uid) : undefined
            const newer = !!seen && latest.item.stamp > seen
            applyingCloud = true
            try {
              if (!dirty && newer) {
                /* نسخهٔ فعال تغییر محلی ندارد؛ آخرین وضعیت ابر دقیقاً اعمال می‌شود */
                await replaceTablesFromPayload(latest.payload)
                applyBackupProfile((latest.payload as { profile?: unknown }).profile)
              } else {
                await mergeAll(latest.payload, {
                  overwrite: !seen || newer,
                  preserveKeys,
                })
                if ((!seen || newer) && !preserveKeys?.profile?.all) {
                  applyBackupProfile((latest.payload as { profile?: unknown }).profile)
                }
              }
              setSeenCloudStamp(latest.item.stamp, session.uid)
              markCloudSynced()
            } finally {
              applyingCloud = false
            }
          }
        }
      }
    } catch (err) {
      if (err instanceof CloudError) {
        if (err.code === 'offline' || err.code === 'timeout') {
          notifyOffline()
          scheduleRetry(session)
          return
        }
        if (err.code === 'need_key' || err.code === 'wrong_key' || err.code === 'bad_key') {
          notifyNeedKey()
          return
        }
        if (err.code === 'no_backup') cloudEmpty = true
        else if (err.code === 'session_expired' || err.code === 'rate_limit' || err.code === 'schema_newer') return
        else {
          console.warn('SAZORA sync merge:', err.code)
        }
      } else {
        console.warn('SAZORA sync merge:', err)
      }
    }

    if (cloudEmpty || syncDirtyVersion(session.uid) > 0) {
      const up = await uploadNow(session, token)
      if (up !== 'ok') {
        if (up === 'offline') scheduleRetry(session)
        return
      }
    }
  } finally {
    if (running === session.uid) running = null
  }
}

export function useCloudAutoBackup(): void {
  const auth = useAuth()
  const uid = auth.cloud?.userId ?? null
  const email = auth.cloud?.email ?? null
  const getToken = auth.getToken
  const session: Session | null = uid ? { uid, email, getToken } : null

  useEffect(() => {
    if (!session) return
    void syncNow(session, true)
    const timer = window.setInterval(() => void syncNow(session), INTERVAL_MS)
    const onOnline = () => void syncNow(session, true)
    const onVisible = () => {
      if (document.visibilityState === 'visible') void syncNow(session)
    }
    window.addEventListener('online', onOnline)
    document.addEventListener('visibilitychange', onVisible)

    let appListener: { remove: () => void } | undefined
    let disposed = false
    void (async () => {
      try {
        const { App } = await import('@capacitor/app')
        const handle = await App.addListener('appStateChange', ({ isActive }) => {
          if (isActive) void syncNow(session, true)
        })
        if (disposed) void handle.remove()
        else appListener = handle
      } catch {
        /* وب — نادیده */
      }
    })()

    return () => {
      disposed = true
      window.clearInterval(timer)
      window.clearTimeout(retryTimer)
      window.removeEventListener('online', onOnline)
      document.removeEventListener('visibilitychange', onVisible)
      void appListener?.remove()
    }
  }, [uid, email, getToken])

  useEffect(() => {
    if (!session) return
    const changes = Dexie.on('storagemutated')
    const onMutated = (parts: ObservabilitySet) => {
      if (applyingCloud) return
      const changed = dirtyChanges(parts)
      if (!changed.length) return
      markSyncDirty(session.uid, changed)
      scheduleDirtySync(session)
    }
    const onProfileChanged = () => {
      if (applyingCloud) return
      markSyncDirty(session.uid, [{ table: 'profile', all: true }])
      scheduleDirtySync(session)
    }
    changes.subscribe(onMutated)
    window.addEventListener(PROFILE_EVENT, onProfileChanged)
    return () => {
      changes.unsubscribe(onMutated)
      window.removeEventListener(PROFILE_EVENT, onProfileChanged)
      window.clearTimeout(dirtyTimer)
    }
  }, [uid, email, getToken])
}
