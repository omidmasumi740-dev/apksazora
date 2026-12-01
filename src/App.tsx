import { Component, lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react'
import { HashRouter, Routes, Route, useLocation, useNavigate, Navigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { db, type Project, type Task, type Transaction, type Worker } from './db/schema'
import { BottomNav, MainMenuDrawer, Sidebar, Topbar } from './ui/layout'
import { QuickAddSheet } from './ui/quickAdd'
import { closeTopSheet } from './ui/sheet'
import { ToastHost, toast } from './ui/toast'
import { useAutoBackup } from './lib/autoBackup'
import { useCloudAutoBackup } from './lib/cloudAuto'
import { useAutoSnapshot } from './lib/autoSnapshot'
import { useCategorySync } from './lib/categories'
import { checkDailyUpdate } from './lib/appUpdate'
import { AuthProvider, useAuth } from './auth/AuthProvider'

/* صفحات جداگانه بارگذاری می‌شن تا بار اول اپ سبک‌تر باز شود */
const TodayPage = lazy(() => import('./pages/Today'))
const ProjectsPage = lazy(() => import('./pages/Projects'))
const ProjectDetail = lazy(() => import('./pages/ProjectDetail'))
const WorkersPage = lazy(() => import('./pages/Workers'))
const FinancePage = lazy(() => import('./pages/Finance'))
const SettingsPage = lazy(() => import('./pages/Settings'))
const ComingSoonPage = lazy(() => import('./pages/ComingSoon'))

function PageFallback() {
  return (
    <div className="grid place-items-center py-16 text-faint">
      <div className="page-spinner" />
    </div>
  )
}

/** Shell و مسیرهای عادی تنها پس از اعمال لینک ایمیل mount می‌شوند. */
function AuthGate({ children }: { children: ReactNode }) {
  const { ready } = useAuth()
  return ready ? children : <PageFallback />
}

const TITLES: Record<string, string> = {
  '/': 'nav.today',
  '/projects': 'nav.projects',
  '/workers': 'nav.workers',
  '/finance': 'nav.finance',
  '/settings': 'nav.settings',
  '/profile': 'nav.profile',
  '/community': 'nav.community',
  '/groups': 'nav.groups',
}

/** رویداد سفارشی برای باز کردن سرچ از هر جای اپ */
export function openGlobalSearch() {
  window.dispatchEvent(new CustomEvent('sazora:search'))
}

/** مودال جست‌وجوی سراسری — با Ctrl+K یا دکمه سرچ باز می‌شود */
function GlobalSearch() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')

  useEffect(() => {
    const onEvent = () => {
      setQ('')
      setOpen(true)
    }
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setQ('')
        setOpen(true)
      } else if (e.key === 'Escape') {
        setOpen(false)
      }
    }
    window.addEventListener('sazora:search', onEvent)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('sazora:search', onEvent)
      window.removeEventListener('keydown', onKey)
    }
  }, [])

  const [data, setData] = useState<{
    tasks: Task[]
    projects: Project[]
    workers: Worker[]
    transactions: Transaction[]
  } | null>(null)

  // داده‌های جست‌وجو فقط وقتی مودال باز است خوانده می‌شوند (حافظه و زمان شروع اپ)
  useEffect(() => {
    if (!open) {
      setData(null)
      return
    }
    let cancelled = false
    void (async () => {
      const [tasks, projects, workers, transactions] = await Promise.all([
        db.tasks.toArray(),
        db.projects.toArray(),
        db.workers.toArray(),
        db.transactions.toArray(),
      ])
      if (!cancelled) setData({ tasks, projects, workers, transactions })
    })()
    return () => {
      cancelled = true
    }
  }, [open])

  const tasks = data?.tasks ?? []
  const projects = data?.projects ?? []
  const workers = data?.workers ?? []
  const transactions = data?.transactions ?? []

  function go(path: string) {
    setOpen(false)
    setQ('')
    navigate(path)
  }

  if (!open) return null

  const needle = q.trim().toLowerCase()
  const hasQuery = needle.length > 0
  const match = (s: string | null | undefined) =>
    hasQuery && (s ?? '').toLowerCase().includes(needle)

  const foundTasks = hasQuery
    ? tasks.filter((x) => match(x.title) || match(x.notes)).slice(0, 8)
    : []
  const foundProjects = hasQuery ? projects.filter((p) => match(p.name)).slice(0, 8) : []
  const foundWorkers = hasQuery
    ? workers.filter((w) => match(w.name) || match(w.role)).slice(0, 8)
    : []
  const foundTx = hasQuery
    ? transactions
        .filter((x) => match(x.category) || match(x.note))
        .slice(0, 8)
    : []

  const groups: { label: string; rows: { key: string; title: string; sub?: string; path: string }[] }[] = [
    {
      label: t('nav.today'),
      rows: foundTasks.map((x) => ({
        key: `t-${x.id}`,
        title: x.title,
        sub: x.notes?.slice(0, 60),
        path: '/',
      })),
    },
    {
      label: t('nav.projects'),
      rows: foundProjects.map((p) => ({
        key: `p-${p.id}`,
        title: p.name,
        path: `/projects/${p.id}`,
      })),
    },
    {
      label: t('nav.workers'),
      rows: foundWorkers.map((w) => ({
        key: `w-${w.id}`,
        title: w.name,
        sub: w.role,
        path: '/workers',
      })),
    },
    {
      label: t('nav.finance'),
      rows: foundTx.map((x) => ({
        key: `x-${x.id}`,
        title: x.category,
        sub: x.note?.slice(0, 60),
        path: '/finance',
      })),
    },
  ]
  const total = groups.reduce((n, g) => n + g.rows.length, 0)

  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true">
      <div className="absolute inset-0 bg-black/40" onClick={() => setOpen(false)} />
      <div className="absolute inset-x-0 bottom-0 sm:inset-x-0 sm:top-[12%] sm:bottom-auto sm:mx-auto w-full sm:w-[min(560px,92vw)] bg-surface border border-line rounded-t-2xl sm:rounded-xl shadow-float overflow-hidden pb-[env(safe-area-inset-bottom)] sm:pb-0">
        <div className="p-3 border-b border-line">
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t('common.search')}
            className="w-full bg-surface-2 border border-line rounded-lg px-3 py-2 text-[14px] outline-none focus:border-accent"
          />
        </div>
        <div className="max-h-[60dvh] sm:max-h-[50vh] overflow-y-auto p-2">
          {!hasQuery ? (
            <div className="text-[12.5px] text-faint text-center py-6">
              {t('common.search')}… (Ctrl+K)
            </div>
          ) : total === 0 ? (
            <div className="text-[12.5px] text-faint text-center py-6">{t('common.noResults')}</div>
          ) : (
            groups
              .filter((g) => g.rows.length > 0)
              .map((g) => (
                <div key={g.label} className="mb-2">
                  <div className="text-[11px] text-faint font-semibold px-2 py-1">{g.label}</div>
                  {g.rows.map((r) => (
                    <button
                      key={r.key}
                      className="w-full text-start px-3 py-2 rounded-lg hover:bg-surface-2 transition-colors"
                      onClick={() => go(r.path)}
                    >
                      <div className="text-[13.5px] font-semibold truncate">{r.title}</div>
                      {r.sub ? (
                        <div className="text-[11.5px] text-faint truncate">{r.sub}</div>
                      ) : null}
                    </button>
                  ))}
                </div>
              ))
          )}
        </div>
      </div>
    </div>
  )
}

