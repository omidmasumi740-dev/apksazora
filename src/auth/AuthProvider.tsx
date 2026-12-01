import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useSettings } from '../store/settings'
import { PROFILE_EVENT } from '../lib/profile'
import {
  ApiError,
  loadSession,
  restoreSession,
  saveSession,
  supabase,
  type SupabaseSession,
} from '../lib/supabase'

/* ============================================================
   حساب کاربری — حساب محلی (آفلاین) + حساب ابری Supabase
   همان پروژهٔ Supabase نسخهٔ ویندوز تا هر دو اپ یک حساب داشته باشند.
   بدون ورود هم همه‌چیز آفلاین کار می‌کند.
   ============================================================ */

export interface LocalAccount {
  name: string
  email?: string
  createdAt: number
  updatedAt: number
}

export type AuthStatus = 'guest' | 'local' | 'cloud'

export interface CloudIdentity {
  userId: string
  email: string | null
}

export type AuthRedirectResult = 'recovery' | 'confirmed' | 'invalid'

interface AuthValue {
  status: AuthStatus
  account: LocalAccount | null
  cloud: CloudIdentity | null
  /** پردازش لینک تأیید/بازیابی پیش از نمایش مسیرهای عادی */
  ready: boolean
  redirectResult: AuthRedirectResult | null
  clearRedirectResult: () => void
  /** ساخت یا به‌روزرسانی حساب محلی */
  saveAccount: (name: string, email?: string) => void
  signOut: () => void
  signUpCloud: (email: string, password: string, name?: string) => Promise<'session' | 'confirm'>
  signInCloud: (email: string, password: string) => Promise<void>
  signOutCloud: () => Promise<void>
  sendReset: (email: string) => Promise<void>
  changePassword: (password: string) => Promise<void>
  /** توکن معتبر برای درخواست‌های ابری (در صورت لزوم تازه می‌شود) */
  getToken: () => Promise<string | null>
}

const ACCOUNT_KEY = 'sazora-account'
const REDIRECT_KEY = 'sazora-auth-redirect'
const AUTH_INDICATOR_KEYS = ['access_token', 'refresh_token', 'error', 'error_description', 'code', 'token', 'token_hash']
const AUTH_PARAM_KEYS = [...AUTH_INDICATOR_KEYS, 'expires_in', 'expires_at', 'error_code', 'type']

export const MIN_PASSWORD_LENGTH = 8

export function validatePassword(password: string): boolean {
  return password.length >= MIN_PASSWORD_LENGTH
}

export interface AuthRedirect {
  access_token: string
  refresh_token: string
  expires_in: number
  type: string
  error_description: string
}

let memoryRedirect: AuthRedirect | null = null

