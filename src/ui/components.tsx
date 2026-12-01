import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type InputHTMLAttributes,
} from 'react'
import { formatNumberInput, parseDecimal, parseNumber } from '../lib/format'

/* ============================================================
   کامپوننت‌های پایه دیزاین‌سیستم «بُنا»
   ============================================================ */

export function Panel({
  children,
  className = '',
  pad = true,
}: {
  children: ReactNode
  className?: string
  pad?: boolean
}) {
  return <div className={`card ${pad ? 'p-4 sm:p-5' : ''} ${className}`}>{children}</div>
}

export function SectionHead({
  title,
  action,
  sub,
}: {
  title: string
  action?: ReactNode
  sub?: string
}) {
  return (
    <div className="flex items-center gap-3 mb-3">
      <div className="min-w-0">
        <h2 className="text-[14.5px] font-semibold leading-tight">{title}</h2>
        {sub && <div className="text-xs text-muted mt-0.5">{sub}</div>}
      </div>
      <div className="flex-1 h-px bg-line" />
      {action}
    </div>
  )
}

export function Chip({
  children,
  tone = 'default',
  className = '',
}: {
  children: ReactNode
  tone?: 'default' | 'accent' | 'danger' | 'warn' | 'info' | 'success'
  className?: string
}) {
  const map = {
    default: '',
    accent: 'chip-accent',
    danger: 'chip-danger',
    warn: 'chip-warn',
    info: 'chip-info',
    success: 'chip-success',
  }
  return <span className={`chip ${map[tone]} ${className}`}>{children}</span>
}

export function Bar({ value, className = '' }: { value: number; className?: string }) {
  const v = Math.max(0, Math.min(100, value))
  return (
    <div className={`bar ${className}`}>
      <i style={{ width: `${v}%` }} />
    </div>
  )
}

export function EmptyState({
  icon,
  title,
  hint,
  action,
}: {
  icon: string
  title: string
  hint?: string
  action?: ReactNode
}) {
  return (
    <div className="card p-10 text-center">
      <div className="text-4xl mb-3">{icon}</div>
      <div className="font-semibold">{title}</div>
      {hint && <div className="text-sm text-muted mt-1">{hint}</div>}
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  )
}

/** ورودی متن ساده با لیبل */
export function Field({
  label,
  hint,
  children,
}: {
  label: string
  hint?: string
  children: ReactNode
}) {
  return (
    <label className="block">
      <span className="text-xs font-medium text-muted block mb-1.5">{label}</span>
      {children}
      {hint && <span className="text-[11px] text-faint block mt-1">{hint}</span>}
    </label>
  )
}

export function TextInput(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={`field ${props.className ?? ''}`} />
}

/** کلید میانبر */
export function Kbd({ children }: { children: ReactNode }) {
  return (
    <span
      className="text-[10.5px] font-mono bg-surface-2 border border-line rounded px-1.5 py-px text-muted"
      dir="ltr"
    >
      {children}
    </span>
  )
}

/** دکمه شناور افزودن (FAB) */
export function Fab({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button
      onClick={onClick}
      className="btn btn-primary fixed bottom-[calc(76px+env(safe-area-inset-bottom))] end-4 lg:bottom-6 lg:end-6 z-30 shadow-float h-12 px-5 rounded-full text-sm"
      style={{ boxShadow: 'var(--b-shadow-lg)' }}
    >
      {children}
    </button>
  )
}

/**
 * ورودی عددی با جداکننده هزارگان خودکار.
 * مقدار ذخیره‌شده (value) عدد خام است؛ نمایش با کاما جدا می‌شود.
 * onChange عدد خام را برمی‌گرداند.
 */
export function NumberInput({
  value,
  onChange,
  className = '',
  decimal = false,
  ...rest
}: {
  value: number | string
  onChange: (n: number) => void
  className?: string
  /** اجازهٔ ورود اعشار (مثلاً ۲٫۵ گرم طلا) */
  decimal?: boolean
} & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'>) {
  const raw = value === '' || value === null || value === undefined ? '' : String(value)
  const [text, setText] = useState(() => formatNumberInput(raw))
  const focused = useRef(false)
  const caret = useRef<number | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  // وقتی مقدار از بیرون عوض شود و کاربر در حال تایپ نباشد، نمایش هم‌گام می‌شود
  useEffect(() => {
    if (!focused.current) setText(formatNumberInput(raw))
  }, [raw])

  // نگه‌داشتن مکان نشانگر بعد از افزودن جداکننده
  useLayoutEffect(() => {
    if (caret.current != null && inputRef.current) {
      const pos = Math.min(caret.current, text.length)
      inputRef.current.setSelectionRange(pos, pos)
      caret.current = null
    }
  }, [text])

  function handleChange(e: React.ChangeEvent<HTMLInputElement>) {
    const el = e.target
    const before = el.value.slice(0, el.selectionStart ?? el.value.length)
    const digitsBefore = before.replace(/[^\d]/g, '').length

    let cleaned = el.value
    if (decimal) {
      cleaned = cleaned.replace(/[^\d.]/g, '')
      const parts = cleaned.split('.')
      cleaned = parts.shift()! + (parts.length ? '.' + parts.join('') : '')
    } else {
      cleaned = cleaned.replace(/[^\d]/g, '')
    }

    const formatted = formatNumberInput(cleaned)
    // مکان نشانگر: بعد از همان تعداد رقم که قبل از ویرایش بود
    if (digitsBefore > 0) {
      let seen = 0
      let pos = formatted.length
      for (let i = 0; i < formatted.length; i++) {
        if (/\d/.test(formatted[i]!)) {
          seen++
          if (seen === digitsBefore) {
            pos = i + 1
            break
          }
        }
      }
      caret.current = pos
    } else {
      caret.current = 0
    }

    setText(formatted)
    onChange(decimal ? parseDecimal(cleaned) : parseNumber(cleaned))
  }

  return (
    <input
      {...rest}
      ref={inputRef}
      type="text"
      inputMode={decimal ? 'decimal' : 'numeric'}
      dir="ltr"
      className={`field tabular-nums ${className}`}
      value={text}
      onFocus={(e) => {
        focused.current = true
        rest.onFocus?.(e)
      }}
      onBlur={(e) => {
        focused.current = false
        setText(formatNumberInput(raw))
        rest.onBlur?.(e)
      }}
      onChange={handleChange}
    />
  )
}
