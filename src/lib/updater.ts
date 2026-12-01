/* ============================================================
   پل به‌روزرسانی و پوشه‌ها — فقط در نسخهٔ نصبی ویندوز (WebView2)
   در نسخهٔ وب، پیام راهنما برمی‌گرداند.
   ============================================================ */

interface WebViewHost {
  postMessage: (msg: string) => void
  addEventListener: (type: 'message', cb: (e: { data: unknown }) => void) => void
}

function host(): WebViewHost | null {
  try {
    const w = window as unknown as { chrome?: { webview?: WebViewHost } }
    return w.chrome?.webview ?? null
  } catch {
    return null
  }
}

export function hasDesktopBridge(): boolean {
  return !!host()
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => {
      const s = String(r.result ?? '')
      const i = s.indexOf('base64,')
      resolve(i >= 0 ? s.slice(i + 7) : s)
    }
    r.onerror = () => reject(new Error('read-failed'))
    r.readAsDataURL(file)
  })
}

/** دریافت پاسخ از میزبان دسکتاپ */
function waitForHost<T>(match: (data: Record<string, unknown>) => T | undefined, timeout = 60000): Promise<T | null> {
  return new Promise((resolve) => {
    const h = host()
    if (!h) return resolve(null)
    let done = false
    const timer = setTimeout(() => {
      if (!done) {
        done = true
        resolve(null)
      }
    }, timeout)
    const handler = (e: { data: unknown }) => {
      let data: Record<string, unknown>
      try {
        data = typeof e.data === 'string' ? JSON.parse(e.data) : (e.data as Record<string, unknown>)
      } catch {
        return
      }
      const v = match(data)
      if (v !== undefined) {
        done = true
        clearTimeout(timer)
        resolve(v)
      }
    }
    h.addEventListener('message', handler)
  })
}

/** انتخاب پوشه با دیالوگ ویندوز */
export async function chooseFolder(): Promise<string | null> {
  const h = host()
  if (!h) return null
  const p = waitForHost<string>((d) => (d.action === 'folder-selected' ? String(d.path ?? '') : undefined))
  h.postMessage(JSON.stringify({ action: 'choose-folder' }))
  return p
}

/** نصب آپدیت از فایل ZIP — اپ خودش بسته و جایگزین می‌شود */
export async function installUpdateFromFile(file: File): Promise<{ ok: boolean; message: string }> {
  const h = host()
  if (!h) {
    return {
      ok: false,
      message: 'نصب خودکار فقط در نسخهٔ نصبی ویندوز فعال است. در نسخهٔ وب، فایل ZIP جدید را جایگزین کنید.',
    }
  }
  if (!file.name.toLowerCase().endsWith('.zip')) {
    return { ok: false, message: 'فایل آپدیت باید ZIP باشد.' }
  }
  const zip = await fileToBase64(file)
  h.postMessage(JSON.stringify({ action: 'install-update', zip, name: file.name }))
  return { ok: true, message: 'در حال نصب… اپ بسته و دوباره باز می‌شود.' }
}

/** ذخیرهٔ فایل در پوشهٔ مشخص (بکاپ/آپدیت) */
export async function saveFileToFolder(
  filename: string,
  content: string,
  folder: string,
): Promise<{ ok: boolean; path?: string }> {
  const h = host()
  if (!h || !folder) return { ok: false }
  const res = waitForHost<{ ok: boolean; path?: string }>((d) =>
    d.action === 'file-saved' ? { ok: Boolean(d.ok), path: d.path ? String(d.path) : undefined } : undefined,
  )
  h.postMessage(
    JSON.stringify({
      action: 'save-file',
      folder,
      filename,
      base64: btoa(unescape(encodeURIComponent(content))),
    }),
  )
  return (await res) ?? { ok: false }
}
