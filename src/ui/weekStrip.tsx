import type { ReactNode } from 'react'
import { addDays, startOfWeek, todayJalali, weekdayOf } from '../lib/jalali'
import { faDigits } from '../lib/format'

/* ============================================================
   نوار هفته — ۷ روز از شنبه تا جمعه
   نقطهٔ طلایی زیر روزهایی که مورد دارند، امروز برجسته است.
   ============================================================ */

export function WeekStrip({
  anchor,
  selected,
  onSelect,
  hasItems,
  onPrev,
  onNext,
  onToday,
  action,
  label,
  className = '',
}: {
  /** هفته‌ای که نمایش داده می‌شود — پیش‌فرض: هفتهٔ روز انتخاب‌شده */
  anchor?: string
  selected: string
  onSelect?: (date: string) => void
  hasItems?: (date: string) => boolean
  onPrev?: () => void
  onNext?: () => void
  onToday?: () => void
  action?: ReactNode
  label?: string
  className?: string
}) {
  const today = todayJalali()
  const start = startOfWeek(anchor ?? selected)
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i))
  const hasHeader = !!(label || onPrev || onNext || onToday || action)

  return (
    <div className={`card overflow-hidden ${className}`}>
      {hasHeader && (
        <div className="flex items-center gap-2 border-b border-line px-3 py-2">
          <div className="flex items-center gap-1">
            {onPrev && (
              <button
                type="button"
                onClick={onPrev}
                aria-label="هفته قبل"
                className="grid h-9 w-9 place-items-center rounded-lg text-[16px] text-muted hover:bg-surface-2"
              >
                ›
              </button>
            )}
            {onNext && (
              <button
                type="button"
                onClick={onNext}
                aria-label="هفته بعد"
                className="grid h-9 w-9 place-items-center rounded-lg text-[16px] text-muted hover:bg-surface-2"
              >
                ‹
              </button>
            )}
          </div>
          {label && <span className="text-[13px] font-semibold text-muted">{label}</span>}
          <div className="ms-auto flex items-center gap-1.5">
            {onToday && (
              <button
                type="button"
                onClick={onToday}
                className="rounded-full border border-line px-3 py-1 text-[12px] font-medium text-muted hover:text-ink"
              >
                امروز
              </button>
            )}
            {action}
          </div>
        </div>
      )}

      <div className="grid grid-cols-7 px-1.5 py-2">
        {days.map((d) => {
          const isToday = d === today
          const isSelected = d === selected
          const marked = hasItems?.(d) ?? false
          const content = (
            <>
              <span className="text-[11px] leading-none text-faint">{weekdayOf(d).slice(0, 1)}</span>
              <span
                className={`mt-1 text-[17px] leading-none tabular-nums ${
                  isToday ? 'font-bold' : 'font-semibold'
                }`}
              >
                {faDigits(Number(d.split('-')[2]))}
              </span>
              <span
                className={`mt-1.5 h-1.5 w-1.5 rounded-full ${
                  marked ? 'opacity-100' : 'opacity-0'
                }`}
                style={{ background: 'var(--b-accent)' }}
              />
            </>
          )
          const cls = `flex min-h-[64px] flex-col items-center justify-center rounded-xl transition-colors ${
            isSelected
              ? 'border border-[color:var(--b-accent)] bg-[color:var(--b-accent-soft)] text-[color:var(--b-accent)]'
              : isToday
                ? 'bg-[color:var(--b-accent-soft)] text-ink'
                : 'text-ink hover:bg-surface-2'
          }`
          return onSelect ? (
            <button key={d} type="button" onClick={() => onSelect(d)} className={cls} aria-pressed={isSelected}>
              {content}
            </button>
          ) : (
            <div key={d} className={cls} aria-current={isToday ? 'date' : undefined}>
              {content}
            </div>
          )
        })}
      </div>
    </div>
  )
}
