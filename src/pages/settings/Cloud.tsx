import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import {
  CLOUD_CHANGED,
  CloudError,
  applyBackupPayload,
  backupToCloud,
  exportRecoveryCode,
  importRecoveryCode,
  inspectLatestBackup,
  lastCloudBackupAt,
  listCloudBackups,
} from '../../lib/cloudBackup'
import { faDigits } from '../../lib/format'
import { formatJalali, toJalali } from '../../lib/jalali'
import { Panel } from '../../ui/components'
import { QrScanner, RecoveryQr } from '../../ui/RecoveryQr'
import { BottomSheet } from '../../ui/sheet'
import { toast } from '../../ui/toast'
import { SubPage } from './parts'

type Busy = 'save' | 'pull' | null
type KeySheet = 'show' | 'import' | null

function stampLabel(stamp: string): string {
  const [d, tm] = stamp.split('_')
  if (!d || !tm) return stamp
  const dt = new Date(`${d}T${tm.replace(/-/g, ':')}Z`)
  if (Number.isNaN(dt.getTime())) return stamp
  const j = formatJalali(toJalali(dt))
  return faDigits(`${j} · ${dt.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`)
}

function fmtSize(n: number): string {
  if (!n) return '—'
  if (n < 1024 * 1024) return `${faDigits(Math.max(1, Math.round(n / 1024)))} KB`
  return `${faDigits((n / (1024 * 1024)).toFixed(1))} MB`
}

