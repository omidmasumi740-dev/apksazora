const DIRTY_KEY = 'sazora-sync-dirty'
const DIRTY_KEYS_KEY = 'sazora-sync-dirty-keys'
const SEEN_KEY = 'sazora-sync-seen'
const MAX_KEYS_PER_TABLE = 2000

export interface SyncDirtyChange {
  table: string
  key?: number | string
  all?: boolean
}

export interface SyncDirtyTable {
  all: boolean
  keys: (number | string)[]
}

export type SyncDirtyKeys = Record<string, SyncDirtyTable>

const memoryDirtyKeys = new Map<string, SyncDirtyKeys>()

function scopedKey(key: string, userId?: string): string {
  return userId ? `${key}-${userId}` : key
}

function emptyTable(): SyncDirtyTable {
  return { all: false, keys: [] }
}

export function readSyncDirtyKeys(userId?: string): SyncDirtyKeys {
  const scoped = scopedKey('', userId)
  const memory = memoryDirtyKeys.get(scoped)
  if (memory) return memory
  try {
    const raw = localStorage.getItem(scopedKey(DIRTY_KEYS_KEY, userId))
    if (!raw) return {}
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const clean: SyncDirtyKeys = {}
    for (const [table, value] of Object.entries(parsed)) {
      if (!value || typeof value !== 'object') continue
      const item = value as { all?: unknown; keys?: unknown }
      clean[table] = {
        all: item.all === true,
        keys: Array.isArray(item.keys)
          ? item.keys.filter((key): key is number | string => typeof key === 'number' || typeof key === 'string')
          : [],
      }
    }
    return clean
  } catch {
    return {}
  }
}

export function markSyncDirty(userId?: string, changes?: SyncDirtyChange[]): void {
  try {
    const key = scopedKey(DIRTY_KEY, userId)
    const version = Number(localStorage.getItem(key) || 0) || 0
    localStorage.setItem(key, String(version + 1))

    const scoped = scopedKey('', userId)
    const dirty = readSyncDirtyKeys(userId)
    if (!changes?.length) {
      dirty['*'] = { all: true, keys: [] }
    } else {
      for (const change of changes) {
        if (!change.table) continue
        const table = (dirty[change.table] ??= emptyTable())
        if (change.all || table.all) {
          table.all = true
          table.keys = []
          continue
        }
        if (typeof change.key === 'number' || typeof change.key === 'string') {
          if (!table.keys.includes(change.key)) table.keys.push(change.key)
          if (table.keys.length > MAX_KEYS_PER_TABLE) {
            table.all = true
            table.keys = []
          }
        } else {
          table.all = true
          table.keys = []
        }
      }
    }
    memoryDirtyKeys.set(scoped, dirty)
    localStorage.setItem(scopedKey(DIRTY_KEYS_KEY, userId), JSON.stringify(dirty))
  } catch {
    /* ignore */
  }
}

export function syncDirtyVersion(userId?: string): number {
  try {
    return Number(localStorage.getItem(scopedKey(DIRTY_KEY, userId)) || 0) || 0
  } catch {
    return 0
  }
}

export function clearSyncDirty(userId?: string, expectedVersion?: number): void {
  try {
    if (expectedVersion !== undefined && syncDirtyVersion(userId) !== expectedVersion) return
    localStorage.removeItem(scopedKey(DIRTY_KEY, userId))
    localStorage.removeItem(scopedKey(DIRTY_KEYS_KEY, userId))
    memoryDirtyKeys.delete(scopedKey('', userId))
  } catch {
    /* ignore */
  }
}

export function isSyncDirty(userId?: string): boolean {
  return syncDirtyVersion(userId) > 0
}

export function seenCloudStamp(userId?: string): string {
  try {
    return localStorage.getItem(scopedKey(SEEN_KEY, userId)) ?? ''
  } catch {
    return ''
  }
}

export function setSeenCloudStamp(stamp: string, userId?: string): void {
  try {
    localStorage.setItem(scopedKey(SEEN_KEY, userId), stamp)
  } catch {
    /* ignore */
  }
}
