import JSZip from 'jszip'
import { db, exportAll, replaceTablesFromPayload } from '../db/schema'
import { applyBackupProfile } from './profile'
import { saveAutoBackup } from './backupStore'
import { APP_VERSION } from '../version'
import {
  b64ToBytes,
  bytesToB64,
  decryptText,
  deriveKeyRaw,
  encryptText,
  randomB64,
} from './crypto'
import { deviceName, loadSecret, saveSecret } from './secureStore'
import { ApiError, supabase, type StorageObject } from './supabase'
import { clearSyncDirty, setSeenCloudStamp, syncDirtyVersion } from './syncState'

/* ============================================================
   پشتیبان ابری سازگار با نسخهٔ ویندوز
   - ZIP: metadata.json + payload.bin (AES-GCM)
   - مسیر: {user_id}/{YYYY-MM-DD_HH-mm-ss}.zip
   - کلید تصادفی در حافظهٔ امن دستگاه (Keystore) + کد بازیابی SZR-KEY1
   - فقط جدول‌های مشترک موبایل/ویندوز ارسال می‌شوند
   ============================================================ */

export const MAX_BACKUP_BYTES = 20 * 1024 * 1024
const LARGE_QUOTA_EMAIL = 'omid.24om@gmail.com'
const LARGE_QUOTA_BYTES = Number.POSITIVE_INFINITY

export function backupQuotaBytes(email?: string | null): number {
  return (email ?? '').trim().toLowerCase() === LARGE_QUOTA_EMAIL ? LARGE_QUOTA_BYTES : MAX_BACKUP_BYTES
}

/** نسخهٔ schema همان نسخهٔ ویندوز تا فایل‌ها دوطرفه خوانده شوند */
export const BACKUP_SCHEMA_VERSION = 14

export type CloudErrorCode =
  | 'login_required'
  | 'session_expired'
  | 'offline'
  | 'timeout'
  | 'too_large'
  | 'storage_full'
  | 'rate_limit'
  | 'invalid_file'
  | 'schema_newer'
  | 'need_key'
  | 'wrong_key'
  | 'restore_failed'
  | 'no_backup'
  | 'bad_key'
  | 'unknown'

export class CloudError extends Error {
  code: CloudErrorCode
  constructor(code: CloudErrorCode, message?: string) {
    super(message || code)
    this.code = code
  }
}

export interface BackupEncryption {
  alg: 'AES-GCM'
  kdf: 'PBKDF2-SHA256' | 'none'
  iterations?: number
  salt: string
  iv: string
}

export interface BackupMetadata {
  app: 'sazora'
  app_version: string
  schema_version: number
  created_at: string
  device: string
  encryption?: BackupEncryption
}

export interface CloudBackupItem extends StorageObject {
  stamp: string
}

const LAST_BACKUP_KEY = 'sazora-cloud-last'
export const CLOUD_CHANGED = 'sazora:cloud-changed'

/** نسخه‌هایی که همین اپ موبایل ساخته؛ برای جلوگیری از پر شدن سهمیه قدیمی‌ترها پاک می‌شوند */
const MINE_KEY = 'sazora-cloud-mine'
const CLOUD_KEEP = 30

function readMine(userId: string): string[] {
  try {
    const raw = localStorage.getItem(`${MINE_KEY}-${userId}`)
    const arr: unknown = raw ? JSON.parse(raw) : []
    return Array.isArray(arr) ? arr.filter((n): n is string => typeof n === 'string') : []
  } catch {
    return []
  }
}

function writeMine(userId: string, names: string[]): void {
  try {
    localStorage.setItem(`${MINE_KEY}-${userId}`, JSON.stringify(names.slice(-40)))
  } catch {
    /* ignore */
  }
}

async function deleteCloud(userId: string, token: string, names: string[]): Promise<boolean> {
  if (names.length === 0) return true
  try {
    await supabase.remove(names.map((n) => `${userId}/${n}`), token)
    writeMine(userId, readMine(userId).filter((n) => !names.includes(n)))
    return true
  } catch {
    return false
  }
}

function mapError(err: unknown): CloudError {
  if (err instanceof CloudError) return err
  if (err instanceof ApiError) {
    if (err.code === 'offline' || err.status === 0) return new CloudError('offline')
    if (err.code === 'unauthorized' || err.status === 401) return new CloudError('session_expired')
    if (err.code === 'too_large' || err.status === 413) return new CloudError('too_large')
    if (err.code === 'rate_limit' || err.status === 429) return new CloudError('rate_limit')
    return new CloudError('unknown', err.message)
  }
  return new CloudError('unknown', err instanceof Error ? err.message : undefined)
}