export default function CloudPage() {
  const { t } = useTranslation()
  const nav = useNavigate()
  const auth = useAuth()
  const uid = auth.cloud?.userId ?? null
  const getToken = auth.getToken

  const [busy, setBusy] = useState<Busy>(null)
  const [last, setLast] = useState<number | null>(() => lastCloudBackupAt())
  const [count, setCount] = useState<number | null>(null)
  const [newest, setNewest] = useState<string | null>(null)
  const [newestSize, setNewestSize] = useState<number>(0)
  const [sheet, setSheet] = useState<KeySheet>(null)
  const [scanning, setScanning] = useState(false)
  const [code, setCode] = useState('')
  const [importText, setImportText] = useState('')
  const [copied, setCopied] = useState(false)

  const isCloud = auth.status === 'cloud' && !!auth.cloud

  const loadInfo = useCallback(async () => {
    if (!uid) return
    try {
      const token = await getToken()
      if (!token) return
      const list = await listCloudBackups(uid, token)
      setCount(list.length)
      setNewest(list[0]?.stamp ?? null)
      setNewestSize(list[0]?.size ?? 0)
    } catch {
      /* آفلاین — اطلاعات قبلی می‌ماند */
    }
  }, [uid, getToken])

  useEffect(() => {
    void loadInfo()
  }, [loadInfo])

  useEffect(() => {
    const onChanged = () => {
      setLast(lastCloudBackupAt())
      void loadInfo()
    }
    window.addEventListener(CLOUD_CHANGED, onChanged)
    return () => window.removeEventListener(CLOUD_CHANGED, onChanged)
  }, [loadInfo])

  function errText(e: unknown): string {
    const code = e instanceof CloudError ? e.code : ''
    if (code === 'offline') return t('settings.cloudErrOffline')
    if (code === 'session_expired' || code === 'login_required') return t('settings.cloudNeedLogin')
    if (code === 'too_large') return t('settings.cloudErrTooLarge')
    if (code === 'storage_full') return t('settings.cloudStorageFull')
    if (code === 'need_key') return t('settings.cloudNeedRecovery')
    if (code === 'wrong_key') return t('settings.cloudWrongKey')
    if (code === 'bad_key') return t('settings.cloudBadKey')
    if (code === 'no_backup') return t('settings.cloudNoBackups')
    if (code === 'schema_newer') return t('settings.cloudSchemaNewer')
    if (code === 'invalid_file') return t('settings.cloudBadSnapshot')
    if (code === 'rate_limit') return t('settings.cloudErrRate')
    return t('settings.cloudErrGeneric')
  }

  async function save() {
    if (!uid || busy) return
    setBusy('save')
    try {
      const token = await getToken()
      if (!token) throw new CloudError('session_expired')
      const res = await backupToCloud(uid, token, auth.cloud?.email)
      const total = Object.values(res.counts).reduce((n, v) => n + v, 0)
      setLast(Date.now())
      toast(t('settings.cloudSaved', { n: faDigits(total) }))
      await loadInfo()
    } catch (e) {
      toast(errText(e))
    } finally {
      setBusy(null)
    }
  }

  async function pull() {
    if (!uid || busy) return
    setBusy('pull')
    try {
      const token = await getToken()
      if (!token) throw new CloudError('session_expired')
      const latest = await inspectLatestBackup(uid, token)
      if (!latest) {
        toast(t('settings.cloudNoBackups'))
        return
      }
      const n = faDigits(latest.total)
      if (!window.confirm(t('settings.cloudRestoreConfirm', { n }))) return
      await applyBackupPayload(latest.payload)
      setLast(Date.now())
      toast(t('settings.cloudPulled'))
      setTimeout(() => window.location.reload(), 900)
    } catch (e) {
      toast(errText(e))
    } finally {
      setBusy(null)
    }
  }

  async function showCode() {
    if (!uid) return
    try {
      const token = await getToken()
      if (!token) throw new CloudError('session_expired')
      setCode(await exportRecoveryCode(uid, token))
      setCopied(false)
      setSheet('show')
    } catch (e) {
      toast(errText(e))
    }
  }

  async function applyCode(raw: string) {
    const text = raw.trim()
    if (!uid || !text) return
    if (!text.startsWith('SZR-KEY1.')) {
      toast(t('settings.cloudScanBad'))
      return
    }
    try {
      const token = await getToken()
      if (!token) throw new CloudError('session_expired')
      await importRecoveryCode(uid, token, text)
      setSheet(null)
      setScanning(false)
      setImportText('')
      toast(t('settings.cloudKeyImported'))
    } catch (e) {
      toast(errText(e))
    }
  }

  async function saveCode() {
    await applyCode(importText)
  }

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
      toast(t('settings.cloudKeyCopied'))
    } catch {
      /* انتخاب دستی */
    }
  }

  return (
    <SubPage title={t('settings.cloudRow')} hint={t('settings.cloudPageHint')}>
      {!isCloud ? (
        <Panel>
          <b className="mb-1 block text-[14.5px]">☁️ {t('settings.cloudRow')}</b>
          <p className="mb-3 text-[12.5px] leading-relaxed text-muted">{t('settings.cloudNeedLogin')}</p>
          <button type="button" className="btn btn-primary w-full" onClick={() => nav('/settings/account')}>
            {t('settings.cloudGoAccount')}
          </button>
        </Panel>
      ) : (
        <>
          <Panel>
            <div className="flex items-center justify-between gap-3">
              <b className="text-[14.5px]">☁️ {t('settings.cloudRow')}</b>
              <span className="chip chip-accent">{t('settings.cloudAutoOn')}</span>
            </div>

            <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-line bg-surface-2 px-3 py-3">
              <span className="text-[13px] text-muted">{t('settings.cloudEmail')}</span>
              <b className="truncate text-[12.5px]" dir="ltr">
                {auth.cloud?.email ?? '—'}
              </b>
            </div>
            <div className="mt-2 flex items-center justify-between gap-3 rounded-xl border border-line bg-surface-2 px-3 py-3">
              <span className="text-[13px] text-muted">{t('settings.cloudSince')}</span>
              <b className="text-[12.5px]">
                {last ? stampLabel(new Date(last).toISOString().slice(0, 19).replace('T', '_').replace(/:/g, '-')) : t('settings.cloudNever')}
              </b>
            </div>

            <div className="mt-2 rounded-xl border border-line bg-surface-2 px-3 py-3">
              <div className="flex items-center justify-between gap-3">
                <span className="text-[13px] text-muted">{t('settings.cloudFiles')}</span>
                <b className="text-[12.5px]">
                  {count == null ? '…' : count === 0 ? t('settings.cloudNoBackups') : t('settings.cloudFilesCount', { n: faDigits(count) })}
                </b>
              </div>
              {newest && (
                <div className="mt-1.5 flex items-center justify-between gap-3 text-[11.5px] text-faint">
                  <span>{t('settings.cloudNewest', { date: stampLabel(newest) })}</span>
                  <span dir="ltr">{fmtSize(newestSize)}</span>
                </div>
              )}
            </div>

            <p className="mt-3 text-[11.5px] leading-relaxed text-faint">{t('settings.cloudAutoHint')}</p>

            <div className="mt-3 grid grid-cols-2 gap-2">
              <button type="button" className="btn btn-primary min-h-[48px]" disabled={busy !== null} onClick={() => void save()}>
                {busy === 'save' ? t('settings.cloudSaving') : `⬆ ${t('settings.cloudSave')}`}
              </button>
              <button type="button" className="btn min-h-[48px]" disabled={busy !== null} onClick={() => void pull()}>
                {busy === 'pull' ? t('settings.cloudPulling') : `🔄 ${t('settings.cloudPull')}`}
              </button>
            </div>
          </Panel>

          <Panel>
            <b className="mb-1 block text-[13.5px]">🔑 {t('settings.cloudKeyTitle')}</b>
            <p className="text-[12px] leading-relaxed text-muted">{t('settings.cloudKeyAuto')}</p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button type="button" className="btn min-h-[48px]" onClick={() => void showCode()}>
                {t('settings.cloudKeyExport')}
              </button>
              <button type="button" className="btn min-h-[48px]" onClick={() => setSheet('import')}>
                {t('settings.cloudKeyImport')}
              </button>
            </div>
          </Panel>

          <Panel>
            <b className="mb-1 block text-[13.5px]">ℹ️ {t('settings.cloudSharedTitle')}</b>
            <p className="text-[12px] leading-relaxed text-muted">{t('settings.cloudSharedList')}</p>
            <p className="mt-2 text-[11.5px] leading-relaxed text-faint">{t('settings.cloudSmsNever')}</p>
          </Panel>
        </>
      )}

      <BottomSheet open={sheet === 'show'} onClose={() => setSheet(null)} title={t('settings.cloudKeyTitle')}>
        <p className="-mt-1 text-[12.5px] leading-relaxed text-muted">{t('settings.cloudKeyExportHint')}</p>
        <div className="mt-3 select-all break-all rounded-xl border border-line bg-surface-2 px-3 py-3 text-[11.5px]" dir="ltr">
          {code}
        </div>
        <div className="mt-4 flex flex-col items-center gap-2">
          <RecoveryQr code={code} size={188} />
          <p className="text-center text-[11.5px] leading-relaxed text-faint">{t('settings.cloudQrHint')}</p>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <button type="button" className="btn min-h-[48px]" onClick={() => void copyCode()}>
            {copied ? '✓' : t('settings.cloudKeyCopy')}
          </button>
          <button type="button" className="btn btn-primary min-h-[48px]" onClick={() => setSheet(null)}>
            {t('common.close')}
          </button>
        </div>
      </BottomSheet>

      <BottomSheet open={sheet === 'import'} onClose={() => setSheet(null)} title={t('settings.cloudKeyImport')}>
        <p className="-mt-1 text-[12.5px] leading-relaxed text-muted">{t('settings.cloudKeyImportHint')}</p>
        <input
          value={importText}
          onChange={(e) => setImportText(e.target.value)}
          dir="ltr"
          spellCheck={false}
          placeholder="SZR-KEY1...."
          className="mt-3 w-full rounded-xl border border-line bg-surface-2 px-3 py-3 text-[12px] outline-none focus:border-accent"
        />
        <button type="button" className="btn mt-2 min-h-[48px] w-full" onClick={() => setScanning(true)}>
          {t('settings.cloudScan')}
        </button>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <button type="button" className="btn min-h-[48px]" onClick={() => setSheet(null)}>
            {t('common.cancel')}
          </button>
          <button type="button" className="btn btn-primary min-h-[48px]" disabled={!importText.trim()} onClick={() => void saveCode()}>
            {t('settings.cloudKeyImportAction')}
          </button>
        </div>
      </BottomSheet>

      <QrScanner open={scanning} onClose={() => setScanning(false)} onCode={(text) => void applyCode(text)} />
    </SubPage>
  )
}
