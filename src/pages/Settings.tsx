import { lazy, Suspense, type ReactNode } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { SettingsRow } from './settings/parts'
import AppearancePage from './settings/Appearance'
import AccountPage from './settings/Account'
import DataPage from './settings/Data'
import CloudPage from './settings/Cloud'
import ProfilePage from './settings/Profile'
import AboutPage from './settings/About'
import CategoriesPage from './settings/Categories'
import BankSmsPage from './settings/BankSms'
import { useAuth } from '../auth/AuthProvider'
import { getProfilePhoto } from '../lib/profile'
import { APP_VERSION } from '../version'

const ExportCenterPage = lazy(() => import('./settings/ExportCenter'))

function SettingsPageFallback() {
  return (
    <div className="grid place-items-center py-16 text-faint">
      <div className="page-spinner" />
    </div>
  )
}

export default function SettingsPage() {
  const { section } = useParams<{ section?: string }>()
  switch (section) {
    case 'appearance':
      return <AppearancePage />
    case 'account':
      return <AccountPage />
    case 'data':
      return <DataPage />
    case 'cloud':
      return <CloudPage />
    case 'export':
      return (
        <Suspense fallback={<SettingsPageFallback />}>
          <ExportCenterPage />
        </Suspense>
      )
    case 'categories':
      return <CategoriesPage />
    case 'bank-sms':
      return <BankSmsPage />
    case 'profile':
      return <ProfilePage />
    case 'about':
      return <AboutPage />
    default:
      return <SettingsHome />
  }
}

function SettingsSection({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section className="mt-5">
      <div className="mb-1.5 px-1 text-[11.5px] font-semibold tracking-wide text-faint">
        {label}
      </div>
      <div className="card divide-y divide-line overflow-hidden">{children}</div>
    </section>
  )
}

function SettingsHome() {
  const { t } = useTranslation()
  const nav = useNavigate()
  const auth = useAuth()
  const photo = getProfilePhoto()
  const name = (auth.account?.name ?? '').trim()

  return (
    <div className="b-view mx-auto max-w-2xl">
      <h1 className="text-[21px] font-bold tracking-tight">{t('settings.title')}</h1>
      <p className="mt-0.5 text-[12.5px] text-muted">{t('settings.homeSub')}</p>

      <button
        type="button"
        onClick={() => nav('/settings/account')}
        className="card mt-4 flex w-full items-center gap-3 px-4 py-3 text-start active:bg-surface-2"
      >
        <span className="h-12 w-12 shrink-0 overflow-hidden rounded-full border border-line bg-surface-2">
          {photo ? (
            <img src={photo} alt="" className="h-full w-full object-cover" />
          ) : name ? (
            <span
              className="grid h-full w-full place-items-center text-[18px] font-bold text-white"
              style={{ background: 'linear-gradient(135deg, var(--b-accent), #0ea5e9)' }}
            >
              {name.slice(0, 1)}
            </span>
          ) : (
            <img src="./logo.svg" alt="" className="h-full w-full object-cover" />
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15.5px] font-semibold">
            {name || t('settings.accountStatusGuest')}
          </span>
          <span className="mt-0.5 block truncate text-[12px] text-muted">
            {auth.status === 'cloud'
              ? (auth.cloud?.email ?? t('settings.cloudAccount'))
              : auth.status === 'local'
                ? t('settings.accountStatusLocal')
                : t('settings.accountGuestHint')}
          </span>
        </span>
        <span className="shrink-0 text-[18px] text-faint">‹</span>
      </button>

      <SettingsSection label={t('settings.groupAccount')}>
        <SettingsRow
          icon="🖼️"
          title={t('settings.profileRow')}
          sub={t('settings.profileSub')}
          to="/settings/profile"
        />
        <SettingsRow
          icon="🎨"
          title={t('settings.appearanceRow')}
          sub={t('settings.appearanceSub')}
          to="/settings/appearance"
        />
      </SettingsSection>

      <SettingsSection label={t('settings.groupData')}>
        <SettingsRow
          icon="💾"
          title={t('settings.dataRow')}
          sub={t('settings.dataSub')}
          to="/settings/data"
        />
        <SettingsRow
          icon="☁️"
          title={t('settings.cloudRow')}
          sub={t('settings.cloudSub')}
          to="/settings/cloud"
        />
        <SettingsRow
          icon="📊"
          title={t('settings.exportRow')}
          sub={t('settings.exportSub')}
          to="/settings/export"
        />
      </SettingsSection>

      <SettingsSection label={t('settings.groupTools')}>
        <SettingsRow
          icon="💬"
          title={t('settings.smsRow')}
          sub={t('settings.smsSub')}
          to="/settings/bank-sms"
        />
        <SettingsRow
          icon="🏷️"
          title={t('settings.categoriesRow')}
          sub={t('settings.categoriesSub')}
          to="/settings/categories"
        />
      </SettingsSection>

      <SettingsSection label={t('settings.groupAbout')}>
        <SettingsRow
          icon="ℹ️"
          title={t('settings.aboutRow')}
          sub={t('settings.aboutSub')}
          to="/settings/about"
        />
      </SettingsSection>

      <p className="mt-6 flex flex-col items-center gap-0.5 text-center text-[11.5px] text-faint">
        <span dir="ltr">SAZORA · v{APP_VERSION}</span>
        <span>{t('settings.localOnlyShort')}</span>
      </p>
    </div>
  )
}
