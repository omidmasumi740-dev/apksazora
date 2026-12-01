import { NavLink, useNavigate } from 'react-router-dom'
import { useEffect, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/schema'
import { Kbd } from './components'
import { SideDrawer } from './sheet'
import { useSettings } from '../store/settings'
import { PROFILE_EVENT, getProfilePhoto } from '../lib/profile'
import { APP_VERSION } from '../version'
import { useAuth } from '../auth/AuthProvider'
import { CloudError, pullLatestBackup } from '../lib/cloudBackup'
import { faDigits } from '../lib/format'
import { toast } from './toast'

/* ---------- آیکون‌ها ---------- */
type IconFn = (cls?: string) => ReactNode

function svg(path: ReactNode, cls = 'w-[17px] h-[17px]') {
  return (
    <svg className={cls} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      {path}
    </svg>
  )
}

const I: Record<string, IconFn> = {
  today: (cls) =>
    svg(
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v5l3 2" />
      </>,
      cls,
    ),
  inbox: (cls) =>
    svg(
      <>
        <path d="M4 13h4l2 3h4l2-3h4" />
        <path d="M5 5h14l2 8v6H3v-6z" />
      </>,
      cls,
    ),
  projects: (cls) =>
    svg(
      <>
        <path d="M3 21h18M5 21V7l7-4 7 4v14M9 21v-5h6v5" />
      </>,
      cls,
    ),
  workers: (cls) =>
    svg(
      <>
        <rect x="3" y="4" width="18" height="17" rx="2" />
        <path d="M3 9h18M8 2v4M16 2v4M8 14h.01M12 14h.01M16 14h.01M8 18h.01M12 18h.01" />
      </>,
      cls,
    ),
  finance: (cls) =>
    svg(
      <>
        <path d="M3 17 9 11l4 4 8-8" />
        <path d="M21 3h-5v5" />
      </>,
      cls,
    ),
  settings: (cls) =>
    svg(
      <>
        <circle cx="12" cy="12" r="3" />
        <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1A1.7 1.7 0 0 0 9 19.4a1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1A1.7 1.7 0 0 0 4.6 9a1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
      </>,
      cls,
    ),
  more: (cls) =>
    svg(
      <>
        <circle cx="5" cy="12" r="1.6" fill="currentColor" stroke="none" />
        <circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none" />
        <circle cx="19" cy="12" r="1.6" fill="currentColor" stroke="none" />
      </>,
      cls,
    ),
  search: (cls) =>
    svg(
      <>
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-3.5-3.5" />
      </>,
      cls,
    ),
  plus: (cls) =>
    svg(
      <>
        <path d="M12 5v14M5 12h14" />
      </>,
      cls,
    ),
  menu: (cls) =>
    svg(
      <>
        <path d="M4 6h16M4 12h16M4 18h16" />
      </>,
      cls,
    ),
  profile: (cls) =>
    svg(
      <>
        <circle cx="12" cy="8" r="4" />
        <path d="M4 21c1.5-3.6 4.5-5.4 8-5.4s6.5 1.8 8 5.4" />
      </>,
      cls,
    ),
  community: (cls) =>
    svg(
      <>
        <path d="M21 11.5a8.5 8.5 0 0 1-12.2 7.6L4 21l1.9-4.8A8.5 8.5 0 1 1 21 11.5z" />
        <path d="M8.5 11.5h.01M12 11.5h.01M15.5 11.5h.01" />
      </>,
      cls,
    ),
  groups: (cls) =>
    svg(
      <>
        <circle cx="9" cy="8" r="3" />
        <path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6" />
        <path d="M16 5.4a3 3 0 0 1 0 5.2M18.2 14.2c1.7.9 2.8 2.9 2.8 5.1" />
      </>,
      cls,
    ),
  close: (cls) =>
    svg(
      <>
        <path d="M6 6l12 12M18 6 6 18" />
      </>,
      cls,
    ),
}

/** چهار تب ثابت موبایل — مستقل از تنظیمات «مخفی کردن بخش‌ها» */
const MAIN: { to: string; key: string; icon: IconFn; end?: boolean }[] = [
  { to: '/', key: 'today', icon: I.today, end: true },
  { to: '/projects', key: 'projects', icon: I.projects },
  { to: '/workers', key: 'workers', icon: I.workers },
  { to: '/finance', key: 'finance', icon: I.finance },
]

/** بخش‌های آیندهٔ سازورا — فعلاً فقط معرفی */
const NETWORK: { to: string; key: string; icon: IconFn }[] = [
  { to: '/profile', key: 'profile', icon: I.profile },
  { to: '/community', key: 'community', icon: I.community },
  { to: '/groups', key: 'groups', icon: I.groups },
]

const VERSION = APP_VERSION

/** شمارنده‌های نوار ناوبری */
function useNavCounts() {
  const todoCount = useLiveQuery(async () => {
    const all = await db.tasks.where('status').notEqual('done').toArray()
    return all.filter((x) => !x.parentId).length
  }, [], 0)

  const projects = useLiveQuery(() => db.projects.toArray(), [], [])
  const activeProjects = projects.filter((p) => p.status !== 'done')
  const activeWorkers = useLiveQuery(
    async () => (await db.workers.toArray()).filter((w) => w.active).length,
    [],
    0,
  )

  const counts: Record<string, number | undefined> = {
    today: todoCount,
    projects: activeProjects.length,
    workers: activeWorkers,
  }
  return { counts, projects }
}

function openSearchSheet() {
  window.dispatchEvent(new CustomEvent('sazora:search'))
}

export function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { t } = useTranslation()
  const userName = useSettings((s) => s.userName)
  const { counts, projects } = useNavCounts()
  const activeProjects = projects.filter((p) => p.status !== 'done')

  return (
    <aside className="bg-surface border-line h-full flex flex-col overflow-y-auto">
      {/* برند */}
      <div className="flex items-center gap-2.5 px-4 pt-4 pb-1">
        <img src="./logo.svg" alt="SAZORA" className="w-9 h-9 shrink-0" />
        <div className="min-w-0">
          <div className="font-bold text-[16px] tracking-wide leading-tight" dir="ltr" style={{ textAlign: 'start' }}>
            SAZORA
          </div>
          {userName.trim() && (
            <div className="text-[11.5px] text-muted truncate">{userName.trim()}</div>
          )}
        </div>
        <span className="ms-auto text-[10px] text-faint bg-surface-2 border border-line rounded px-1.5">
          v{VERSION}
        </span>
      </div>

      {/* ناوبری اصلی */}
      <nav className="px-2.5 pt-3 flex flex-col gap-0.5">
        {MAIN.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            onClick={onNavigate}
            className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
          >
            {item.icon()}
            <span className="truncate">{t(`nav.${item.key}`)}</span>
            {counts[item.key] ? (
              <span className="ms-auto text-[11px] bg-surface-2 border border-line text-muted rounded-full px-2 leading-[18px]">
                {counts[item.key]}
              </span>
            ) : null}
          </NavLink>
        ))}
      </nav>

      {/* فضاها / پروژه‌ها */}
      <div className="px-4 mt-5">
        <div className="text-[11px] text-faint font-semibold tracking-wide mb-2 flex items-center justify-between">
          <span>{t('nav.spaces')}</span>
        </div>
        <div className="flex flex-col gap-0.5">
          {activeProjects.slice(0, 5).map((p) => (
            <NavLink
              key={p.id}
              to={`/projects/${p.id}`}
              onClick={onNavigate}
              className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
            >
              <span
                className="w-2 h-2 rounded-sm shrink-0"
                style={{ background: statusColor(p.status) }}
              />
              <span className="truncate text-[12.5px]">{p.name}</span>
            </NavLink>
          ))}
        </div>
      </div>

      {/* شبکهٔ سازورا — بخش‌های آینده */}
      <div className="px-4 mt-5">
        <div className="text-[11px] text-faint font-semibold tracking-wide mb-2">
          {t('nav.network')}
        </div>
        <div className="flex flex-col gap-0.5">
          {NETWORK.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              onClick={onNavigate}
              className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
            >
              {item.icon()}
              <span className="truncate">{t(`nav.${item.key}`)}</span>
              <span className="ms-auto shrink-0 rounded-full border border-line px-2 text-[10px] leading-[18px] text-faint">
                {t('nav.soon')}
              </span>
            </NavLink>
          ))}
        </div>
      </div>

      {/* تنظیمات */}
      <div className="px-2.5 mt-5 mb-4">
        <NavLink
          to="/settings"
          onClick={onNavigate}
          className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
        >
          {I.settings()}
          <span>{t('nav.settings')}</span>
        </NavLink>
      </div>

      {/* جست‌وجو */}
      <div className="mt-auto px-3 pb-4">
        <button
          className="w-full flex items-center gap-2 bg-surface-2 border border-line rounded-lg px-3 py-2 text-[13px] text-faint hover:border-faint transition-colors"
          onClick={openSearchSheet}
        >
          {I.search('w-3.5 h-3.5')}
          <span className="truncate">{t('common.search')}</span>
          <span className="ms-auto">
            <Kbd>Ctrl K</Kbd>
          </span>
        </button>
      </div>
    </aside>
  )
}