function Shell() {
  const { t } = useTranslation()
  const auth = useAuth()
  const loc = useLocation()
  const navigate = useNavigate()
  const [menuOpen, setMenuOpen] = useState(false)
  const [quickAddOpen, setQuickAddOpen] = useState(false)
  const mainRef = useRef<HTMLElement>(null)

  useAutoBackup()
  useCloudAutoBackup()
  useAutoSnapshot()
  useCategorySync()

  /* بررسی روزی یک‌بار نسخهٔ جدید در گیت‌هاب (فقط اندروید، بی‌صدا اگر آفلاین) */
  useEffect(() => {
    void checkDailyUpdate((v) => toast(t('settings.updateToast', { v })))
  }, [t])

  /* نتیجهٔ لینک ایمیل فقط یک‌بار نمایش/اعمال می‌شود. */
  useEffect(() => {
    if (!auth.ready || !auth.redirectResult) return
    if (auth.redirectResult === 'recovery') {
      navigate('/settings/account?recovery=1', { replace: true })
    } else {
      toast(t(auth.redirectResult === 'confirmed' ? 'settings.cloudEmailConfirmed' : 'settings.cloudInvalidLink'))
      if (loc.pathname === '/settings/account' && new URLSearchParams(loc.search).get('recovery') === '1') {
        navigate('/settings/account', { replace: true })
      }
    }
    auth.clearRedirectResult()
  }, [auth.ready, auth.redirectResult, auth.clearRedirectResult, loc.pathname, loc.search, navigate, t])

  /* هر تعویض صفحه از بالای محتوا شروع شود (رفتار موبایل) */
  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0 })
  }, [loc.pathname])

  /* دکمه Back سخت‌افزاری اندروید — اول بالاترین برگهٔ باز بسته می‌شود */
  useEffect(() => {
    let cleanup: (() => void) | undefined
    ;(async () => {
      try {
        const [{ App }, { isNative }] = await Promise.all([
          import('@capacitor/app'),
          import('./lib/native'),
        ])
        if (!isNative()) return
        const sub = await App.addListener('backButton', ({ canGoBack }) => {
          if (closeTopSheet()) return
          if (loc.pathname !== '/') navigate(-1)
          else if (!canGoBack) void App.exitApp()
        })
        cleanup = () => void sub.remove()
      } catch {
        /* وب — نادیده */
      }
    })()
    return () => cleanup?.()
  }, [loc.pathname, navigate])

  const key = '/' + (loc.pathname.split('/')[1] ?? '')
  const titleKey = TITLES[key] ?? (key.startsWith('/projects') ? 'nav.projects' : 'nav.today')
  const title = t(titleKey)

  return (
    <div className="h-full flex bg-bg text-ink">
      {/* دسکتاپ */}
      <div className="hidden lg:block w-[236px] shrink-0 border-e border-line">
        <Sidebar />
      </div>

      <div className="flex-1 flex flex-col min-w-0">
        <Topbar title={title} onOpenMenu={() => setMenuOpen(true)} />
        <main
          ref={mainRef}
          className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 sm:px-6 pt-4 pb-[calc(96px+env(safe-area-inset-bottom))] lg:pb-6"
        >
          <Suspense fallback={<PageFallback />}>
            <Routes>
              <Route path="/" element={<TodayPage />} />
              <Route path="/inbox" element={<Navigate to="/" replace />} />
              <Route path="/projects" element={<ProjectsPage />} />
              <Route path="/projects/:id" element={<ProjectDetail />} />
              <Route path="/workers" element={<WorkersPage />} />
              <Route path="/finance" element={<FinancePage />} />
              <Route path="/profile" element={<ComingSoonPage kind="profile" />} />
              <Route path="/community" element={<ComingSoonPage kind="community" />} />
              <Route path="/groups" element={<ComingSoonPage kind="groups" />} />
              <Route path="/settings" element={<SettingsPage />} />
              <Route path="/settings/:section" element={<SettingsPage />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </main>
      </div>

      <BottomNav />
      <MainMenuDrawer
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        onNavigate={(path) => navigate(path)}
        onQuickAdd={() => setQuickAddOpen(true)}
      />
      <QuickAddSheet open={quickAddOpen} onClose={() => setQuickAddOpen(false)} />
      <GlobalSearch />
      <ToastHost />
    </div>
  )
}

