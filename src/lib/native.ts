import { Capacitor } from '@capacitor/core'

/* ============================================================
   ذخیره/اشتراک فایل در سه محیط:
   - وب و ویندوز (WebView2): دانلود معمولی مرورگر
   - اندروید (Capacitor): نوشتن در کش اپ + پنجرهٔ اشتراک سیستم
   ============================================================ */

export function isNative(): boolean {
  try {
    return Capacitor.isNativePlatform()
  } catch {
    return false
  }
}

export function isAndroid(): boolean {
  try {
    return Capacitor.getPlatform() === 'android'
  } catch {
    return false
  }
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => {
      const s = String(r.result ?? '')
      const i = s.indexOf('base64,')
      resolve(i >= 0 ? s.slice(i + 7) : s)
    }
    r.onerror = () => reject(new Error('encode-failed'))
    r.readAsDataURL(blob)
  })
}

function webDownload(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob)
  try {
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    document.body.appendChild(a)
    a.click()
    a.remove()
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 4000)
  }
}

/**
 * ذخیره/اشتراک فایل:
 * - اندروید: نوشتن در حافظهٔ کش و باز کردن برگهٔ اشتراک (ذخیره در Files، ارسال، …)
 * - وب/ویندوز: دانلود معمولی
 */
export async function saveBlobFile(filename: string, blob: Blob): Promise<void> {
  if (!isNative()) {
    webDownload(filename, blob)
    return
  }
  const [{ Filesystem, Directory }, { Share }] = await Promise.all([
    import('@capacitor/filesystem'),
    import('@capacitor/share'),
  ])
  const data = await blobToBase64(blob)
  const written = await Filesystem.writeFile({
    path: filename,
    data,
    directory: Directory.Cache,
  })
  try {
    await Share.share({
      title: filename,
      url: written.uri,
      dialogTitle: filename,
    })
  } catch {
    /* کاربر پنجرهٔ اشتراک را بست — فایل در کش اپ باقی می‌ماند */
  }
}

/** میان‌بر متن (CSV/JSON/TXT) */
export async function saveTextFile(filename: string, text: string, mime: string): Promise<void> {
  await saveBlobFile(filename, new Blob([text], { type: mime }))
}

/** پوشهٔ مخصوص اپ برای نسخه‌های پشتیبان (اندروید: Android/data/ir.sazora.app/files/SAZORA/backups) */
export const APP_BACKUP_FOLDER = 'SAZORA/backups'

/**
 * ذخیره بی‌صدای فایل در پوشهٔ مخصوص اپ.
 * وب/ویندوز: دانلود معمولی. اندروید: نوشتن در پوشهٔ اپ و برگرداندن مسیر.
 */
export async function saveTextToAppFolder(filename: string, text: string): Promise<string> {
  if (!isNative()) {
    webDownload(filename, new Blob([text], { type: 'application/json' }))
    return ''
  }
  const { Filesystem, Directory } = await import('@capacitor/filesystem')
  const data = await blobToBase64(new Blob([text], { type: 'application/json' }))
  try {
    await Filesystem.mkdir({ path: APP_BACKUP_FOLDER, directory: Directory.External, recursive: true })
  } catch {
    /* پوشه از قبل هست */
  }
  const written = await Filesystem.writeFile({
    path: `${APP_BACKUP_FOLDER}/${filename}`,
    data,
    directory: Directory.External,
    recursive: true,
  })
  return written.uri
}