function authParams(value: string): URLSearchParams | null {
  const raw = value.replace(/^[?#]/, '')
  if (!raw || raw.startsWith('/')) return null
  const params = new URLSearchParams(raw)
  return AUTH_INDICATOR_KEYS.some((key) => params.has(key)) ? params : null
}

function hashAuthParams(hash: string): URLSearchParams | null {
  const raw = hash.replace(/^#/, '')
  if (!raw) return null
  if (!raw.startsWith('/')) return authParams(raw)
  const queryAt = raw.indexOf('?')
  return queryAt < 0 ? null : authParams(raw.slice(queryAt + 1))
}

function cleanAuthQuery(search: string): string {
  const params = new URLSearchParams(search)
  for (const key of AUTH_PARAM_KEYS) params.delete(key)
  const clean = params.toString()
  return clean ? `?${clean}` : ''
}

/** توکن‌های لینک Supabase را پیش از ساختهٔ HashRouter می‌خواند و از URL پاک می‌کند. */
export function captureAuthRedirect(): void {
  if (typeof window === 'undefined') return
  try {
    const fromHash = hashAuthParams(window.location.hash)
    const fromQuery = authParams(window.location.search)
    if (!fromHash && !fromQuery) return

    const params = new URLSearchParams()
    if (fromQuery) fromQuery.forEach((value, key) => params.set(key, value))
    if (fromHash) fromHash.forEach((value, key) => params.set(key, value))
    const expiresIn = Number(params.get('expires_in') || 0)
    const redirect: AuthRedirect = {
      access_token: params.get('access_token') || '',
      refresh_token: params.get('refresh_token') || '',
      expires_in: Number.isFinite(expiresIn) && expiresIn > 0 ? expiresIn : 3600,
      type: params.get('type') || '',
      error_description: params.get('error_description') || '',
    }
    // این کلاینت برای لینک‌های implicit ساخته شده؛ کد/توکن یک‌بارمصرف را بدون توکن نشست نمایش نده.
    if (params.has('code') || params.has('token') || params.has('token_hash')) {
      redirect.error_description = redirect.error_description || 'unsupported_link'
    }

    memoryRedirect = redirect
    try {
      window.sessionStorage.setItem(REDIRECT_KEY, JSON.stringify(redirect))
    } catch {
      /* حافظهٔ ماژول هم fallback است */
    }
    const target = redirect.type === 'recovery' ? '#/settings/account?recovery=1' : '#/'
    window.history.replaceState(null, '', window.location.pathname + cleanAuthQuery(window.location.search) + target)
  } catch {
    /* لینک عادی یا دسترسی محدود به history */
  }
}

export function takeAuthRedirect(): AuthRedirect | null {
  let redirect = memoryRedirect
  memoryRedirect = null
  try {
    const raw = window.sessionStorage.getItem(REDIRECT_KEY)
    if (raw) {
      window.sessionStorage.removeItem(REDIRECT_KEY)
      if (!redirect) redirect = JSON.parse(raw) as AuthRedirect
    }
  } catch {
    /* استفاده از مقدار ماژول */
  }
  return redirect
}

const AuthContext = createContext<AuthValue | null>(null)

function readAccount(): LocalAccount | null {
  try {
    const raw = localStorage.getItem(ACCOUNT_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<LocalAccount>
    if (!parsed || typeof parsed.name !== 'string' || !parsed.name.trim()) return null
    return {
      name: parsed.name.trim(),
      email: parsed.email?.trim() || undefined,
      createdAt: typeof parsed.createdAt === 'number' ? parsed.createdAt : Date.now(),
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
    }
  } catch {
    return null
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [account, setAccount] = useState<LocalAccount | null>(() => readAccount())
  const [session, setSession] = useState<SupabaseSession | null>(() => loadSession())
  const [ready, setReady] = useState(false)
  const [redirectResult, setRedirectResult] = useState<AuthRedirectResult | null>(null)
  const sessionRef = useRef<SupabaseSession | null>(session)
  const redirectTask = useRef<Promise<void> | null>(null)
  sessionRef.current = session

  useEffect(() => {
    try {
      if (account) localStorage.setItem(ACCOUNT_KEY, JSON.stringify(account))
      else localStorage.removeItem(ACCOUNT_KEY)
    } catch {
      /* حافظه پر یا غیرفعال */
    }
    useSettings.getState().setUserName(account?.name ?? '')
  }, [account])

  useEffect(() => {
    if (session) void saveSession(session)
  }, [session])

  const applySession = useCallback((s: SupabaseSession | null) => {
    sessionRef.current = s
    setSession(s)
    if (s) {
      const name = (s.user.name ?? '').trim() || (s.user.email ?? '').split('@')[0] || 'کاربر سازورا'
      const now = Date.now()
      setAccount((prev) => ({
        name,
        email: s.user.email ?? prev?.email,
        createdAt: prev?.createdAt ?? now,
        updatedAt: now,
      }))
    }
  }, [])

  const clearRedirectResult = useCallback(() => setRedirectResult(null), [])

  /* لینک ایمیل پیش از هر مسیر عادی اعمال می‌شود؛ promise مشترک از اجرای دوبارهٔ StrictMode جلوگیری می‌کند. */
  useEffect(() => {
    if (!redirectTask.current) {
      redirectTask.current = (async () => {
        if (!sessionRef.current) {
          const restored = await restoreSession()
          if (restored) applySession(restored)
        }
        const redirect = takeAuthRedirect()
        if (redirect) {
          if (redirect.error_description) {
            setRedirectResult('invalid')
          } else if (!redirect.access_token || !redirect.refresh_token) {
            setRedirectResult('invalid')
          } else {
            try {
              const user = await supabase.getUser(redirect.access_token)
              const rawName = user.metadata.full_name ?? user.metadata.name
              const nextSession: SupabaseSession = {
                access_token: redirect.access_token,
                refresh_token: redirect.refresh_token,
                expires_at: Math.floor(Date.now() / 1000) + (redirect.expires_in || 3600),
                user: {
                  id: user.id,
                  email: user.email,
                  name: typeof rawName === 'string' ? rawName.trim() || null : null,
                },
              }
              await saveSession(nextSession)
              applySession(nextSession)
              setRedirectResult(redirect.type === 'recovery' ? 'recovery' : 'confirmed')
            } catch {
              setRedirectResult('invalid')
            }
          }
        }
        setReady(true)
      })()
    }
    void redirectTask.current
  }, [applySession])

  const inflight = useRef<Promise<SupabaseSession | null> | null>(null)

  /** تمدید نشست؛ فقط خطای احراز هویت کاربر را خارج می‌کند (آفلاین نه) */
  const refreshSession = useCallback(async (): Promise<SupabaseSession | null> => {
    if (inflight.current) return inflight.current
    const s = sessionRef.current
    if (!s) return null
    const run = (async () => {
      try {
        const fresh = await supabase.refresh(s.refresh_token)
        await saveSession(fresh)
        applySession(fresh)
        return fresh
      } catch (e) {
        if (e instanceof ApiError) {
          if (e.code === 'offline' || e.code === 'timeout' || e.status === 0) return s
          if (e.code === 'rate_limit' || e.status >= 500) return null
          const expired =
            e.code === 'session_expired' ||
            e.code === 'unauthorized' ||
            e.status === 400 ||
            e.status === 401
          if (expired) {
            sessionRef.current = null
            setSession(null)
            await saveSession(null)
          }
        }
        return null
      } finally {
        inflight.current = null
      }
    })()
    inflight.current = run
    return run
  }, [applySession])

  /** تمدید نشست ابری در پس‌زمینه هنگام باز شدن اپ */
  useEffect(() => {
    if (!ready) return
    const s = sessionRef.current
    if (!s) return
    if (s.expires_at - 60 > Math.floor(Date.now() / 1000)) return
    void refreshSession()
  }, [ready, refreshSession])

  const getToken = useCallback(async (): Promise<string | null> => {
    const s = sessionRef.current
    if (!s) return null
    if (s.expires_at - 60 > Math.floor(Date.now() / 1000)) return s.access_token
    const fresh = await refreshSession()
    return fresh?.access_token ?? null
  }, [refreshSession])

  const value = useMemo<AuthValue>(
    () => ({
      status: session ? 'cloud' : account ? 'local' : 'guest',
      account,
      cloud: session ? { userId: session.user.id, email: session.user.email } : null,
      ready,
      redirectResult,
      clearRedirectResult,
      saveAccount: (name, email) => {
        const clean = name.trim()
        if (!clean) return
        const now = Date.now()
        setAccount((prev) => ({
          name: clean,
          email: email?.trim() || undefined,
          createdAt: prev?.createdAt ?? now,
          updatedAt: now,
        }))
        window.dispatchEvent(new CustomEvent(PROFILE_EVENT))
        if (sessionRef.current) {
          void (async () => {
            try {
              const token = await getToken()
              if (token) await supabase.updateProfileName(token, clean)
            } catch {
              /* آفلاین یا خطای شبکه — دفعهٔ بعد */
            }
          })()
        }
      },
      signOut: () => {
        applySession(null)
        setAccount(null)
        void saveSession(null)
      },
      signUpCloud: async (email, password, name) => {
        if (!validatePassword(password)) throw new ApiError(400, 'weak_password', 'weak_password')
        const res = await supabase.signUp(email.trim(), password, name?.trim() || undefined)
        if (res.session) {
          await saveSession(res.session)
          applySession(res.session)
          return 'session'
        }
        return 'confirm'
      },
      signInCloud: async (email, password) => {
        const s = await supabase.signIn(email.trim(), password)
        await saveSession(s)
        applySession(s)
      },
      signOutCloud: async () => {
        const s = sessionRef.current
        if (s) await supabase.logout(s.access_token)
        applySession(null)
        await saveSession(null)
      },
      sendReset: async (email) => {
        await supabase.recover(email.trim())
      },
      changePassword: async (password) => {
        if (!validatePassword(password)) throw new ApiError(400, 'weak_password', 'weak_password')
        const token = await getToken()
        if (!token) throw new ApiError(401, 'unauthorized', 'unauthorized')
        await supabase.updatePassword(token, password)
      },
      getToken,
    }),
    [session, account, ready, redirectResult, clearRedirectResult, applySession, getToken],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}
