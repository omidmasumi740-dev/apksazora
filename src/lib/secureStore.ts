import { Capacitor, registerPlugin } from '@capacitor/core'

/* ============================================================
   ذخیرهٔ امن رازها
   - اندروید: Android Keystore از طریق پلاگین بومی SecureStore
   - وب: localStorage (فقط برای پیش‌نمایش؛ نسخهٔ موبایل بومی است)
   ============================================================ */

interface SecureStorePlugin {
  get(options: { key: string }): Promise<{ value: string | null }>
  set(options: { key: string; value: string }): Promise<void>
  remove(options: { key: string }): Promise<void>
}

const SecureStore = registerPlugin<SecureStorePlugin>('SecureStore')

function isNative(): boolean {
  try {
    return Capacitor.isNativePlatform()
  } catch {
    return false
  }
}

export async function loadSecret(name: string): Promise<string | null> {
  if (isNative()) {
    try {
      const res = await SecureStore.get({ key: name })
      return res.value ?? null
    } catch {
      return null
    }
  }
  try {
    return localStorage.getItem(`sazora-secret-${name}`)
  } catch {
    return null
  }
}

export async function saveSecret(name: string, value: string): Promise<void> {
  if (isNative()) {
    await SecureStore.set({ key: name, value })
    return
  }
  try {
    localStorage.setItem(`sazora-secret-${name}`, value)
  } catch {
    /* حافظه پر */
  }
}

export async function removeSecret(name: string): Promise<void> {
  if (isNative()) {
    try {
      await SecureStore.remove({ key: name })
    } catch {
      /* ignore */
    }
  }
  try {
    localStorage.removeItem(`sazora-secret-${name}`)
  } catch {
    /* ignore */
  }
}

export function deviceName(): string {
  if (isNative()) {
    const ua = typeof navigator !== 'undefined' ? navigator.userAgent : ''
    const m = ua.match(/Android[^;)]*/i)
    return m ? m[0].replace(/Android\s*/i, 'Android ') : 'Android'
  }
  return 'Web'
}