export function statusColor(status: string): string {
  switch (status) {
    case 'active':
      return 'var(--b-orange)'
    case 'waiting':
      return 'var(--b-amber)'
    case 'paused':
      return 'var(--b-gray)'
    case 'done':
      return 'var(--b-green)'
    default:
      return 'var(--b-gray)'
  }
}

/** نوار بالا — موبایل: لوگو (منوی اصلی) + جست‌وجو · دسکتاپ: عنوان، تاریخ و ابزارها */
export function Topbar({ title, onOpenMenu }: { title: string; onOpenMenu: () => void }) {
  const { t } = useTranslation()
  const settings = useSettings()
  const nav = useNavigate()
  const auth = useAuth()
  const [pulling, setPulling] = useState(false)
  const [photo, setPhoto] = useState<string | null>(() => getProfilePhoto())

  async function quickPull() {
    if (pulling) return
    if (!auth.cloud) {
      nav('/settings/account')
      return
    }
    if (!window.confirm(t('quickSave.pullConfirm'))) return
    setPulling(true)
    try {
      const token = await auth.getToken()
      if (!token) throw new CloudError('session_expired')
      const res = await pullLatestBackup(auth.cloud.userId, token)
      toast(t('quickSave.pullDoneTotal', { n: faDigits(res.total) }))
      setTimeout(() => window.location.reload(), 900)
    } catch (e) {
      const code = e instanceof CloudError ? e.code : ''
      if (code === 'need_key') toast(t('quickSave.pullNeedKey'))
      else if (code === 'no_backup') toast(t('quickSave.pullNoBackup'))
      else if (code === 'offline') toast(t('settings.cloudErrOffline'))
      else toast(t('settings.cloudErrGeneric'))
    } finally {
      setPulling(false)
    }
  }

  useEffect(() => {
    const refresh = () => setPhoto(getProfilePhoto())
    window.addEventListener(PROFILE_EVENT, refresh)
    window.addEventListener('storage', refresh)
    return () => {
      window.removeEventListener(PROFILE_EVENT, refresh)
      window.removeEventListener('storage', refresh)
    }
  }, [])

  const now = new Date()
  const dateLabel = new Intl.DateTimeFormat(settings.lang === 'fa' ? 'fa-IR' : 'en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(now)

  return (
    <header className="shrink-0 border-b border-line bg-bg pt-[env(safe-area-inset-top)]">
      <div className="h-14 flex items-center gap-2 px-4 sm:px-6">
        {/* موبایل: دکمهٔ منو + برند */}
        <button
          type="button"
          onClick={onOpenMenu}
          aria-label={t('nav.mainMenu')}
          className="lg:hidden -ms-1 grid h-11 w-11 shrink-0 place-items-center rounded-xl text-ink active:bg-surface-2"
        >
          {I.menu('w-[22px] h-[22px]')}
        </button>
        <NavLink to="/" className="lg:hidden flex min-h-[44px] items-center gap-2 rounded-xl pe-1">
          <img src="./logo.svg" alt="" className="h-8 w-8 shrink-0" />
          <span className="text-[15px] font-bold tracking-wide" dir="ltr">
            SAZORA
          </span>
        </NavLink>

        {/* دسکتاپ: عنوان صفحه و تاریخ */}
        <div className="hidden lg:block font-bold text-[15px] truncate">{title}</div>
        <div className="hidden md:block text-[12.5px] text-muted border-s border-line ps-4 truncate">
          {dateLabel}
        </div>

        <div className="ms-auto flex items-center gap-2">
          <button
            type="button"
            onClick={() => void quickPull()}
            disabled={pulling}
            aria-label={t('quickSave.refreshTitle')}
            title={t('quickSave.refreshTitle')}
            className="grid h-11 w-11 place-items-center rounded-xl border border-line bg-surface text-muted hover:bg-surface-2 transition-colors disabled:opacity-60"
          >
            <span className={pulling ? 'inline-block animate-spin' : ''}>🔄</span>
          </button>
          <button
            className="grid h-11 w-11 place-items-center rounded-xl border border-line bg-surface text-muted hover:bg-surface-2 transition-colors lg:h-auto lg:w-auto lg:gap-1.5 lg:px-3 lg:py-1.5"
            onClick={openSearchSheet}
            aria-label={t('common.search')}
          >
            {I.search('w-[19px] h-[19px] lg:w-4 lg:h-4')}
            <span className="hidden lg:inline text-[13px] text-faint">{t('common.search')}</span>
          </button>
          <button
            className="hidden lg:grid w-8 h-8 rounded-lg border border-line bg-surface place-items-center text-muted hover:bg-surface-2 transition-colors"
            onClick={settings.toggleTheme}
            title={settings.theme === 'light' ? t('settings.dark') : t('settings.light')}
          >
            {settings.theme === 'light' ? '◐' : '◑'}
          </button>
          <button
            className="hidden lg:grid w-8 h-8 rounded-lg border border-line bg-surface place-items-center text-muted hover:bg-surface-2 transition-colors text-[12px] font-semibold"
            onClick={() => settings.setLang(settings.lang === 'fa' ? 'en' : 'fa')}
            title={t('settings.language')}
          >
            {settings.lang === 'fa' ? 'EN' : 'فا'}
          </button>
          <NavLink
            to="/settings"
            className="hidden lg:block w-8 h-8 rounded-full overflow-hidden border border-line bg-surface-2"
            aria-label={t('nav.settings')}
          >
            <Avatar photo={photo} name={settings.userName} size={32} />
          </NavLink>
        </div>
      </div>
    </header>
  )
}

function Avatar({
  photo,
  name,
  size = 32,
}: {
  photo: string | null
  name: string
  size?: number
}) {
  if (photo) {
    return <img src={photo} alt="" className="w-full h-full object-cover" style={{ width: size, height: size }} />
  }
  if (name.trim()) {
    return (
      <span
        className="w-full h-full grid place-items-center text-white text-xs font-semibold"
        style={{ background: 'linear-gradient(135deg, var(--b-accent), #0ea5e9)', fontSize: size / 2.7 }}
      >
        {name.trim().slice(0, 1)}
      </span>
    )
  }
  return <img src="./logo.svg" alt="SAZORA" className="w-full h-full object-cover" />
}

/** نوار ناوبری پایین — چهار تب ثابت */
export function BottomNav() {
  const { t } = useTranslation()
  const { counts } = useNavCounts()

  const item = (it: (typeof MAIN)[number]) => (
    <NavLink
      key={it.to}
      to={it.to}
      end={it.end}
      className={({ isActive }) =>
        `relative flex flex-1 min-w-0 flex-col items-center justify-center gap-1 h-[66px] transition-colors ${
          isActive ? 'text-accent' : 'text-faint'
        }`
      }
    >
      <span className="relative">
        {it.icon('w-[23px] h-[23px]')}
        {counts[it.key] ? (
          <span className="absolute -top-1 -end-2 min-w-[16px] h-4 px-1 rounded-full bg-accent text-[9px] leading-4 text-center font-bold text-white">
            {counts[it.key]}
          </span>
        ) : null}
      </span>
      <span className="text-[12px] leading-none font-medium whitespace-nowrap">
        {t(`nav.short.${it.key}`)}
      </span>
    </NavLink>
  )

  return (
    <nav
      className="mobile-bottom-nav lg:hidden fixed inset-x-0 bottom-0 z-30 bg-surface/95 backdrop-blur border-t border-line pb-[env(safe-area-inset-bottom)]"
      aria-label={t('nav.sections')}
    >
      <div className="flex items-stretch">{MAIN.map(item)}</div>
    </nav>
  )
}

/** منوی اصلی موبایل — کشوی سمت راست */
export function MainMenuDrawer({
  open,
  onClose,
  onNavigate,
  onQuickAdd,
}: {
  open: boolean
  onClose: () => void
  onNavigate: (path: string) => void
  onQuickAdd: () => void
}) {
  const { t } = useTranslation()
  const settings = useSettings()
  const userName = settings.userName.trim()
  const [photo, setPhoto] = useState<string | null>(() => getProfilePhoto())

  useEffect(() => {
    if (open) setPhoto(getProfilePhoto())
  }, [open])

  const soon = (
    <span className="ms-auto shrink-0 rounded-full border border-line px-2 text-[10px] leading-[18px] text-faint">
      {t('nav.soon')}
    </span>
  )
  const rowClass = 'nav-item min-h-[48px] text-[14.5px]'

  return (
    <SideDrawer open={open} onClose={onClose} label={t('nav.mainMenu')}>
      <div className="flex min-h-0 flex-1 flex-col pt-[env(safe-area-inset-top)]">
        <div className="flex items-center gap-2.5 px-4 pb-3 pt-3">
          <button
            type="button"
            onClick={() => {
              onClose()
              onNavigate('/settings/account')
            }}
            className="flex min-w-0 flex-1 items-center gap-2.5 rounded-xl text-start active:opacity-70"
          >
            <span className="h-11 w-11 shrink-0 overflow-hidden rounded-full border border-line bg-surface-2">
              <Avatar photo={photo} name={userName} size={44} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[14.5px] font-semibold">
                {userName || t('settings.accountStatusGuest')}
              </span>
              <span className="block truncate text-[11.5px] text-faint">
                {userName ? t('settings.accountSub') : t('settings.accountGuestHint')}
              </span>
            </span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-line bg-surface-2 text-muted active:bg-surface-3"
          >
            {I.close('w-[18px] h-[18px]')}
          </button>
        </div>

        <div className="px-3 pb-1">
          <button
            type="button"
            className="flex min-h-[48px] w-full items-center gap-2 rounded-xl border border-line bg-surface-2 px-3 text-[14px] text-muted active:bg-surface-3"
            onClick={() => {
              onClose()
              window.setTimeout(openSearchSheet, 120)
            }}
          >
            {I.search('w-4 h-4')}
            <span>{t('common.search')}</span>
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-3 pt-3">
          <div className="px-2 pb-1.5 text-[11.5px] font-semibold text-faint">
            {t('nav.network')}
          </div>
          <div className="flex flex-col gap-0.5">
            {NETWORK.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                onClick={onClose}
                className={({ isActive }) => `${rowClass} ${isActive ? 'active' : ''}`}
              >
                {item.icon('w-[19px] h-[19px]')}
                <span>{t(`nav.${item.key}`)}</span>
                {soon}
              </NavLink>
            ))}
          </div>

          <div className="mt-4 px-2 pb-1.5 text-[11.5px] font-semibold text-faint">
            {t('settings.groupTools')}
          </div>
          <div className="flex flex-col gap-0.5">
            <button
              type="button"
              onClick={() => {
                onClose()
                window.setTimeout(onQuickAdd, 140)
              }}
              className={`${rowClass} w-full text-start`}
            >
              {I.plus('w-[19px] h-[19px]')}
              <span>{t('nav.quickAddRow')}</span>
            </button>
            <NavLink
              to="/settings/bank-sms"
              onClick={onClose}
              className={({ isActive }) => `${rowClass} ${isActive ? 'active' : ''}`}
            >
              <span className="w-[19px] text-center text-[15px] leading-none">💬</span>
              <span>{t('settings.smsRow')}</span>
            </NavLink>
            <NavLink
              to="/settings/categories"
              onClick={onClose}
              className={({ isActive }) => `${rowClass} ${isActive ? 'active' : ''}`}
            >
              <span className="w-[19px] text-center text-[15px] leading-none">🏷️</span>
              <span>{t('settings.categoriesRow')}</span>
            </NavLink>
            <NavLink
              to="/settings/data"
              onClick={onClose}
              className={({ isActive }) => `${rowClass} ${isActive ? 'active' : ''}`}
            >
              <span className="w-[19px] text-center text-[15px] leading-none">💾</span>
              <span>{t('settings.dataRow')}</span>
            </NavLink>
            <NavLink
              to="/settings/cloud"
              onClick={onClose}
              className={({ isActive }) => `${rowClass} ${isActive ? 'active' : ''}`}
            >
              <span className="w-[19px] text-center text-[15px] leading-none">☁️</span>
              <span>{t('settings.cloudRow')}</span>
            </NavLink>
            <NavLink
              to="/settings/about"
              onClick={onClose}
              className={({ isActive }) => `${rowClass} ${isActive ? 'active' : ''}`}
            >
              <span className="w-[19px] text-center text-[15px] leading-none">ℹ️</span>
              <span>{t('settings.aboutRow')}</span>
            </NavLink>
          </div>

          <div className="mt-4 flex flex-col gap-0.5">
            <NavLink
              to="/settings"
              onClick={onClose}
              className={({ isActive }) => `${rowClass} ${isActive ? 'active' : ''}`}
            >
              {I.settings('w-[19px] h-[19px]')}
              <span>{t('nav.settings')}</span>
            </NavLink>
          </div>
        </div>

        <div className="shrink-0 border-t border-line px-3 pb-[calc(10px+env(safe-area-inset-bottom))] pt-3">
          <div className="flex gap-2">
            <button type="button" className="btn min-h-[48px] flex-1" onClick={() => settings.toggleTheme()}>
              <span>{settings.theme === 'light' ? '◐' : '◑'}</span>
              <span>{settings.theme === 'light' ? t('settings.dark') : t('settings.light')}</span>
            </button>
            <button
              type="button"
              className="btn min-h-[48px] flex-1"
              onClick={() => settings.setLang(settings.lang === 'fa' ? 'en' : 'fa')}
            >
              <span className="text-[12px] font-semibold">{settings.lang === 'fa' ? 'EN' : 'فا'}</span>
              <span>{t('settings.language')}</span>
            </button>
          </div>
          <p className="mt-2 text-center text-[11px] text-faint" dir="ltr">
            SAZORA · v{VERSION}
          </p>
        </div>
      </div>
    </SideDrawer>
  )
}