function stampNow(d = new Date()): string {
  return d.toISOString().slice(0, 19).replace('T', '_').replace(/:/g, '-')
}

function notify(): void {
  try {
    window.dispatchEvent(new CustomEvent(CLOUD_CHANGED))
  } catch {
    /* ignore */
  }
}

/* ---------------- کلید ----------------
   کلید رمزگشایی با ورود ایمیل خودکار همگام می‌شود:
   در user_metadata حساب ذخیره می‌شود و هر دستگاه بعد از ورود همان را می‌گیرد.
   کد بازیابی فقط یک نسخهٔ اضطراری از همین کلید است، نه پیش‌نیاز. */

interface KeyRecord {
  salt: string
  key: string
}

function keySecretName(userId: string): string {
  return `cloud-backup-key-${userId}`
}

function isKeyRecord(v: unknown): v is KeyRecord {
  const k = v as KeyRecord
  return !!k && typeof k === 'object' && typeof k.salt === 'string' && typeof k.key === 'string'
}

async function loadKeyRecord(userId: string): Promise<KeyRecord | null> {
  const raw = await loadSecret(keySecretName(userId))
  if (!raw) return null
  try {
    const rec = JSON.parse(raw) as KeyRecord
    if (isKeyRecord(rec)) return rec
  } catch {
    /* ignore */
  }
  return null
}

async function saveKeyRecord(userId: string, rec: KeyRecord): Promise<void> {
  await saveSecret(keySecretName(userId), JSON.stringify(rec))
}

async function fetchAccountKey(token: string): Promise<KeyRecord | null> {
  try {
    const user = await supabase.getUser(token)
    const rec = user.metadata?.backup_key
    return isKeyRecord(rec) ? { salt: rec.salt, key: rec.key } : null
  } catch (err) {
    throw mapError(err)
  }
}

const publishedThisRun = new Set<string>()

async function publishAccountKey(userId: string, token: string, rec: KeyRecord): Promise<void> {
  if (publishedThisRun.has(userId)) return
  try {
    await supabase.updateUserData(token, { backup_key: rec })
    publishedThisRun.add(userId)
  } catch (err) {
    throw mapError(err)
  }
}

/**
 * کلید حساب؛ اولویت با کلید ذخیره‌شده در حساب است تا همهٔ دستگاه‌ها یکی شوند.
 * اگر حساب کلیدی نداشت، کلید همین دستگاه ثبت می‌شود؛ برای دستگاه تازه ساخته می‌شود.
 * با createNew=false (فقط خواندن) کلید تازه ساخته نمی‌شود تا نسخه‌های قدیمی خراب نشوند.
 */
async function ensureKeyRecord(userId: string, token: string, createNew = true): Promise<KeyRecord | null> {
  const remote = await fetchAccountKey(token)
  const local = await loadKeyRecord(userId)

  if (remote) {
    if (!local || local.salt !== remote.salt || local.key !== remote.key) {
      await saveKeyRecord(userId, remote)
    }
    return remote
  }
  if (local) {
    try {
      await publishAccountKey(userId, token, local)
    } catch {
      /* استفادهٔ محلی ادامه دارد؛ ثبت در حساب دفعهٔ بعد تکرار می‌شود */
    }
    return local
  }
  if (!createNew) return null
  const rec: KeyRecord = { salt: randomB64(16), key: randomB64(32) }
  await saveKeyRecord(userId, rec)
  try {
    await publishAccountKey(userId, token, rec)
  } catch {
    /* کلید محلی معتبر است؛ ثبت در حساب دفعهٔ بعد تکرار می‌شود */
  }
  return rec
}

/** آیا کلید رمزگشایی این حساب روی این دستگاه آماده است؟ */
export async function hasBackupKey(userId: string): Promise<boolean> {
  return (await loadKeyRecord(userId)) != null
}

const RECOVERY_PREFIX = 'SZR-KEY1'

/** کد بازیابی (اختیاری) — همان کلید حساب برای نگه‌داری اضطراری */
export async function exportRecoveryCode(userId: string, token: string): Promise<string> {
  const rec = await ensureKeyRecord(userId, token)
  if (!rec) throw new CloudError('need_key')
  return `${RECOVERY_PREFIX}.${rec.salt}.${rec.key}`
}

