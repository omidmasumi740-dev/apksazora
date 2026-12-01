import { useEffect } from 'react'
import Dexie, { type ObservabilitySet } from 'dexie'
import { db, exportAll } from '../db/schema'
import { latestAutoBackup, saveAutoBackup } from './backupStore'
import { isAndroid, isNative, saveTextToAppFolder } from './native'
import { useSettings } from '../store/settings'

/* ============================================================
   ذخیرهٔ خودکار بعد از هر تغییر
   - اول نسخهٔ داخلی (IndexedDB) و یک فایل «آخرین نسخه» در پوشهٔ اپ
   - با debounce و فاصلهٔ حداقل تا نوشتن‌های پیاپی باتری/فضا را نخورد
   - پیامک‌ها و خود نسخه‌های پشتیبان محرک نمی‌شوند
   ============================================================ */

const DEBOUNCE_MS = 45_000
const LOCAL_GAP_MS = 10 * 60_000

const IGNORED_TABLES = new Set(['autoBackups', 'smsMessages'])
const LATEST_FILE = 'sazora-auto-latest.json'

let running = false

export function useAutoSnapshot(): void {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null
    const cancel = () => {
      if (timer) {
        clearTimeout(timer)
        timer = null
      }
    }

    const run = async () => {
      if (running) return
      running = true
      try {
        if (!useSettings.getState().autoBackup) return

        const last = await latestAutoBackup()
        if (!last || Date.now() - last.at >= LOCAL_GAP_MS) {
          const json = JSON.stringify(await exportAll())
          await saveAutoBackup(json)
          if (isAndroid()) {
            try {
              await saveTextToAppFolder(LATEST_FILE, json)
            } catch {
              /* پوشه در دسترس نیست — نسخهٔ داخلی هست */
            }
          }
        }
      } catch {
        /* ذخیرهٔ خودکار نباید مزاحم کاربر شود */
      } finally {
        running = false
      }
    }

    const schedule = () => {
      if (timer) return
      timer = setTimeout(() => {
        timer = null
        void run()
      }, DEBOUNCE_MS)
    }

    const changes = Dexie.on('storagemutated')
    const prefix = `idb://${db.name}/`
    const onMutated = (parts: ObservabilitySet) => {
      for (const key of Object.keys(parts)) {
        if (!key.startsWith(prefix)) continue
        const rest = key.slice(prefix.length)
        const table = rest.slice(0, rest.indexOf('/'))
        if (table && !IGNORED_TABLES.has(table)) {
          schedule()
          return
        }
      }
    }
    changes.subscribe(onMutated)

    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        cancel()
        void run()
      }
    }
    document.addEventListener('visibilitychange', onVisibility)

    let removeAppState: (() => Promise<void>) | null = null
    let disposed = false
    void (async () => {
      try {
        if (!isNative()) return
        const { App } = await import('@capacitor/app')
        const handle = await App.addListener('appStateChange', ({ isActive }) => {
          if (!isActive) {
            cancel()
            void run()
          }
        })
        if (disposed) void handle.remove()
        else removeAppState = () => handle.remove()
      } catch {
        /* ignore */
      }
    })()

    return () => {
      disposed = true
      cancel()
      changes.unsubscribe(onMutated)
      document.removeEventListener('visibilitychange', onVisibility)
      if (removeAppState) void removeAppState()
    }
  }, [])
}
