import { Capacitor, registerPlugin } from '@capacitor/core'
import { APP_VERSION } from '../version'
import { isAndroid } from './native'
import { useSettings } from '../store/settings'

/* ============================================================
   به‌روزرسانی نسخهٔ اندروید از GitHub Releases مخزن apksazora
   - بررسی نسخه و یادداشت‌های انتشار با API عمومی گیت‌هاب
   - دانلود و باز کردن پنجرهٔ نصب با پلاگین بومی AppUpdate
   ============================================================ */

interface AppUpdatePlugin {
  downloadAndInstall(options: { url: string }): Promise<void>
}

const AppUpdate = registerPlugin<AppUpdatePlugin>('AppUpdate')

export const UPDATE_REPO = 'omidmasumi740-dev/apksazora'
export const UPDATE_RELEASES_URL = `https://github.com/${UPDATE_REPO}/releases`

export interface AppRelease {
  version: string
  notes: string
  assetName: string
  assetUrl: string
  size: number
  pageUrl: string
  publishedAt: string
}

interface GitHubRelease {
  tag_name?: string
  body?: string
  html_url?: string
  draft?: boolean
  prerelease?: boolean
  published_at?: string
  assets?: Array<{ name?: string; browser_download_url?: string; size?: number }>
}

function parts(v: string): number[] {
  return v
    .replace(/^v/i, '')
    .split(/[.-]/)
    .map((x) => parseInt(x, 10) || 0)
}

export function isNewerVersion(latest: string, current = APP_VERSION): boolean {
  const a = parts(latest)
  const b = parts(current)
  const n = Math.max(a.length, b.length)
  for (let i = 0; i < n; i++) {
    const x = a[i] ?? 0
    const y = b[i] ?? 0
    if (x !== y) return x > y
  }
  return false
}

/** آخرین انتشار دارای فایل APK؛ در صورت نبود انتشار، null */
export async function fetchLatestApk(): Promise<AppRelease | null> {
  const list = await fetchReleases()
  return list[0] ?? null
}

/** همهٔ انتشارهای دارای APK، از جدید به قدیم */
export async function fetchReleases(): Promise<AppRelease[]> {
  const res = await fetch(`https://api.github.com/repos/${UPDATE_REPO}/releases?per_page=10`, {
    headers: { Accept: 'application/vnd.github+json' },
  })
  if (!res.ok) throw new Error(`github-http-${res.status}`)
  const list = (await res.json()) as GitHubRelease[]
  if (!Array.isArray(list)) return []
  const out: AppRelease[] = []
  for (const rel of list) {
    if (!rel || rel.draft || rel.prerelease) continue
    const apk = (rel.assets ?? []).find(
      (a) => typeof a.name === 'string' && a.name.toLowerCase().endsWith('.apk') && a.browser_download_url,
    )
    if (!apk) continue
    out.push({
      version: String(rel.tag_name ?? '').replace(/^v/i, '').trim(),
      notes: String(rel.body ?? '').trim(),
      assetName: String(apk.name),
      assetUrl: String(apk.browser_download_url),
      size: Number(apk.size ?? 0),
      pageUrl: String(rel.html_url ?? UPDATE_RELEASES_URL),
      publishedAt: String(rel.published_at ?? ''),
    })
  }
  return out
}

export async function installApk(url: string): Promise<void> {
  if (!Capacitor.isNativePlatform()) throw new Error('not-native')
  await AppUpdate.downloadAndInstall({ url })
}

export const CHECK_AT_KEY = 'sazora-update-check-at'
const NOTIFIED_KEY = 'sazora-update-notified'

/** زمان آخرین بررسی موفق (میلی‌ثانیه) — ۰ یعنی هنوز بررسی نشده */
export function lastCheckAt(): number {
  return Number(localStorage.getItem(CHECK_AT_KEY) ?? 0) || 0
}

export function markChecked(at = Date.now()): void {
  localStorage.setItem(CHECK_AT_KEY, String(at))
}

/** بررسی روزی یک‌بار در پس‌زمینه؛ فقط اگر نسخهٔ جدید بود یک پیام ملایم */
export async function checkDailyUpdate(notify: (version: string) => void): Promise<void> {
  if (!isAndroid()) return
  if (!useSettings.getState().autoUpdate) return
  try {
    if (Date.now() - lastCheckAt() < 20 * 3600 * 1000) return
    markChecked()
    const rel = await fetchLatestApk()
    if (!rel || !isNewerVersion(rel.version)) return
    if (localStorage.getItem(NOTIFIED_KEY) === rel.version) return
    localStorage.setItem(NOTIFIED_KEY, rel.version)
    notify(rel.version)
  } catch {
    /* آفلاین یا خطای شبکه — بی‌صدا */
  }
}