/** وارد کردن کد بازیابی قدیمی؛ کلید را روی این دستگاه و حساب می‌نشاند */
export async function importRecoveryCode(userId: string, token: string, code: string): Promise<void> {
  const parts = code.trim().split('.')
  if (parts.length !== 3 || parts[0] !== RECOVERY_PREFIX || !parts[1] || !parts[2]) {
    throw new CloudError('bad_key')
  }
  if (parts[1].length > 64 || parts[2].length > 64) throw new CloudError('bad_key')
  try {
    const salt = b64ToBytes(parts[1])
    const key = b64ToBytes(parts[2])
    if (salt.byteLength !== 16 || key.byteLength !== 32) throw new CloudError('bad_key')
  } catch {
    throw new CloudError('bad_key')
  }
  const rec = { salt: parts[1], key: parts[2] }
  publishedThisRun.delete(userId)
  await publishAccountKey(userId, token, rec)
  await saveKeyRecord(userId, rec)
}

/* ---------------- ساخت/بازخوانی ZIP ---------------- */

export interface CreatedBackup {
  bytes: Uint8Array
  metadata: BackupMetadata
  counts: Record<string, number>
}

export async function createBackupZip(userId: string, token: string, email?: string | null): Promise<CreatedBackup> {
  const keyRec = await ensureKeyRecord(userId, token)
  if (!keyRec) throw new CloudError('need_key')
  const payload = await exportAll()
  const counts: Record<string, number> = {}
  for (const [k, v] of Object.entries(payload.data)) counts[k] = Array.isArray(v) ? v.length : 0

  const encrypted = await encryptText(JSON.stringify(payload), keyRec.key)
  const metadata: BackupMetadata = {
    app: 'sazora',
    app_version: APP_VERSION,
    schema_version: BACKUP_SCHEMA_VERSION,
    created_at: new Date().toISOString(),
    device: deviceName(),
    encryption: {
      alg: 'AES-GCM',
      kdf: 'none',
      salt: keyRec.salt,
      iv: encrypted.iv,
    },
  }

  const zip = new JSZip()
  zip.file('metadata.json', JSON.stringify(metadata, null, 2))
  zip.file('payload.bin', b64ToBytes(encrypted.ciphertext))
  const out = await zip.generateAsync({
    type: 'uint8array',
    compression: 'DEFLATE',
    compressionOptions: { level: 9 },
  })

  if (out.byteLength > backupQuotaBytes(email)) throw new CloudError('too_large')
  return { bytes: out, metadata, counts }
}

export interface RestoredBackup {
  metadata: BackupMetadata
  payload: unknown
  counts: Record<string, number>
  total: number
  safetySaved: boolean
}

async function readZip(bytes: Uint8Array): Promise<{
  metadata: BackupMetadata
  encryptedBin: Uint8Array | null
  legacyJson: string | null
}> {
  let zip: JSZip
  try {
    zip = await JSZip.loadAsync(bytes)
  } catch {
    throw new CloudError('invalid_file')
  }
  const metaFile = zip.file('metadata.json')
  if (!metaFile) throw new CloudError('invalid_file')
  let metadata: BackupMetadata
  try {
    metadata = JSON.parse(await metaFile.async('string')) as BackupMetadata
  } catch {
    throw new CloudError('invalid_file')
  }
  if (!metadata || metadata.app !== 'sazora' || typeof metadata.schema_version !== 'number') {
    throw new CloudError('invalid_file')
  }
  if (metadata.schema_version > BACKUP_SCHEMA_VERSION) throw new CloudError('schema_newer')

  const payloadFile = zip.file('payload.bin')
  const dataFile = zip.file('data.json')
  if (payloadFile) return { metadata, encryptedBin: await payloadFile.async('uint8array'), legacyJson: null }
  if (dataFile) return { metadata, encryptedBin: null, legacyJson: await dataFile.async('string') }
  throw new CloudError('invalid_file')
}

function countPayload(payload: unknown): { counts: Record<string, number>; total: number } {
  const p = payload as { data?: Record<string, unknown[]> }
  const counts: Record<string, number> = {}
  let total = 0
  for (const [k, v] of Object.entries(p?.data ?? {})) {
    const n = Array.isArray(v) ? v.length : 0
    counts[k] = n
    total += n
  }
  return { counts, total }
}

