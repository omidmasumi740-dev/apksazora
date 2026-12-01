import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSettings } from '../../store/settings'
import { hasDesktopBridge, installUpdateFromFile } from '../../lib/updater'
import {
  fetchLatestApk,
  fetchReleases,
  installApk,
  isNewerVersion,
  lastCheckAt,
  markChecked,
  UPDATE_RELEASES_URL,
  type AppRelease,
} from '../../lib/appUpdate'
import { isAndroid } from '../../lib/native'
import { formatJalali, toJalali } from '../../lib/jalali'
import { faDigits } from '../../lib/format'
import { Panel } from '../../ui/components'
import { toast } from '../../ui/toast'
import { SubPage } from './parts'
import { APP_VERSION } from '../../version'

const VERSION = APP_VERSION

function fmtSize(n: number): string {
  if (!n) return '—'
  return `${faDigits((n / 1048576).toFixed(1))} MB`
}

function fmtDate(iso: string): string {
  if (!iso) return '—'
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '—' : faDigits(formatJalali(toJalali(d)))
}

export default function AboutPage() {
  const { t } = useTranslation()
  const s = useSettings()
  const android = isAndroid()
  const [checking, setChecking] = useState(false)
  const [checked, setChecked] = useState(false)
  const [noReleases, setNoReleases] = useState(false)
  const [release, setRelease] = useState<AppRelease | null>(null)
  const [installing, setInstalling] = useState(false)
  const [lastAt, setLastAt] = useState(() => lastCheckAt())
  const [history, setHistory] = useState<AppRelease[]>([])
  const [histLoading, setHistLoading] = useState(false)
  const [histError, setHistError] = useState(false)

  async function loadHistory() {
    if (!android) return
    setHistLoading(true)
    setHistError(false)
    try {
      setHistory(await fetchReleases())
    } catch {
      setHistError(true)
    } finally {
      setHistLoading(false)
    }
  }

  useEffect(() => {
    void loadHistory()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function installZip(file: File) {
    const res = await installUpdateFromFile(file)
    toast(res.message)
  }

  async function checkUpdate() {
    setChecking(true)
    setChecked(false)
    setNoReleases(false)
    setRelease(null)
    try {
      const rel = await fetchLatestApk()
      markChecked()
      setLastAt(Date.now())
      if (!rel) {
        setNoReleases(true)
      } else if (isNewerVersion(rel.version)) {
        setRelease(rel)
      } else {
        setChecked(true)
      }
      void loadHistory()
    } catch {
      toast(t('settings.updateError'))
    } finally {
      setChecking(false)
    }
  }

  async function installApkNow(rel: AppRelease) {
    setInstalling(true)
    try {
      await installApk(rel.assetUrl)
      toast(t('settings.updateInstallStarted'))
    } catch {
      toast(t('settings.updatePermHint'))
    } finally {
      setInstalling(false)
    }
  }

  return (
    <SubPage title={t('settings.aboutRow')}>
      <Panel>
        <div className="mb-3 flex items-center gap-3">
          <img src="./logo.svg" alt="SAZORA" className="h-12 w-12" />
          <div className="min-w-0">
            <b className="text-[17px] tracking-wide" dir="ltr">
              SAZORA
            </b>
            <div className="text-[12px] text-muted">{t('settings.tagline')}</div>
          </div>
        </div>
        <p className="mb-4 text-[12.5px] leading-relaxed text-muted">{t('settings.aboutText')}</p>

        <div className="flex flex-col gap-2.5 text-[13px]">
          <div className="flex items-center justify-between gap-3">
            <span className="text-muted">{t('settings.version')}</span>
            <b className="tabular-nums" dir="ltr">{VERSION}</b>
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-muted">{t('settings.developer')}</span>
            <b>امید معصومی</b>
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-muted">{t('settings.storage')}</span>
            <b>IndexedDB</b>
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-muted">{t('settings.tech')}</span>
            <b className="text-[12px]">React + Vite + Dexie</b>
          </div>
        </div>

        <div className="mt-5 text-[11.5px] font-semibold text-faint">{t('settings.contactUs')}</div>
        <div className="mt-1.5 flex flex-col gap-2">
          <a
            className="flex min-h-[48px] items-center justify-between gap-3 rounded-xl border border-line bg-surface-2 px-3 active:bg-surface-3"
            href="mailto:sazorasupport@gmail.com"
          >
            <span className="text-[13px] text-muted">{t('settings.support')}</span>
            <b className="truncate text-[12.5px]" dir="ltr">
              sazorasupport@gmail.com
            </b>
          </a>
          <a
            className="flex min-h-[48px] items-center justify-between gap-3 rounded-xl border border-line bg-surface-2 px-3 active:bg-surface-3"
            href="https://sazora-site.pages.dev/"
            target="_blank"
            rel="noreferrer"
          >
            <span className="text-[13px] text-muted">{t('settings.site')}</span>
            <b className="truncate text-[12.5px]" dir="ltr">
              sazora-site.pages.dev
            </b>
          </a>
          <a
            className="flex min-h-[48px] items-center justify-between gap-3 rounded-xl border border-line bg-surface-2 px-3 active:bg-surface-3"
            href="https://github.com/omidmasumi740-dev/apksazora"
            target="_blank"
            rel="noreferrer"
          >
            <span className="text-[13px] text-muted">{t('settings.githubRow')}</span>
            <b className="truncate text-[12.5px]" dir="ltr">
              apksazora
            </b>
          </a>
        </div>

        <a
          className="btn btn-primary mt-4 w-full"
          href="https://omidmasumi740-dev.github.io/donate-page/"
          target="_blank"
          rel="noreferrer"
        >
          ☕ {t('settings.donate')}
        </a>

        <p className="mt-4 text-[11.5px] leading-relaxed text-faint">{t('settings.storageHint')}</p>
      </Panel>

      {android ? (
        <>
          <Panel>
            <b className="mb-1 block text-[14.5px]">🔄 {t('settings.autoUpdate')}</b>
            <p className="mb-3 text-[12.5px] leading-relaxed text-muted">{t('settings.updateAndroidHint')}</p>

            <label className="mb-3 flex items-center justify-between gap-3 rounded-xl border border-line bg-surface-2 px-3 py-2">
              <span className="min-w-0">
                <span className="block text-[13px] font-medium">{t('settings.updateAutoCheck')}</span>
                <span className="mt-0.5 block text-[11.5px] leading-relaxed text-faint">
                  {t('settings.updateAutoCheckHint')}
                </span>
              </span>
              <input
                type="checkbox"
                checked={s.autoUpdate}
                onChange={(e) => s.setAutoUpdate(e.target.checked)}
                className="h-5 w-5 shrink-0 accent-[var(--b-accent)]"
              />
            </label>

            <div className="mb-3 flex items-center justify-between gap-3 text-[12.5px]">
              <span className="text-muted">{t('settings.updateLastCheck')}</span>
              <b className="tabular-nums" dir="ltr">
                {lastAt ? faDigits(formatJalali(toJalali(new Date(lastAt)))) : t('settings.updateNeverChecked')}
              </b>
            </div>

            <button
              type="button"
              className="btn btn-primary w-full"
              disabled={checking || installing}
              onClick={() => void checkUpdate()}
            >
              {checking ? `⏳ ${t('settings.updateChecking')}` : `↻ ${t('settings.updateCheck')}`}
            </button>

            {noReleases && (
              <div className="mt-3 rounded-xl border border-line bg-surface-2 p-3">
                <p className="text-[12.5px] text-muted">{t('settings.updateNoReleases')}</p>
                <p className="mt-1 text-[11.5px] leading-relaxed text-faint">{t('settings.updateNoReleasesHint')}</p>
                <a
                  className="btn mt-2.5 w-full"
                  href={UPDATE_RELEASES_URL}
                  target="_blank"
                  rel="noreferrer"
                >
                  🔗 {t('settings.updateOpenReleases')}
                </a>
              </div>
            )}

            {checked && !release && (
              <p className="mt-3 text-[13px] font-medium text-[var(--b-ok)]">✓ {t('settings.updateNone')}</p>
            )}

            {release && (
              <div className="mt-3 rounded-xl border border-[var(--b-accent)]/40 bg-surface-2 p-3">
                <b className="block text-[13.5px] text-[var(--b-accent)]">
                  {t('settings.updateNewer', { v: release.version })}
                </b>
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11.5px] text-faint">
                  {release.publishedAt ? (
                    <span>
                      {t('settings.updateReleased')}: {fmtDate(release.publishedAt)}
                    </span>
                  ) : null}
                  {release.size ? (
                    <span>
                      {t('settings.updateSize')}: {fmtSize(release.size)}
                    </span>
                  ) : null}
                </div>
                {release.notes ? (
                  <div className="mt-2">
                    <div className="text-[11.5px] font-semibold text-faint">{t('settings.updateNotes')}</div>
                    <div className="mt-1 max-h-40 overflow-y-auto whitespace-pre-line text-[12px] leading-relaxed text-muted">
                      {release.notes}
                    </div>
                  </div>
                ) : null}
                <button
                  type="button"
                  className="btn btn-primary mt-3 w-full"
                  disabled={installing}
                  onClick={() => void installApkNow(release)}
                >
                  {installing ? `⏳ ${t('settings.updateChecking')}` : `⬇ ${t('settings.updateInstall')}`}
                </button>
                <p className="mt-2 text-[11px] leading-relaxed text-faint">{t('settings.updatePermHint')}</p>
                <a
                  className="mt-2 flex min-h-[40px] items-center justify-center gap-1.5 text-[11.5px] text-muted underline underline-offset-2"
                  href={release.pageUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  {t('settings.updateReleasePage')}
                </a>
              </div>
            )}

            <p className="mt-3 text-[11.5px] text-faint">{t('settings.updateDailyHint')}</p>
          </Panel>

          <Panel>
            <div className="mb-2 flex items-center justify-between gap-2">
              <b className="text-[14.5px]">📦 {t('settings.updateReleases')}</b>
              <button
                type="button"
                className="btn !px-2 !py-1 text-[11.5px]"
                disabled={histLoading}
                onClick={() => void loadHistory()}
              >
                {histLoading ? '⏳' : '↻'}
              </button>
            </div>

            {histError ? (
              <p className="text-[12.5px] text-muted">{t('settings.updateHistoryError')}</p>
            ) : history.length === 0 ? (
              <p className="text-[12.5px] text-muted">{t('settings.updateHistoryEmpty')}</p>
            ) : (
              <div className="divide-y divide-line overflow-hidden rounded-xl border border-line">
                {history.map((r) => (
                  <div key={r.assetUrl} className="flex min-h-[52px] items-center justify-between gap-3 bg-surface-2 px-3 py-2">
                    <div className="min-w-0">
                      <b className="text-[12.5px] tabular-nums" dir="ltr">
                        v{r.version}
                      </b>
                      <div className="mt-0.5 truncate text-[11px] text-faint">
                        {r.publishedAt ? `${fmtDate(r.publishedAt)} · ` : ''}
                        {fmtSize(r.size)}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <a
                        className="btn !px-2.5 !py-1 text-[11.5px]"
                        href={r.pageUrl}
                        target="_blank"
                        rel="noreferrer"
                      >
                        🔗
                      </a>
                      <a
                        className="btn btn-primary !px-2.5 !py-1 text-[11.5px]"
                        href={r.assetUrl}
                        target="_blank"
                        rel="noreferrer"
                      >
                        ⬇ {t('settings.updateDownloadApk')}
                      </a>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <a
              className="mt-3 flex min-h-[48px] items-center justify-center rounded-xl border border-line bg-surface-2 px-3 text-[12.5px] text-muted active:bg-surface-3"
              href={UPDATE_RELEASES_URL}
              target="_blank"
              rel="noreferrer"
            >
              🔗 {t('settings.updateOpenReleases')}
            </a>
          </Panel>
        </>
      ) : (
        <Panel>
          <b className="mb-1 block text-[14.5px]">🔄 {t('settings.autoUpdate')}</b>
          <p className="mb-3 text-[12.5px] text-muted">
            نصب فایل ZIP نسخهٔ جدید بدون حذف و نصب مجدد؛ داده‌ها دست‌نخورده می‌مانند.
          </p>

          <label className="mb-3 flex items-center justify-between gap-3 py-1">
            <span className="min-w-0">
              <span className="block text-[13px] font-medium">{t('settings.updateToggle')}</span>
              <span className="mt-0.5 block text-[11.5px] text-faint">{t('settings.autoUpdateHint')}</span>
            </span>
            <input
              type="checkbox"
              checked={s.autoUpdate}
              onChange={(e) => s.setAutoUpdate(e.target.checked)}
              className="h-5 w-5 shrink-0 accent-[var(--b-accent)]"
            />
          </label>

          <div className="flex flex-col gap-2">
            <button
              type="button"
              className="btn btn-primary w-full"
              onClick={() => toast('بررسی آنلاین به‌زودی فعال می‌شود. فعلاً از «نصب از فایل» استفاده کنید.')}
            >
              ↻ {t('settings.updateCheck')}
            </button>
            <button
              type="button"
              className="btn w-full"
              onClick={() => toast('آخرین نسخه را از فایل ZIP دریافت و از «نصب از فایل» نصب کنید.')}
            >
              ⬇ {t('settings.updateDownload')}
            </button>
            <label className="btn w-full cursor-pointer">
              📁 {t('settings.updateInstallOffline')}
              <input
                type="file"
                accept=".zip"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  if (f) void installZip(f)
                  e.target.value = ''
                }}
              />
            </label>
          </div>
          <p className="mt-2 text-[11.5px] text-faint">
            {hasDesktopBridge()
              ? 'پس از انتخاب فایل، اپ خودش بسته، به‌روزرسانی و دوباره باز می‌شود.'
              : 'در نسخهٔ وب امکان جایگزینی خودکار وجود ندارد؛ فایل‌های نسخهٔ جدید را جایگزین کنید.'}
          </p>
        </Panel>
      )}
    </SubPage>
  )
}
