import { useEffect } from 'react'
import { exportAll } from '../db/schema'
import { downloadJSON } from './download'
import { isAndroid } from './native'
import { todayJalali } from './jalali'
import { AUTO_EVERY_MS, latestAutoBackup, saveAutoBackup } from './backupStore'
import { useSettings } from '../store/settings'

/* ============================================================
   بکاپ خودکار روزانه
   - اگر روشن باشد و از آخرین نسخهٔ داخلی بیش از ۲۴ ساعت گذشته باشد،
     یک نسخهٔ داخلی بی‌صدا ساخته می‌شود (۵ نسخهٔ آخر نگه داشته می‌شود).
   - در نسخهٔ وب/ویندوز، همان دانلود روزانهٔ قبلی هم حفظ شده است.
   ============================================================ */
let running = false

export function useAutoBackup(): void {
  useEffect(() => {
    ;(async () => {
      if (running) return
      running = true
      try {
        if (!useSettings.getState().autoBackup) return
        const last = await latestAutoBackup()
        if (last && Date.now() - last.at < AUTO_EVERY_MS) return
        const data = await exportAll()
        await saveAutoBackup(JSON.stringify(data))

        // رفتار قبلی وب/ویندوز: یک فایل دانلود در روز
        if (!isAndroid() && navigator.onLine) {
          const today = todayJalali()
          let lastDownload: string | null = null
          try {
            lastDownload = localStorage.getItem('sazora-autobackup')
          } catch {
            lastDownload = null
          }
          if (lastDownload !== today) {
            await downloadJSON(data, `sazora-auto-${new Date().toISOString().slice(0, 10)}.json`)
            try {
              localStorage.setItem('sazora-autobackup', today)
            } catch {
              /* ignore */
            }
          }
        }
      } catch {
        /* بکاپ خودکار نباید مزاحم کاربر بشه */
      } finally {
        running = false
      }
    })()
  }, [])
}