async function decryptPayload(
  item: { metadata: BackupMetadata; encryptedBin: Uint8Array | null; legacyJson: string | null },
  keyRec: KeyRecord,
  passphrase?: string,
): Promise<{ payload: unknown; counts: Record<string, number>; total: number }> {
  let text: string
  if (item.encryptedBin) {
    const enc = item.metadata.encryption
    if (!enc || enc.alg !== 'AES-GCM' || !enc.salt || !enc.iv) throw new CloudError('invalid_file')
    if (keyRec.salt === enc.salt) {
      try {
        text = await decryptText({ iv: enc.iv, ciphertext: bytesToB64(item.encryptedBin) }, keyRec.key)
      } catch {
        throw new CloudError('wrong_key')
      }
    } else if (passphrase) {
      const rawKey = await deriveKeyRaw(passphrase, enc.salt)
      try {
        text = await decryptText({ iv: enc.iv, ciphertext: bytesToB64(item.encryptedBin) }, rawKey)
      } catch {
        throw new CloudError('wrong_key')
      }
    } else {
      throw new CloudError('need_key')
    }
  } else {
    text = item.legacyJson as string
  }

  let payload: unknown
  try {
    payload = JSON.parse(text)
  } catch {
    throw new CloudError('invalid_file')
  }
  const p = payload as { app?: string; data?: unknown }
  if (!p || p.app !== 'sazora' || !p.data) throw new CloudError('invalid_file')
  const { counts, total } = countPayload(payload)
  return { payload, counts, total }
}

/* ---------------- عملیات ابری ---------------- */

export function lastCloudBackupAt(): number | null {
  try {
    const n = Number(localStorage.getItem(LAST_BACKUP_KEY) || 0)
    return n > 0 ? n : null
  } catch {
    return null
  }
}

function markCloudNow(): void {
  try {
    localStorage.setItem(LAST_BACKUP_KEY, String(Date.now()))
  } catch {
    /* ignore */
  }
  notify()
}

/** ثبت زمان آخرین همگام‌سازی؛ هم برای آپلود و هم برای اعمال تغییرات ابری */
export function markCloudSynced(): void {
  markCloudNow()
}

/** فهرست بکاپ‌های ZIP این حساب (جدیدترین اول) */
export async function listCloudBackups(userId: string, token: string): Promise<CloudBackupItem[]> {
  const folder = `${userId}/`
  let rows: StorageObject[]
  try {
    rows = await supabase.list(folder, token)
  } catch (err) {
    throw mapError(err)
  }
  return rows
    .filter((r) => r.name.toLowerCase().endsWith('.zip'))
    .map((r) => ({ ...r, path: `${folder}${r.name}`, stamp: r.name.replace(/\.zip$/i, '') }))
    .sort((a, b) => (a.name < b.name ? 1 : -1))
}

/** ساخت و آپلود snapshot جدید — همان رفتار «ذخیره» در ویندوز */
export async function backupToCloud(
  userId: string,
  token: string,
  email?: string | null,
): Promise<CloudBackupItem & { counts: Record<string, number> }> {
  const dirtyVersion = syncDirtyVersion(userId)
  let files = await listCloudBackups(userId, token)
  const quota = backupQuotaBytes(email)
  // اگر نسخه‌های قدیمی با کلید دستگاه دیگری ساخته شده‌اند، کلید تازه نساز (یک‌بار کد بازیابی لازم است)
  const keyRec = await ensureKeyRecord(userId, token, false)
  if (!keyRec && files.length > 0) throw new CloudError('need_key')

  const { bytes, counts } = await createBackupZip(userId, token, email)

  // سهمیه: اول نسخه‌های قدیمیِ خودِ موبایل حذف می‌شوند؛ فایل‌های ویندوز دست نمی‌خورند
  let total = files.reduce((sum, r) => sum + (Number(r.size) || 0), 0)
  if (total + bytes.byteLength > quota) {
    const mineInCloud = readMine(userId).filter((n) => files.some((f) => f.name === n))
    for (const old of mineInCloud) {
      if (total + bytes.byteLength <= quota) break
      if (!(await deleteCloud(userId, token, [old]))) break
      total -= Number(files.find((f) => f.name === old)?.size) || 0
      files = files.filter((f) => f.name !== old)
    }
  }
  if (total + bytes.byteLength > quota) throw new CloudError('storage_full')

  const name = `${stampNow()}.zip`
  const path = `${userId}/${name}`
  try {
    await supabase.uploadBytes(path, bytes, token, 'application/zip')
  } catch (err) {
    throw mapError(err)
  }
  writeMine(userId, [...readMine(userId).filter((n) => n !== name), name])
  // فقط CLOUD_KEEP نسخهٔ آخر موبایل بماند
  const mine = readMine(userId)
  if (mine.length > CLOUD_KEEP) await deleteCloud(userId, token, mine.slice(0, mine.length - CLOUD_KEEP))

  markCloudNow()
  clearSyncDirty(userId, dirtyVersion)
  setSeenCloudStamp(name.replace(/\.zip$/i, ''), userId)
  return { name, path, createdAt: new Date().toISOString(), size: bytes.byteLength, stamp: name.replace(/\.zip$/, ''), counts }
}