export default function App() {
  return (
    <HashRouter>
      <BootErrorBoundary>
        <AuthProvider>
          <AuthGate>
            <Shell />
          </AuthGate>
        </AuthProvider>
      </BootErrorBoundary>
    </HashRouter>
  )
}

/** مرز خطای سراسری — به‌جای صفحه سفید، پیام و دکمه تلاش مجدد */
class BootErrorBoundary extends Component<{ children: ReactNode }, { error: unknown }> {
  state: { error: unknown } = { error: null }
  static getDerivedStateFromError(error: unknown) {
    return { error }
  }
  componentDidCatch(error: unknown) {
    console.error('SAZORA boot error:', error)
  }
  render() {
    if (this.state.error == null) return this.props.children
    return (
      <div dir="rtl" style={{ padding: 24, fontFamily: 'inherit', maxWidth: 560, margin: '40px auto', textAlign: 'center' }}>
        <div style={{ fontSize: 40, marginBottom: 12 }}>⚠️</div>
        <b>برنامه باز نشد</b>
        <p style={{ color: '#71717a', fontSize: 13, marginTop: 8, lineHeight: 2 }}>
          یک خطای غیرمنتظره رخ داد. معمولاً با رفرش سخت (Ctrl+Shift+R) یا پاک‌کردن کش مرورگر درست می‌شود.
          اگر درست نشد، این متن را بفرستید:
        </p>
        <pre dir="ltr" style={{ background: '#f4f4f5', border: '1px solid #e4e4e7', borderRadius: 8, padding: 10, fontSize: 11, overflowX: 'auto', textAlign: 'left' }}>
          {String((this.state.error as Error)?.message ?? this.state.error)}
        </pre>
        <button
          onClick={() => window.location.reload()}
          style={{ marginTop: 12, padding: '8px 20px', borderRadius: 8, border: 'none', background: '#0B2B5F', color: '#fff', cursor: 'pointer' }}
        >
          تلاش مجدد
        </button>
      </div>
    )
  }
}
