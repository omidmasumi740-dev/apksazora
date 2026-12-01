import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'

const META = {
  profile: { icon: '👤', key: 'profile' },
  community: { icon: '💬', key: 'community' },
  groups: { icon: '👥', key: 'groups' },
} as const

export type ComingSoonKind = keyof typeof META

/** صفحه‌های آیندهٔ سازورا — فعلاً فقط معرفی می‌شوند */
export default function ComingSoonPage({ kind }: { kind: ComingSoonKind }) {
  const { t } = useTranslation()
  const nav = useNavigate()
  const meta = META[kind]

  return (
    <div className="b-view mx-auto flex max-w-md flex-col items-center px-2 pt-10 text-center">
      <div className="grid h-20 w-20 place-items-center rounded-[26px] border border-line bg-surface-2 text-[34px] shadow-sm">
        {meta.icon}
      </div>
      <h1 className="mt-4 text-[21px] font-bold tracking-tight">{t(`nav.${meta.key}`)}</h1>
      <span className="chip chip-accent mt-2">{t('settings.soon')}</span>
      <p className="mt-3 text-[13.5px] leading-relaxed text-muted">{t(`soon.${meta.key}`)}</p>
      <button type="button" className="btn btn-primary mt-6 min-w-[180px]" onClick={() => nav('/')}>
        {t('soon.backHome')}
      </button>
    </div>
  )
}