/**
 * دریافت و رمزگشایی جدیدترین نسخهٔ قابل خواندن با کلید حساب.
 * نسخه‌های قدیمی‌تر (مثلاً با کلید دستگاه قبلی) رد می‌شوند.
 */
export async function inspectLatestBackup(
  userId: string,
  token: string,
  passphrase?: string,
  preloaded?: CloudBackupItem[],
): Promise<{ item: CloudBackupItem; metadata: BackupMetadata; counts: Record<string, number>; total: number; payload: unknown } | null> {
  const list = preloaded ?? (await listCloudBackups(userId, token))
  if (!list.length) return null

  const keyRec = await ensureKeyRecord(userId, token, false)
  if (!keyRec && !passphrase) throw new CloudError('need_key')

  let lastErr: unknown = null
  for (const item of list.slice(0, 20)) {
    let bytes: Uint8Array
    try {
      bytes = await supabase.downloadBytes(item.path, token)
    } catch (err) {
      throw mapError(err)
    }
    let parsed: Awaited<ReturnType<typeof readZip>>
    try {
      parsed = await readZip(bytes)
    } catch (err) {
      lastErr = err
      continue
    }
    try {
      const dec = await decryptPayload(parsed, keyRec ?? { salt: '', key: '' }, passphrase)
      return { item, metadata: parsed.metadata, counts: dec.counts, total: dec.total, payload: dec.payload }
    } catch (err) {
      if (!(err instanceof CloudError)) throw err
      lastErr = err
      continue
    }
  }
  throw lastErr instanceof CloudError ? lastErr : new CloudError('need_key')
}

/** اعمال payload روی داده‌ها: نسخهٔ ایمنی محلی، سپس جایگزینی جدول‌های موجود */
export async function applyBackupPayload(payload: unknown): Promise<{ safetySaved: boolean }> {
  let safetySaved = false
  try {
    await saveAutoBackup(JSON.stringify(await exportAll()))
    safetySaved = true
  } catch {
    /* حافظهٔ کم — ادامه می‌دهیم */
  }
  try {
    await replaceTablesFromPayload(payload)
    applyBackupProfile((payload as { profile?: unknown }).profile)
  } catch {
    throw new CloudError('restore_failed')
  }
  markCloudNow()
  return { safetySaved }
}

/** دریافت آخرین snapshot و جایگزینی (دکمهٔ «🔄 به‌روزرسانی») */
export async function pullLatestBackup(
  userId: string,
  token: string,
  passphrase?: string,
): Promise<{ item: CloudBackupItem; counts: Record<string, number>; total: number; safetySaved: boolean }> {
  const latest = await inspectLatestBackup(userId, token, passphrase)
  if (!latest) throw new CloudError('no_backup')
  const { safetySaved } = await applyBackupPayload(latest.payload)
  return { item: latest.item, counts: latest.counts, total: latest.total, safetySaved }
}

/** آیا دیتابیس دادهٔ کاری دارد؟ (برای بازیابی خودکار روی دستگاه تازه) */
export async function hasLocalData(): Promise<boolean> {
  const tables = [
    db.projects,
    db.tasks,
    db.transactions,
    db.budgets,
    db.workers,
    db.financeEntries,
    db.attendances,
    db.payments,
    db.stages,
    db.measurements,
    db.assets,
    db.prices,
    db.dayLogs,
    db.projectPhotos,
    db.rateItems,
    db.spaces,
  ]
  for (const table of tables) {
    const n = await (table as unknown as { count(): Promise<number> }).count()
    if (n > 0) return true
  }
  return false
}

export async function pruneOwnBackups(userId: string, token: string, keep = 40): Promise<number> {
  const files = await listCloudBackups(userId, token)
  if (files.length <= keep) return 0
  const mine = readMine(userId)
  const old = files
    .slice(keep)
    .filter((f) => mine.includes(f.name))
    .map((f) => f.name)
  if (old.length === 0) return 0
  await deleteCloud(userId, token, old)
  return old.length
}

/** آزادسازی فضا: قدیمی‌ترین فایل‌ها را حذف می‌کند، حتی اگر از دستگاه دیگری باشند */
export async function pruneOldestAny(userId: string, token: string, keep = 8): Promise<number> {
  const files = await listCloudBackups(userId, token)
  if (files.length <= keep) return 0
  const old = files.slice(keep).map((f) => f.name)
  await deleteCloud(userId, token, old)
  return old.length
}
