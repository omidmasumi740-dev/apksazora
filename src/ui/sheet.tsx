import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

/* ============================================================
   برگهٔ پایین (Bottom Sheet) — مشترک همهٔ صفحات موبایل
   پشتهٔ برگه‌ها: دکمهٔ Back اندروید همیشه بالاترین برگه را می‌بندد.
   ============================================================ */

type SheetEntry = { close: () => void }
const sheetStack: SheetEntry[] = []

/** بالاترین برگهٔ باز را می‌بندد — برای دکمهٔ Back اندروید */
export function closeTopSheet(): boolean {
  const top = sheetStack[sheetStack.length - 1]
  if (!top) return false
  top.close()
  return true
}

export function hasOpenSheet(): boolean {
  return sheetStack.length > 0
}

const FOCUSABLE =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'

export function BottomSheet({  open,
  onClose,
  title,
  subtitle,
  children,
  foot,
  tall = false,
  className = '',
  dismissible = true,
}: {
  open: boolean
  onClose: () => void
  title?: string
  subtitle?: string
  children: ReactNode
  /** ناحیهٔ چسبیده به پایین برگه — دکمهٔ ثبت اینجا می‌ماند */
  foot?: ReactNode
  /** برگهٔ ۹۲٪ ارتفاع برای فرم‌ها */
  tall?: boolean
  className?: string
  dismissible?: boolean
}) {
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  const panelRef = useRef<HTMLDivElement>(null)
  const [viewport, setViewport] = useState<{ h: number; top: number } | null>(null)

  useEffect(() => {
    if (!open) return
    const entry: SheetEntry = { close: () => closeRef.current() }
    sheetStack.push(entry)
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        closeRef.current()
        return
      }
      if (e.key !== 'Tab') return
      const panel = panelRef.current
      if (!panel) return
      const nodes = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (el) => el.offsetParent !== null || el === document.activeElement,
      )
      if (nodes.length === 0) return
      const first = nodes[0]!
      const last = nodes[nodes.length - 1]!
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first.focus()
      }
    }
    window.addEventListener('keydown', onKey)

    // کیبورد باز/بسته — ارتفاع برگه با ناحیهٔ دید تنظیم می‌شود
    const vv = typeof window !== 'undefined' ? window.visualViewport : null
    const update = () => {
      if (!vv) return
      setViewport({ h: vv.height, top: vv.offsetTop })
    }
    update()
    vv?.addEventListener('resize', update)
    vv?.addEventListener('scroll', update)

    const t = window.setTimeout(() => panelRef.current?.focus(), 40)

    return () => {
      window.clearTimeout(t)
      window.removeEventListener('keydown', onKey)
      vv?.removeEventListener('resize', update)
      vv?.removeEventListener('scroll', update)
      const i = sheetStack.indexOf(entry)
      if (i >= 0) sheetStack.splice(i, 1)
      document.body.style.overflow = prevOverflow
      setViewport(null)
    }
  }, [open])

  if (!open) return null

  // اگر ویوپورت واقعی (با کیبورد) کوچک‌تر از پنجره است، برگه بالای کیبورد می‌نشیند
  const kbInset = viewport ? Math.max(0, Math.round(window.innerHeight - (viewport.top + viewport.h))) : 0
  const keyboardOpen = !!viewport && kbInset > 80
  const style: React.CSSProperties = tall
    ? keyboardOpen
      ? {
          height: `${Math.round(viewport!.h)}px`,
          maxHeight: `${Math.round(viewport!.h)}px`,
          marginBottom: kbInset,
        }
      : { height: '92dvh', maxHeight: '92dvh', marginBottom: 0 }
    : {
        maxHeight: viewport ? `${Math.min(Math.round(viewport.h), 720)}px` : '88dvh',
        marginBottom: kbInset,
      }

  return createPortal(
    <div className="fixed inset-0 z-[60]" role="dialog" aria-modal="true" aria-label={title}>
      <div
        className="absolute inset-0 bg-black/45 backdrop-blur-[1px]"
        onClick={() => dismissible && closeRef.current()}
      />
      <div
        ref={panelRef}
        tabIndex={-1}
        style={style}
        className={`absolute inset-x-0 bottom-0 mx-auto flex w-full max-w-[560px] flex-col overflow-hidden rounded-t-[26px] border-t border-line bg-surface shadow-float outline-none b-slide-up sm:border-x ${className}`}
      >
        <div className="shrink-0 pt-2.5">
          <div className="mx-auto h-1 w-10 rounded-full bg-line" />
          {(title || dismissible) && (
            <div className="mt-2 flex items-start gap-3 px-5 pb-3">
              <div className="min-w-0 flex-1">
                {title && <h2 className="text-[17px] font-bold leading-tight">{title}</h2>}
                {subtitle && <p className="mt-0.5 text-[13px] text-muted">{subtitle}</p>}
              </div>
              {dismissible && (
                <button
                  type="button"
                  onClick={() => closeRef.current()}
                  aria-label="بستن"
                  className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-line bg-surface-2 text-[15px] text-muted hover:text-ink"
                >
                  ✕
                </button>
              )}
            </div>
          )}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-5">{children}</div>

        {foot && (
          <div className="shrink-0 border-t border-line bg-surface px-5 pt-3 pb-[calc(12px+env(safe-area-inset-bottom))]">
            {foot}
          </div>
        )}
      </div>
    </div>,
    document.body,
  )
}

/* ============================================================
   کشوی کناری (Drawer) — منوی اصلی موبایل؛ در RTL از سمت راست باز می‌شود
   مثل برگهٔ پایین در پشته ثبت می‌شود تا دکمهٔ Back آن را ببندد.
   ============================================================ */
export function SideDrawer({
  open,
  onClose,
  label,
  children,
}: {
  open: boolean
  onClose: () => void
  label?: string
  children: ReactNode
}) {
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  const panelRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const entry: SheetEntry = { close: () => closeRef.current() }
    sheetStack.push(entry)
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        closeRef.current()
        return
      }
      if (e.key !== 'Tab') return
      const panel = panelRef.current
      if (!panel) return
      const nodes = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (el) => el.offsetParent !== null || el === document.activeElement,
      )
      if (nodes.length === 0) return
      const first = nodes[0]!
      const last = nodes[nodes.length - 1]!
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    const timer = window.setTimeout(() => panelRef.current?.focus(), 30)

    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('keydown', onKey)
      const i = sheetStack.indexOf(entry)
      if (i >= 0) sheetStack.splice(i, 1)
      document.body.style.overflow = prevOverflow
    }
  }, [open])

  if (!open) return null

  return createPortal(
    <div className="fixed inset-0 z-[60]" role="dialog" aria-modal="true" aria-label={label}>
      <div
        className="absolute inset-0 bg-black/45 backdrop-blur-[1px]"
        onClick={() => closeRef.current()}
      />
      <div
        ref={panelRef}
        tabIndex={-1}
        className="b-drawer-in absolute inset-y-0 start-0 flex w-[min(324px,86vw)] flex-col overflow-hidden border-e border-line bg-surface shadow-float outline-none"
      >
        {children}
      </div>
    </div>,
    document.body,
  )
}
