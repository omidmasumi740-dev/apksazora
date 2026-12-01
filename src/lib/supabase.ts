import { APP_VERSION } from '../version'
import { loadSecret, removeSecret, saveSecret } from './secureStore'

/* ============================================================
   کلاینت سبک Supabase روی REST (همان پروژهٔ نسخهٔ ویندوز)
   - Auth: /auth/v1/*
   - Storage: /storage/v1/object/*
   - فقط کلید publishable؛ هرگز service_role
   ============================================================ */

const env = import.meta.env as Record<string, string | undefined>

export const SUPABASE_URL = (env.VITE_SUPABASE_URL || 'https://qzhnlfjrieznjhhtzmhh.supabase.co').replace(/\/+$/, '')
export const SUPABASE_ANON_KEY =
  env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_ytSHE2QPH9WGuMYNfuWqZg_rPGGeSel'

/** همان سطلی که نسخهٔ ویندوز برای پشتیبان استفاده می‌کند */
export const SHARED_BUCKET = 'backups'
const NET_TIMEOUT_MS = 15000

export class ApiError extends Error {
  status: number
  code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

export interface SupabaseSession {
  access_token: string
  refresh_token: string
  /** ثانیهٔ یونیکس */
  expires_at: number
  user: { id: string; email: string | null; name?: string | null }
}

export interface StorageObject {
  name: string
  path: string
  createdAt: string | null
  size: number
}

interface RawSession {
  access_token?: string
  refresh_token?: string
  expires_at?: number
  expires_in?: number
  user?: { id?: string; email?: string | null; user_metadata?: { name?: string; full_name?: string } }
  error_description?: string
  msg?: string
  message?: string
}

function toSession(raw: RawSession): SupabaseSession | null {
  if (!raw || !raw.access_token || !raw.refresh_token || !raw.user?.id) return null
  const expires = raw.expires_at
    ? Number(raw.expires_at)
    : Math.floor(Date.now() / 1000) + Number(raw.expires_in || 3600)
  return {
    access_token: raw.access_token,
    refresh_token: raw.refresh_token,
    expires_at: expires,
    user: {
      id: raw.user.id,
      email: raw.user.email ?? null,
      name:
        (typeof raw.user.user_metadata?.full_name === 'string' && raw.user.user_metadata.full_name.trim()) ||
        raw.user.user_metadata?.name ||
        null,
    },
  }
}

async function call(
  path: string,
  opts: { method?: string; token?: string; body?: unknown; rawBody?: BodyInit; headers?: Record<string, string> } = {},
): Promise<Response> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new ApiError(0, 'offline', 'offline')
  }
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), NET_TIMEOUT_MS)
  const headers: Record<string, string> = { apikey: SUPABASE_ANON_KEY, ...(opts.headers || {}) }
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json'
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`
  try {
    return await fetch(`${SUPABASE_URL}${path}`, {
      method: opts.method || (opts.body !== undefined ? 'POST' : 'GET'),
      headers,
      body: opts.rawBody ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined),
      signal: ctrl.signal,
    })
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') throw new ApiError(0, 'offline', 'timeout')
    throw new ApiError(0, 'offline', 'network')
  } finally {
    clearTimeout(timer)
  }
}

async function parseError(res: Response): Promise<ApiError> {
  let msg = ''
  let code = ''
  try {
    const j = (await res.json()) as Record<string, unknown>
    msg = String(j.msg ?? j.message ?? j.error_description ?? j.error ?? '')
    code = String(j.error_code ?? j.code ?? '')
  } catch {
    /* بدنهٔ غیر JSON */
  }
  const lower = (msg + ' ' + code).toLowerCase()
  if (
    lower.includes('invalid_grant') ||
    (lower.includes('refresh token') &&
      (lower.includes('not found') ||
        lower.includes('already used') ||
        lower.includes('invalid') ||
        lower.includes('revoked') ||
        lower.includes('expired')))
  ) {
    return new ApiError(400, 'session_expired', msg)
  }
  if (lower.includes('invalid login credentials')) return new ApiError(res.status, 'invalid_credentials', msg)
  if (lower.includes('email not confirmed')) return new ApiError(res.status, 'email_unconfirmed', msg)
  if (lower.includes('already registered') || lower.includes('already exists')) return new ApiError(res.status, 'email_exists', msg)
  if (lower.includes('weak password') || lower.includes('password should be')) return new ApiError(res.status, 'weak_password', msg)
  if (res.status === 429) return new ApiError(429, 'rate_limit', msg)
  if (res.status === 401) return new ApiError(401, 'unauthorized', msg)
  if (res.status === 413) return new ApiError(413, 'too_large', msg)
  return new ApiError(res.status, code || 'request_failed', msg)
}

export const supabase = {
  async signUp(email: string, password: string, name?: string): Promise<{ session: SupabaseSession | null; needsConfirm: boolean }> {
    const res = await call('/auth/v1/signup', {
      body: { email, password, data: name ? { full_name: name } : undefined },
    })
    if (!res.ok) throw await parseError(res)
    const session = toSession((await res.json()) as RawSession)
    return { session, needsConfirm: !session }
  },

  async signIn(email: string, password: string): Promise<SupabaseSession> {
    const res = await call('/auth/v1/token?grant_type=password', { body: { email, password } })
    if (!res.ok) throw await parseError(res)
    const session = toSession((await res.json()) as RawSession)
    if (!session) throw new ApiError(500, 'bad_response', 'bad_response')
    return session
  },

  async refresh(refreshToken: string): Promise<SupabaseSession> {
    const res = await call('/auth/v1/token?grant_type=refresh_token', { body: { refresh_token: refreshToken } })
    if (!res.ok) throw await parseError(res)
    const session = toSession((await res.json()) as RawSession)
    if (!session) throw new ApiError(401, 'session_expired', 'session_expired')
    return session
  },

  async logout(accessToken: string): Promise<void> {
    try {
      await call('/auth/v1/logout', { method: 'POST', token: accessToken })
    } catch {
      /* خروج محلی هم کافی است */
    }
  },

  async recover(email: string): Promise<void> {
    const res = await call('/auth/v1/recover', { body: { email } })
    if (!res.ok) throw await parseError(res)
  },

  async updatePassword(accessToken: string, password: string): Promise<void> {
    const res = await call('/auth/v1/user', { method: 'PUT', token: accessToken, body: { password } })
    if (!res.ok) throw await parseError(res)
  },

  /** پروفایل و متادیتای حساب؛ برای همگام‌سازی کلید بکاپ بین دستگاه‌ها */
  async getUser(token: string): Promise<{ id: string; email: string | null; metadata: Record<string, unknown> }> {
    const res = await call('/auth/v1/user', { token })
    if (!res.ok) throw await parseError(res)
    const j = (await res.json()) as { id?: string; email?: string | null; user_metadata?: Record<string, unknown> }
    if (!j.id) throw new ApiError(500, 'bad_response', 'bad_response')
    return { id: j.id, email: j.email ?? null, metadata: j.user_metadata ?? {} }
  },

  /** ادغام کلیدها در user_metadata (بقیهٔ فیلدها حفظ می‌شوند) */
  async updateUserData(token: string, data: Record<string, unknown>): Promise<void> {
    const res = await call('/auth/v1/user', { method: 'PUT', token, body: { data } })
    if (!res.ok) throw await parseError(res)
  },

  /** نام نمایشی روی حساب (user_metadata.full_name) — برای دیدن روی دستگاه‌های دیگر */
  async updateProfileName(token: string, fullName: string): Promise<void> {
    const res = await call('/auth/v1/user', { method: 'PUT', token, body: { data: { full_name: fullName.trim() } } })
    if (!res.ok) throw await parseError(res)
  },

  async uploadJson(path: string, json: string, token: string): Promise<void> {
    const res = await call(`/storage/v1/object/${SHARED_BUCKET}/${encodeURI(path)}`, {
      method: 'POST',
      token,
      rawBody: json,
      headers: { 'Content-Type': 'application/json', 'x-upsert': 'true' },
    })
    if (!res.ok) throw await parseError(res)
  },

  async uploadBytes(path: string, bytes: Uint8Array, token: string, contentType = 'application/octet-stream'): Promise<void> {
    const res = await call(`/storage/v1/object/${SHARED_BUCKET}/${encodeURI(path)}`, {
      method: 'POST',
      token,
      rawBody: bytes as unknown as BodyInit,
      headers: { 'Content-Type': contentType, 'x-upsert': 'true' },
    })
    if (!res.ok) throw await parseError(res)
  },

  async downloadBytes(path: string, token: string): Promise<Uint8Array> {
    const res = await call(`/storage/v1/object/${SHARED_BUCKET}/${encodeURI(path)}`, { token })
    if (!res.ok) throw await parseError(res)
    return new Uint8Array(await res.arrayBuffer())
  },

  async list(prefix: string, token: string): Promise<StorageObject[]> {
    const res = await call(`/storage/v1/object/list/${SHARED_BUCKET}`, {
      method: 'POST',
      token,
      body: { prefix, limit: 100, offset: 0, sortBy: { column: 'name', order: 'desc' } },
    })
    if (!res.ok) throw await parseError(res)
    const rows = (await res.json()) as Array<Record<string, unknown>>
    return rows
      .filter((r) => typeof r.name === 'string')
      .map((r) => {
        const meta = (r.metadata || {}) as Record<string, unknown>
        return {
          name: String(r.name),
          path: `${prefix}${String(r.name)}`,
          createdAt: r.created_at ? String(r.created_at) : null,
          size: Number(meta.size ?? 0),
        }
      })
  },

  async downloadText(path: string, token: string): Promise<string> {
    const res = await call(`/storage/v1/object/${SHARED_BUCKET}/${encodeURI(path)}`, { token })
    if (!res.ok) throw await parseError(res)
    return await res.text()
  },

  async remove(paths: string[], token: string): Promise<void> {
    const res = await call(`/storage/v1/object/${SHARED_BUCKET}`, { method: 'DELETE', token, body: { prefixes: paths } })
    if (!res.ok) throw await parseError(res)
  },
}

/* ---------------- نشست ذخیره‌شده روی دستگاه ---------------- */

const SESSION_KEY = 'sazora-cloud-session'
const SESSION_SECRET = 'supabase-session'

function parseSession(raw: string | null): SupabaseSession | null {
  if (!raw) return null
  try {
    const s = JSON.parse(raw) as SupabaseSession
    if (!s?.access_token || !s?.refresh_token || !s?.user?.id) return null
    return s
  } catch {
    return null
  }
}

/** خواندن سریع همگام برای اولین رندر (نسخهٔ امن در ادامه ادغام می‌شود) */
export function loadSession(): SupabaseSession | null {
  try {
    return parseSession(localStorage.getItem(SESSION_KEY))
  } catch {
    return null
  }
}

/** بازیابی از localStorage و در صورت نبود/خرابی، از SecureStore اندروید */
export async function restoreSession(): Promise<SupabaseSession | null> {
  const local = loadSession()
  if (local) {
    void saveSecret(SESSION_SECRET, JSON.stringify(local)).catch(() => undefined)
    return local
  }
  try {
    const restored = parseSession(await loadSecret(SESSION_SECRET))
    if (!restored) return null
    try {
      localStorage.setItem(SESSION_KEY, JSON.stringify(restored))
    } catch {
      /* حافظه پر — SecureStore کافی است */
    }
    return restored
  } catch {
    return null
  }
}

/** نوشتن هم‌زمان در localStorage و ذخیرهٔ رمزشدهٔ Keystore */
export async function saveSession(session: SupabaseSession | null): Promise<void> {
  try {
    if (session) localStorage.setItem(SESSION_KEY, JSON.stringify(session))
    else localStorage.removeItem(SESSION_KEY)
  } catch {
    /* حافظه پر */
  }
  try {
    if (session) await saveSecret(SESSION_SECRET, JSON.stringify(session))
    else await removeSecret(SESSION_SECRET)
  } catch {
    /* SecureStore در دسترس نیست — localStorage باقی می‌ماند */
  }
}

export const CLOUD_APP_TAG = `sazora-mobile-${APP_VERSION}`
