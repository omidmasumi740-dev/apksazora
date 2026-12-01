import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  clearDataTables,
  db,
  exportAll,
  mergeAll,
  wipeAll,
  type AutoBackup,
} from '../../db/schema'
import { seed } from '../../db/seed'
import { faDigits } from '../../lib/format'
import { downloadJSON } from '../../lib/download'
import { formatJalali, toJalali } from '../../lib/jalali'
import { isAndroid, saveBlobFile, saveTextToAppFolder } from '../../lib/native'
import { chooseFolder, hasDesktopBridge, saveFileToFolder } from '../../lib/updater'
import {
  AUTO_EVERY_MS,
  backupFileName,
  lastManualBackupAt,
  listAutoBackups,
  markBackupNow,
  saveAutoBackup,
} from '../../lib/backupStore'
import { useAuth } from '../../auth/AuthProvider'
import { useSettings } from '../../store/settings'
import { Chip } from '../../ui/components'
import { BottomSheet } from '../../ui/sheet'
import { toast } from '../../ui/toast'
import { SubPage } from './parts'

const WEEK_MS = 7 * 24 * 60 * 60 * 1000

function jalaliOf(ts: number): string {
  return faDigits(formatJalali(toJalali(new Date(ts))))
}

function timeOf(ts: number): string {
  const d = new Date(ts)
  return faDigits(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`)
}

interface PendingRestore {
  payload: unknown
  label: string
  source: 'file' | 'auto'
}

export default function DataPage() {
  const { t } = useTranslation()
  const s = useSettings()
  const { status: authStatus } = useAuth()
  const nav = useNavigate()
  const android = isAndroid()
  const fileRef = useRef<HTMLInputElement>(null)

  const [sheet, setSheet] = useState<'save' | 'restore' | 'auto' | null>(null)
  const [pending, setPending] = useState<PendingRestore | null>(null)
  const [mode, setMode] = useState<'replace' | 'merge'>('replace')
  const [busy, setBusy] = useState(false)
  const [autoList, setAutoList] = useState<AutoBackup[] | null>(null)
  const [lastAt, setLastAt] = useState<number | null>(() => lastManualBackupAt())

  const autoCount = useLiveQuery(() => db.autoBackups.count(), [], 0)
  const latestAuto = useLiveQuery(() => db.autoBackups.orderBy('at').last(), [])

  useEffect(() => {
    if (sheet !== 'auto') return
    let alive = true
    void listAutoBackups().then((rows) => {
      if (alive) setAutoList(rows)
    })
    return () => {
      alive = false
    }
  }, [sheet, autoCount])

  async function buildJson(): Promise<{ data: unknown; text: string; name: string }> {
    const data = await exportAll()
    return { data, text: JSON.stringify(data, null, 2), name: backupFileName() }
  }

  function doneSaved() {
    markBackupNow()
    setLastAt(Date.now())
    setSheet(null)
    toast(t('settings.backupSaved'))
  }

  async function doSaveFile() {
    if (busy) return
    setBusy(true)
    try {
      const { data, text, name } = await buildJson()
      if (android) {
        const uri = await saveTextToAppFolder(name, text)
        doneSaved()
        if (uri) toast(t('settings.backupSavedInApp'))
      } else if (s.backupDir && hasDesktopBridge()) {
        const res = await saveFileToFolder(name, text, s.backupDir)
        if (!res.ok) await downloadJSON(data, name)
        doneSaved()
      } else {
        await downloadJSON(data, name)
        doneSaved()
      }
    } catch {
      toast(t('settings.backupFailed'))
    } finally {
      setBusy(false)
    }
  }

  async function doShareFile() {
    if (busy) return
    setBusy(true)
    try {
      const { text, name } = await buildJson()
      await saveBlobFile(name, new Blob([text], { type: 'application/json' }))
      doneSaved()
    } catch {
      toast(t('settings.backupFailed'))
    } finally {
      setBusy(false)
    }
  }

  async function onFile(file: File) {
    try {
      const payload: unknown = JSON.parse(await file.text())
      const p = payload as { app?: string; data?: unknown }
      if (!p || p.app !== 'sazora' || !p.data) throw new Error('invalid')
      setMode('replace')
      setPending({ payload, label: file.name, source: 'file' })
      setSheet(null)
    } catch {
      toast(t('settings.importError'))
    }
  }

  function pickAuto(b: AutoBackup) {
    try {
      const payload: unknown = JSON.parse(b.json)
      setMode('replace')
      setPending({
        payload,
        label: `${jalaliOf(b.at)} · ${timeOf(b.at)}`,
        source: 'auto',
      })
      setSheet(null)
    } catch {
      toast(t('settings.importError'))
    }
  }

  async function runRestore() {
    if (!pending || busy) return
    setBusy(true)
    try {
      const safety = JSON.stringify(await exportAll())
      await saveAutoBackup(safety)
      if (mode === 'replace') await clearDataTables()
      const stats = await mergeAll(pending.payload)
      const dropped = Object.values(stats.dropped).reduce((n, v) => n + v, 0)
      const note = dropped > 0 ? ` — ${t('settings.restoreDropped', { n: faDigits(dropped) })}` : ''
      toast(`${t('settings.restoreDone')}${note}`)
      setPending(null)
      setTimeout(() => window.location.reload(), 900)
    } catch {
      toast(t('settings.restoreFailed'))
      setBusy(false)
    }
  }

  async function toggleAuto() {
    const next = !s.autoBackup
    s.setAutoBackup(next)
    toast(next ? t('settings.autoOn') : t('settings.autoOff'))
    if (!next) return
    try {
      const last = await db.autoBackups.orderBy('at').last()
      if (!last || Date.now() - last.at > AUTO_EVERY_MS) await saveAutoBackup()
    } catch {
      /* ignore */
    }
  }

  async function pickFolder(kind: 'backup' | 'update') {
    if (!hasDesktopBridge()) {
      toast(t('settings.desktopOnly'))
      return
    }
    const p = await chooseFolder()
    if (!p) return
    if (kind === 'backup') s.setBackupDir(p)
    else s.setUpdateDir(p)
    toast(t('settings.folderSaved'))
  }

  async function doWipe() {
    if (!window.confirm(t('settings.wipeTitle'))) return
    if (!window.confirm(t('settings.wipeConfirm2'))) return
    await wipeAll()
    try {
      localStorage.removeItem('sazora-autobackup')
    } catch {
      /* ignore */
    }
    window.location.reload()
  }

  async function doReset() {
    if (!window.confirm(t('settings.resetConfirm'))) return
    if (!window.confirm(t('settings.sampleConfirm2'))) return
    await wipeAll()
    await seed()
    setTimeout(() => window.location.reload(), 600)
  }

  // نسخه‌های خودکار جدیدتر از آخرین بکاپ فایلی هم «بکاپ تازه» حساب می‌شوند
  const lastBackupTs = Math.max(lastAt ?? 0, latestAuto?.at ?? 0) || null
  const fresh = lastBackupTs != null && Date.now() - lastBackupTs < WEEK_MS
  const days = lastBackupTs != null ? Math.floor((Date.now() - lastBackupTs) / 86400000) : 0
  const statusLine = fresh
    ? t('settings.lastBackupAt', { date: jalaliOf(lastBackupTs!), time: timeOf(lastBackupTs!) })
    : lastBackupTs != null
      ? t('settings.daysSinceBackup', { n: faDigits(days) })
      : t('settings.neverBackedUp')

  return (
    <SubPage title={t('settings.dataRow')}>
      {/* ۱ · کارت وضعیت */}
      <div className="card p-4">
        <div className="flex flex-wrap items-center gap-3">
          <span
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-[15px] font-bold"
            style={{
              color: fresh ? 'var(--b-green)' : 'var(--b-amber)',
              background: `color-mix(in srgb, ${fresh ? 'var(--b-green)' : 'var(--b-amber)'} 12%, transparent)`,
            }}
          >
            {fresh ? '✓' : '!'}
          </span>
          <div className="min-w-[180px] flex-1">
            <div className="text-[13.5px] font-semibold">{t('settings.securityTitle')}</div>
            <div
              className="mt-0.5 text-[12.5px] leading-relaxed"
              style={{ color: fresh ? 'var(--b-green)' : 'var(--b-orange)' }}
            >
              {statusLine}
            </div>
          </div>
          {!fresh && (
            <button
              type="button"
              className="btn btn-primary !px-3 !py-2 text-[12.5px]"
              disabled={busy}
              onClick={() => void doSaveFile()}
            >
              {t('settings.backupNow')}
            </button>
          )}
        </div>
        {lastBackupTs == null && (
          <p className="mt-2.5 text-[11.5px] leading-relaxed text-muted">{t('settings.localOnly')}</p>
        )}
      </div>

      {/* ۲ · ذخیره و بازیابی */}
      <div className="grid gap-3">
        <button
          type="button"
          className="card flex min-h-[84px] w-full items-center gap-3 p-4 text-start transition-colors hover:border-accent"
          onClick={() => setSheet('save')}
        >
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-accent-soft text-[20px]">
            📥
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] font-bold">{t('settings.saveVersion')}</span>
            <span className="mt-0.5 block text-[12px] leading-relaxed text-muted">
              {t('settings.saveVersionSub')}
            </span>
          </span>
          <span className="shrink-0 text-[20px] text-faint">‹</span>
        </button>

        <button
          type="button"
          className="card flex min-h-[84px] w-full items-center gap-3 p-4 text-start transition-colors hover:border-accent"
          onClick={() => setSheet('restore')}
        >
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-accent-soft text-[20px]">
            📤
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] font-bold">{t('settings.restoreVersion')}</span>
            <span className="mt-0.5 block text-[12px] leading-relaxed text-muted">
              {t('settings.restoreVersionSub')}
            </span>
          </span>
          <span className="shrink-0 text-[20px] text-faint">‹</span>
        </button>
      </div>

      {/* ۳ · بکاپ خودکار روزانه */}
      <div className="card p-4">
        <button
          type="button"
          role="switch"
          aria-checked={s.autoBackup}
          onClick={() => void toggleAuto()}
          className="flex min-h-[48px] w-full items-center gap-3 text-start"
        >
          <span className="min-w-0 flex-1">
            <span className="block text-[14px] font-semibold">{t('settings.autoTitle')}</span>
            <span className="mt-0.5 block text-[11.5px] leading-relaxed text-muted">
              {t('settings.autoHint')}
            </span>
          </span>
          <span
            aria-hidden
            className={`relative h-7 w-12 shrink-0 rounded-full border transition-colors ${
              s.autoBackup ? 'border-accent bg-accent' : 'border-line bg-surface-2'
            }`}
          >
            <span
              className={`absolute top-0.5 h-[22px] w-[22px] rounded-full bg-white shadow transition-all ${
                s.autoBackup ? 'start-[22px]' : 'start-0.5'
              }`}
            />
          </span>
        </button>
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-2.5">
          <Chip tone={s.autoBackup ? 'success' : 'default'}>
            {s.autoBackup ? t('settings.on') : t('settings.off')}
          </Chip>
          <span className="text-[11.5px] text-faint">
            {latestAuto
              ? t('settings.autoLast', {
                  date: jalaliOf(latestAuto.at),
                  time: timeOf(latestAuto.at),
                })
              : t('settings.autoLastNever')}
          </span>
        </div>
      </div>

      {/* ۵ · اقدام‌های خطرناک */}
      <details className="card p-4">
        <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between text-[13px] font-semibold text-muted">
          <span>{t('settings.more')}</span>
          <span className="text-[11px]">▾</span>
        </summary>
        <div className="mt-2 border-t border-line pt-3">
          <div className="mb-2 text-[11.5px] font-medium" style={{ color: 'var(--b-red)' }}>
            {t('settings.moreSection')}
          </div>
          <div className="grid gap-2">
            <button
              type="button"
              className="min-h-[48px] w-full rounded-lg border border-line px-3 text-start text-[13px] font-medium"
              style={{ color: 'var(--b-red)' }}
              onClick={() => void doWipe()}
            >
              {t('settings.wipeTitle')}
            </button>
            <button
              type="button"
              className="min-h-[48px] w-full rounded-lg border border-line px-3 text-start text-[13px] font-medium"
              style={{ color: 'var(--b-red)' }}
              onClick={() => void doReset()}
            >
              {t('settings.resetAction')}
            </button>
          </div>
        </div>
      </details>

      {/* فقط نسخهٔ ویندوز — حفظ قابلیت انتخاب پوشه */}
      {!android && (
        <details className="card p-4">
          <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between text-[13px] font-semibold text-muted">
            <span>{t('settings.desktopFolders')}</span>
            <span className="text-[11px]">▾</span>
          </summary>
          <p className="mt-1 text-[11.5px] leading-relaxed text-faint">
            {t('settings.desktopFoldersHint')}
          </p>
          <div className="mt-3 flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="min-w-[180px] flex-1">
                <div className="text-[12px] font-medium">{t('settings.backupFolder')}</div>
                <div className="break-all text-[11.5px] text-faint" dir="ltr">
                  {s.backupDir || t('settings.notSelected')}
                </div>
              </div>
              <button
                type="button"
                className="btn !py-1.5 text-[12.5px]"
                onClick={() => void pickFolder('backup')}
              >
                {t('settings.chooseFolder')}
              </button>
              {s.backupDir && (
                <button
                  type="button"
                  className="btn !py-1.5 text-[12.5px]"
                  onClick={() => s.setBackupDir('')}
                >
                  {t('settings.clear')}
                </button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="min-w-[180px] flex-1">
                <div className="text-[12px] font-medium">{t('settings.updateFolder')}</div>
                <div className="break-all text-[11.5px] text-faint" dir="ltr">
                  {s.updateDir || t('settings.notSelected')}
                </div>
              </div>
              <button
                type="button"
                className="btn !py-1.5 text-[12.5px]"
                onClick={() => void pickFolder('update')}
              >
                {t('settings.chooseFolder')}
              </button>
              {s.updateDir && (
                <button
                  type="button"
                  className="btn !py-1.5 text-[12.5px]"
                  onClick={() => s.setUpdateDir('')}
                >
                  {t('settings.clear')}
                </button>
              )}
            </div>
          </div>
        </details>
      )}

      <input
        ref={fileRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) void onFile(f)
          e.target.value = ''
        }}
      />

      {/* ذخیره کجا؟ */}
      <BottomSheet
        open={sheet === 'save'}
        onClose={() => setSheet(null)}
        title={t('settings.saveWhere')}
      >
        <p className="-mt-1 text-[12.5px] leading-relaxed text-muted">
          {t('settings.saveWhereHint')}
        </p>
        <div className="mt-4 grid gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void doSaveFile()}
            className="flex min-h-[64px] w-full items-center gap-3 rounded-xl border border-line bg-surface-2 px-4 text-start"
          >
            <span className="text-[18px]">📁</span>
            <span className="min-w-0 flex-1">
              <span className="block text-[14px] font-semibold">
                {android ? t('settings.saveInApp') : t('settings.fileShare')}
              </span>
              <span className="block text-[12px] leading-relaxed text-faint">
                {android ? t('settings.saveInAppHint') : t('settings.fileShareHint')}
              </span>
            </span>
            <span className="text-[18px] text-faint">{busy ? '…' : '‹'}</span>
          </button>

          {android && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void doShareFile()}
              className="flex min-h-[64px] w-full items-center gap-3 rounded-xl border border-line bg-surface-2 px-4 text-start"
            >
              <span className="text-[18px]">📤</span>
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] font-semibold">{t('settings.fileShare')}</span>
                <span className="block text-[12px] leading-relaxed text-faint">
                  {t('settings.fileShareHint')}
                </span>
              </span>
              <span className="text-[18px] text-faint">{busy ? '…' : '‹'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setSheet(null)
              nav('/settings/cloud')
            }}
            className="flex min-h-[64px] w-full items-center gap-3 rounded-xl border border-line bg-surface-2 px-4 text-start"
          >
            <span className="text-[18px]">☁️</span>
            <span className="min-w-0 flex-1">
              <span className="block text-[14px] font-semibold">{t('settings.cloud')}</span>
              <span className="block text-[12px] leading-relaxed text-faint">
                {authStatus === 'guest' ? t('settings.cloudGuest') : t('settings.cloudHint')}
              </span>
            </span>
            <span className="text-[18px] text-faint">‹</span>
          </button>
        </div>
      </BottomSheet>

      {/* بازیابی از کجا؟ */}
      <BottomSheet
        open={sheet === 'restore'}
        onClose={() => setSheet(null)}
        title={t('settings.restoreWhere')}
      >
        <div className="mt-1 grid gap-2">
          <button
            type="button"
            onClick={() => {
              setSheet(null)
              fileRef.current?.click()
            }}
            className="flex min-h-[64px] w-full items-center gap-3 rounded-xl border border-line bg-surface-2 px-4 text-start"
          >
            <span className="text-[18px]">📄</span>
            <span className="min-w-0 flex-1">
              <span className="block text-[14px] font-semibold">{t('settings.fromFile')}</span>
              <span className="block text-[12px] leading-relaxed text-faint">
                {t('settings.fromFileHint')}
              </span>
            </span>
            <span className="text-[18px] text-faint">‹</span>
          </button>

          <button
            type="button"
            disabled={!autoCount}
            onClick={() => setSheet('auto')}
            className="flex min-h-[64px] w-full items-center gap-3 rounded-xl border border-line bg-surface-2 px-4 text-start disabled:opacity-50"
          >
            <span className="text-[18px]">🕘</span>
            <span className="min-w-0 flex-1">
              <span className="block text-[14px] font-semibold">{t('settings.fromAuto')}</span>
              <span className="block text-[12px] leading-relaxed text-faint">
                {autoCount
                  ? t('settings.autoCount', { n: faDigits(autoCount) })
                  : t('settings.autoEmpty')}
              </span>
            </span>
            <span className="text-[18px] text-faint">‹</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSheet(null)
              nav('/settings/cloud')
            }}
            className="flex min-h-[64px] w-full items-center gap-3 rounded-xl border border-line bg-surface-2 px-4 text-start"
          >
            <span className="text-[18px]">☁️</span>
            <span className="min-w-0 flex-1">
              <span className="block text-[14px] font-semibold">{t('settings.fromCloud')}</span>
              <span className="block text-[12px] leading-relaxed text-faint">
                {authStatus === 'guest' ? t('settings.cloudGuest') : t('settings.cloudHint')}
              </span>
            </span>
            <span className="text-[18px] text-faint">‹</span>
          </button>
        </div>
      </BottomSheet>

      {/* فهرست نسخه‌های خودکار */}
      <BottomSheet
        open={sheet === 'auto'}
        onClose={() => setSheet(null)}
        title={t('settings.fromAuto')}
      >
        {autoList === null ? (
          <div className="grid place-items-center py-8">
            <div className="page-spinner" />
          </div>
        ) : autoList.length === 0 ? (
          <p className="py-4 text-[13px] text-muted">{t('settings.autoEmpty')}</p>
        ) : (
          <div className="mt-1 grid gap-2">
            {autoList.map((b) => (
              <button
                key={b.id}
                type="button"
                onClick={() => pickAuto(b)}
                className="flex min-h-[56px] w-full items-center gap-3 rounded-xl border border-line bg-surface-2 px-4 text-start"
              >
                <span className="text-[16px]">🕘</span>
                <span className="min-w-0 flex-1 text-[13px] font-medium">
                  {jalaliOf(b.at)} · <span dir="ltr">{timeOf(b.at)}</span>
                </span>
                <span className="text-[18px] text-faint">‹</span>
              </button>
            ))}
          </div>
        )}
      </BottomSheet>

      {/* تأیید بازیابی */}
      <BottomSheet
        open={!!pending}
        onClose={() => {
          if (!busy) setPending(null)
        }}
        title={t('settings.restoreTitle')}
        dismissible={!busy}
      >
        {pending && (
          <div className="mt-1">
            <div className="rounded-xl border border-line bg-surface-2 px-3 py-2">
              <div className="text-[11px] text-faint">
                {pending.source === 'file' ? t('settings.fromFile') : t('settings.fromAuto')}
              </div>
              <div className="mt-0.5 break-all text-[13px] font-semibold">{pending.label}</div>
            </div>

            {pending.source === 'file' && (
              <div className="mt-3 grid gap-2">
                <ModeCard
                  active={mode === 'replace'}
                  onClick={() => setMode('replace')}
                  title={t('settings.modeReplace')}
                  hint={t('settings.modeReplaceHint')}
                />
                <ModeCard
                  active={mode === 'merge'}
                  onClick={() => setMode('merge')}
                  title={t('settings.modeMerge')}
                  hint={t('settings.modeMergeHint')}
                />
              </div>
            )}

            <p
              className="mt-3 text-[12.5px] leading-relaxed text-muted"
              style={mode === 'replace' ? { color: 'var(--b-orange)' } : undefined}
            >
              {mode === 'replace' ? t('settings.confirmReplace') : t('settings.confirmMerge')}
            </p>
            <p className="mt-1.5 text-[11.5px] leading-relaxed text-faint">
              {t('settings.safetyNote')}
            </p>

            <div className="mt-4 flex gap-2">
              <button
                type="button"
                className="btn flex-1"
                disabled={busy}
                onClick={() => setPending(null)}
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                className="btn btn-primary flex-1"
                disabled={busy}
                onClick={() => void runRestore()}
              >
                {busy ? t('settings.restoring') : t('settings.restoreAction')}
              </button>
            </div>
          </div>
        )}
      </BottomSheet>
    </SubPage>
  )
}

function ModeCard({
  active,
  onClick,
  title,
  hint,
}: {
  active: boolean
  onClick: () => void
  title: string
  hint: string
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex w-full items-start gap-3 rounded-xl border px-3 py-3 text-start ${
        active ? 'border-accent bg-accent-soft' : 'border-line bg-surface'
      }`}
    >
      <span
        className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full border text-[11px] ${
          active ? 'border-accent bg-accent text-white' : 'border-line text-transparent'
        }`}
      >
        ✓
      </span>
      <span className="min-w-0">
        <span className={`block text-[13.5px] ${active ? 'font-semibold text-accent' : 'font-medium'}`}>
          {title}
        </span>
        <span className="mt-0.5 block text-[11.5px] leading-relaxed text-muted">{hint}</span>
      </span>
    </button>
  )
}
