import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'

/* ============================================================
   توست سراسری — «ثبت شد» و پیام‌های کوتاه
   ============================================================ */

export function toast(text: string) {
  window.dispatchEvent(new CustomEvent('sazora:toast', { detail: { text } }))
}

type ToastItem = { id: number; text: string }

export function ToastHost() {
  const [items, setItems] = useState<ToastItem[]>([])

  useEffect(() => {
    let seq = 0
    const onToast = (e: Event) => {
      const text = (e as CustomEvent<{ text?: string }>).detail?.text
      if (!text) return
      const id = Date.now() * 100 + ++seq
      setItems((list) => [...list, { id, text }])
      window.setTimeout(() => setItems((list) => list.filter((x) => x.id !== id)), 2200)
    }
    window.addEventListener('sazora:toast', onToast)
    return () => window.removeEventListener('sazora:toast', onToast)
  }, [])

  if (items.length === 0) return null

  return createPortal(
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(96px+env(safe-area-inset-bottom))] z-[70] flex flex-col items-center gap-2 px-4 lg:bottom-6">
      {items.map((t) => (
        <div
          key={t.id}
          role="status"
          className="rounded-full bg-ink px-5 py-2.5 text-[13px] font-semibold text-bg shadow-float b-pop"
        >
          ✓ {t.text}
        </div>
      ))}
    </div>,
    document.body,
  )
}
