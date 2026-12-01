import type { ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'

/** قالب مشترک زیرصفحه‌های تنظیمات — دکمهٔ برگشت + عنوان */
export function SubPage({
  title,
  hint,
  children,
}: {
  title: string
  hint?: string
  children: ReactNode
}) {
  const { t } = useTranslation()
  const nav = useNavigate()
  return (
    <div className="b-view mx-auto max-w-2xl">
      <button
        type="button"
        onClick={() => nav('/settings')}
        className="-ms-1 mb-3 flex min-h-[44px] items-center gap-1.5 rounded-lg px-1 text-[13px] text-muted hover:text-ink"
      >
        <span aria-hidden>→</span> {t('settings.back')}
      </button>
      <h1 className="text-[21px] font-bold tracking-tight">{title}</h1>
      {hint && <p className="mt-1 text-[13px] leading-relaxed text-muted">{hint}</p>}
      <div className="mt-4 flex flex-col gap-3 pb-4">{children}</div>
    </div>
  )
}

/** ردیف بزرگ صفحهٔ اول تنظیمات */
export function SettingsRow({
  icon,
  title,
  sub,
  to,
  disabled,
  badge,
}: {
  icon: string
  title: string
  sub: string
  to?: string
  disabled?: boolean
  badge?: string
}) {
  const nav = useNavigate()
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => to && nav(to)}
      className="flex min-h-[72px] w-full items-center gap-3 px-4 py-3 text-start transition-colors active:bg-surface-2 disabled:cursor-default disabled:opacity-45"
    >
      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl border border-line bg-surface-2 text-[19px]">
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15.5px] font-semibold leading-tight">{title}</span>
        <span className="mt-0.5 block truncate text-[12.5px] text-muted">{sub}</span>
      </span>
      {badge ? <span className="chip shrink-0">{badge}</span> : <span className="shrink-0 text-[18px] text-faint">‹</span>}
    </button>
  )
}
