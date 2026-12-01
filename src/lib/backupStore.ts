import { db, exportAll, type AutoBackup } from '../db/schema'
import { isNative } from './native'

/* ============================================================
   نسخه‌های پشتیبان داخلی
   - بکاپ خودکار (بعد از تغییر، هنگام بستن/بک‌گراند) و نسخهٔ امن
     قبل از بازیابی اینجا ذخیره می‌شوند
   - فقط ۸ نسخهٔ آخر نگه داشته می‌شود
   - قالب فایل بکاپ دست‌نخورده است (همان exportAll)
   ============================================================ */

export const AUTO_KEEP = 8
export const AUTO_EVERY_MS = 24 * 60 * 60 * 1000
const LAST_MANUAL_KEY = 'sazora-last-backup'

export function backupFileName(): string {
  return `sazora-backup-${new Date().toISOString().slice(0, 10)}.json`
}

/** ثبت زمان آخرین بکاپ دستی/فایلی */
export function markBackupNow(): void {
  try {
    localStorage.setItem(LAST_MANUAL_KEY, new Date().toISOString())
  } catch {
    /* ignore */
  }
}

function readManualAt(): number | null {
  try {
    const raw = localStorage.getItem(LAST_MANUAL_KEY)
    if (!raw) return null
    const t = Date.parse(raw)
    return Number.isFinite(t) ? t : null
  } catch {
    return null
  }
}

/** آخرین بکاپ خارج از برنامه (فایل ذخیره‌شده) — نه نسخه‌های داخلی */
export function lastManualBackupAt(): number | null {
  return readManualAt()
}

export async function latestAutoBackup(): Promise<AutoBackup | undefined> {
  return db.autoBackups.orderBy('at').last()
}

export async function listAutoBackups(): Promise<AutoBackup[]> {
  return db.autoBackups.orderBy('at').reverse().toArray()
}

/** ذخیرهٔ یک نسخهٔ داخلی و حذف قدیمی‌تر از AUTO_KEEP مورد */
export async function saveAutoBackup(json?: string): Promise<number> {
  const at = Date.now()
  const text = json ?? JSON.stringify(await exportAll())
  await db.autoBackups.add({ at, json: text })
  const stale = (await db.autoBackups.orderBy('at').reverse().offset(AUTO_KEEP).primaryKeys()) as number[]
  if (stale.length > 0) await db.autoBackups.bulkDelete(stale)
  return at
}

/**
 * درخواست حافظهٔ ماندگار — true/false؛ null یعنی پشتیبانی نمی‌شود.
 * در اپ اندروید (WebView) داده‌های اپ با eviction مرورگری پاک نمی‌شوند و
 * persist() هم همیشه false برمی‌گرداند؛ بنابراین همان‌جا true در نظر گرفته می‌شود
 * تا هشدار بی‌مورد نمایش داده نشود.
 */
export async function ensurePersistentStorage(): Promise<boolean | null> {
  if (isNative()) return true
  try {
    const st = navigator.storage
    if (!st?.persisted) return null
    if (await st.persisted()) return true
    if (!st.persist) return null
    return await st.persist()
  } catch {
    return null
  }
}
