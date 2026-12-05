import Dexie, { type DBCore, type DBCoreMutateRequest, type EntityTable, type Table } from 'dexie'

/* ============================================================
   مدل داده نسخهٔ موبایل — SAZORA
   فقط جدول‌های بخش‌های باقی‌مانده در این نسخه وجود دارند.
   همه مبالغ به «تومان» (عدد صحیح) و تاریخ‌ها شمسی 'YYYY-MM-DD'.
   هر رکورد «uid» و «updatedAt» دارد تا فاز سرور/همگام‌سازی بعداً
   بدون مهاجرت سنگین ممکن شود.
   ============================================================ */

export interface SyncFields {
  /** شناسهٔ پایدار برای همگام‌سازی آینده */
  uid?: string
  updatedAt?: number
}

/** فضای کاری: بالاترین سطح سازمان‌دهی */
export interface Space extends SyncFields {
  id?: number
  name: string
  color: string
  order: number
}

export type ProjectStatus = 'active' | 'waiting' | 'paused' | 'done'

/** پروژه — شامل پروژه‌های ساختمانی با قرارداد و مالی */
export interface Project extends SyncFields {
  id?: number
  spaceId: number
  name: string
  client?: string
  address?: string
  status: ProjectStatus
  /** مبلغ کل قرارداد (تومان) */
  contractAmount: number
  /** دریافتی از کارفرما تاکنون (تومان) */
  received: number
  /** درصد پیشرفت فیزیکی ۰..۱۰۰ */
  progress: number
  startDate?: string // شمسی
  endDate?: string // شمسی
  createdAt: number
}

export type TaskStatus = 'todo' | 'doing' | 'waiting' | 'done'
export type Priority = 0 | 1 | 2 | 3 // P0..P3

/** تسک — درختی (parentId برای زیرتسک) */
export interface Task extends SyncFields {
  id?: number
  title: string
  notes?: string
  projectId?: number | null
  parentId?: number | null
  status: TaskStatus
  priority: Priority
  dueDate?: string | null // شمسی
  dueTime?: string | null // HH:mm
  tags: string[]
  order: number
  completedAt?: number | null
  createdAt: number
}

/** کارگر/نیروی پروژه */
export interface Worker extends SyncFields {
  id?: number
  name: string
  role: string
  /** حقوق روزانه (تومان) */
  dailyWage: number
  phone?: string
  projectId?: number | null
  active: boolean
  /** عکس پروفایل (dataURL فشرده) */
  photo?: string
  /** true یعنی این رکورد خودِ کاربره */
  isSelf?: boolean
  /** تعداد روزهای کارکرد قبلی (قبل از ثبت در برنامه) — برای نیروهای قدیمی */
  legacyDays?: number
  /** مجموع دریافتی قبلی (تومان) — برای نیروهای قدیمی */
  legacyPaid?: number
  createdAt: number
}

/** کارکرد روزانه یک نفر */
export interface Attendance extends SyncFields {
  id?: number
  workerId: number
  date: string // شمسی
  hours: number
  projectId?: number | null
  createdAt: number
}

/** پرداختی به کارگر */
export interface Payment extends SyncFields {
  id?: number
  workerId: number
  amount: number
  date: string // شمسی
  projectId?: number | null
  note?: string
  createdAt: number
}

/** رکورد مالی پروژه */
export interface FinanceEntry extends SyncFields {
  id?: number
  projectId: number
  type: 'income' | 'expense'
  category: string
  amount: number
  date: string // شمسی
  description?: string
  createdAt: number
}

/** مرحله اجرا در تایم‌لاین پروژه */
export interface Stage extends SyncFields {
  id?: number
  projectId: number
  title: string
  description?: string
  progress: number
  status: 'pending' | 'active' | 'done'
  startDate?: string
  endDate?: string
  estimatedCost?: number
  order: number
}

/** قلم نرخ‌نامه پروژه */
export type RateUnit = 'm2' | 'm' | 'item' | 'day' | 'hour' | 'kg' | 'lump'
export type Currency = 'toman' | 'dollar'

export interface RateItem extends SyncFields {
  id?: number
  projectId: number
  title: string
  unit: RateUnit
  price: number
  currency: Currency
  order: number
  createdAt: number
}

/** ثبت متراژ انجام‌شده برای یک قلم نرخ‌نامه */
export interface Measurement extends SyncFields {
  id?: number
  rateId: number
  projectId: number
  qty: number
  date: string // شمسی
  zone?: string
  note?: string
  createdAt: number
}

/** تراکنش شخصی — دریافتی/پرداختی/سرمایه‌گذاری/برداشت/انتقال بین صندوق‌ها */
export interface Transaction extends SyncFields {
  id?: number
  type: 'income' | 'expense' | 'invest' | 'withdraw' | 'transfer'
  category: string
  amount: number
  date: string // شمسی
  /** صندوقی که پول در/از آن حرکت کرده (برای انتقال: مبدأ) */
  fundId?: number
  /** صندوق مقصد — فقط برای انتقال */
  toFundId?: number
  note?: string
  /** منبع ثبت: دستی یا پیامک بانک */
  source?: 'manual' | 'sms'
  /** شناسهٔ پیامک مبدأ (برای جلوگیری از ثبت تکراری) */
  smsId?: string
  createdAt: number
}

/** صندوق/کیف پول — نقد، بانک، تنخواه، تنخواه پروژه… */
export interface Fund extends SyncFields {
  id?: number
  name: string
  kind: 'cash' | 'bank' | 'petty' | 'project' | 'other'
  /** موجودی اولیه (تومان) */
  openingBalance?: number
  createdAt: number
}

/** سقف بودجهٔ ماهانه هر دسته — دائمی است و هر ماه تکرار می‌شود تا تغییرش دهیم */
export interface Budget {
  category: string
  amount: number
  updatedAt: number
}

/** دارایی سرمایه‌گذاری */
export interface Asset extends SyncFields {
  id?: number
  kind: 'gold' | 'usd' | 'eur' | 'stock' | 'other'
  title: string
  qty: number
  buyPrice: number
  buyDate: string
  currentPrice?: number
  note?: string
  /** شناسه تراکنش سرمایه‌گذاری متناظر (برای حذف هم‌زمان) */
  txId?: number
  createdAt: number
}

/** کش قیمت روز بازار */
export interface PriceCache extends SyncFields {
  id?: string // نماد: USD, EUR, GOLD_G, BTC
  price: number
  changePct?: number
  updatedAt: number
  manual?: boolean
}

/** عکس‌های پروژه */
export interface ProjectPhoto extends SyncFields {
  id?: number
  projectId: number
  category: 'before' | 'during' | 'after' | 'contract'
  zone?: string
  area?: number
  dataUrl: string
  caption?: string
  date: string // شمسی
  createdAt: number
}

/** گزارش متنی کار یک روز */
export interface DayLog extends SyncFields {
  id?: number
  date: string // شمسی
  /** شناسه پروژه؛ 0 یعنی بدون پروژه */
  projectId: number
  stageId?: number
  text: string
  createdAt: number
}

export type SmsParseStatus = 'new' | 'parsed' | 'failed' | 'ignored'

/**
 * پیامک بانکی خوانده‌شده از دستگاه — فقط روی همان دستگاه می‌ماند،
 * وارد بکاپ نمی‌شود و هرگز به سرور فرستاده نمی‌شود.
 */
export interface SmsMessage extends SyncFields {
  id?: number
  /** شناسهٔ پیامک در دستگاه (برای حذف تکراری) */
  deviceId?: string
  sender: string
  body: string
  /** زمان دریافت پیامک (میلی‌ثانیه) */
  receivedAt: number
  /** هش فرستنده+متن — کلید تشخیص تکراری */
  hash: string
  status: SmsParseStatus
  /** نتیجهٔ تجزیه */
  direction?: 'debit' | 'credit'
  amount?: number
  /** تاریخ تراکنش به شمسی */
  date?: string
  bankName?: string
  /** تراکنشی که از این پیامک ساخته شد */
  transactionId?: number
  /** حذف متن خام پس از تجزیه (حریم خصوصی) */
  bodyPurged?: boolean
  createdAt: number
}

/** نسخهٔ پشتیبان خودکار داخل برنامه */
export interface AutoBackup {
  id?: number
  /** زمان ساخت (timestamp) */
  at: number
  /** محتوای کامل JSON خروجی */
  json: string
}

/** پایگاه داده محلی (IndexedDB) */
export class SazoraDB extends Dexie {
  spaces!: EntityTable<Space, 'id'>
  projects!: EntityTable<Project, 'id'>
  tasks!: EntityTable<Task, 'id'>
  workers!: EntityTable<Worker, 'id'>
  attendances!: EntityTable<Attendance, 'id'>
  payments!: EntityTable<Payment, 'id'>
  financeEntries!: EntityTable<FinanceEntry, 'id'>
  stages!: EntityTable<Stage, 'id'>
  projectPhotos!: EntityTable<ProjectPhoto, 'id'>
  dayLogs!: EntityTable<DayLog, 'id'>
  rateItems!: EntityTable<RateItem, 'id'>
  measurements!: EntityTable<Measurement, 'id'>
  transactions!: EntityTable<Transaction, 'id'>
  budgets!: EntityTable<Budget, 'category'>
  funds!: EntityTable<Fund, 'id'>
  assets!: EntityTable<Asset, 'id'>
  prices!: EntityTable<PriceCache, 'id'>
  smsMessages!: EntityTable<SmsMessage, 'id'>
  autoBackups!: EntityTable<AutoBackup, 'id'>

  constructor() {
    super('sazora-db')
    // نسخه ۱۵: اسکیمای موبایل — جدول‌های ماژول‌های حذف‌شده عمداً وجود ندارند
    // و Dexie هنگام ارتقا از نسخه‌های قبلی آن‌ها را حذف می‌کند.
    this.version(15).stores({
      spaces: '++id, name, order',
      projects: '++id, spaceId, status, createdAt',
      tasks: '++id, projectId, parentId, status, dueDate, order, createdAt',
      workers: '++id, name, projectId',
      attendances: '++id, workerId, date, [workerId+date], projectId',
      payments: '++id, workerId, date, projectId',
      financeEntries: '++id, projectId, type, date, category',
      stages: '++id, projectId, status, order',
      projectPhotos: '++id, projectId, category, date',
      dayLogs: '++id, [date+projectId]',
      rateItems: '++id, projectId, order',
      measurements: '++id, rateId, projectId, date',
      transactions: '++id, type, date, category, createdAt, smsId',
      assets: '++id, kind, buyDate, createdAt',
      prices: 'id',
      smsMessages: '++id, sender, receivedAt, status, hash, deviceId',
    })
    // نسخه ۱۶: پشتیبان خودکار داخل برنامه
    this.version(16).stores({
      autoBackups: '++id, at',
    })
    // نسخه ۱۷: بودجهٔ دائمی ماهانه (هم‌ساختار با نسخهٔ ویندوز) — مهاجرت یک‌باره از localStorage
    this.version(17)
      .stores({
        budgets: 'category',
      })
      .upgrade(async (tx) => {
        let raw: string | null = null
        try {
          raw = localStorage.getItem('sazora-budgets')
        } catch {
          return
        }
        if (!raw) return
        try {
          const parsed = JSON.parse(raw) as Record<string, unknown>
          const rows: Budget[] = []
          for (const [k, v] of Object.entries(parsed)) {
            const n = Number(v)
            if (k && Number.isFinite(n) && n > 0) {
              rows.push({ category: k, amount: Math.round(n), updatedAt: Date.now() })
            }
          }
          if (rows.length) await tx.table('budgets').bulkAdd(rows)
        } catch {
          /* ignore */
        }
      })
    // نسخه ۱۸: صندوق/کیف پول (نقد، بانک، تنخواه…) — تراکنش‌های قبلی به صندوق «نقد» منتقل می‌شوند
    this.version(18)
      .stores({
        funds: '++id, name, createdAt',
        transactions: '++id, type, date, category, createdAt, smsId, fundId, toFundId',
      })
      .upgrade(async (tx) => {
        const now = Date.now()
        const fundId = await tx.table('funds').add({
          name: 'نقد',
          kind: 'cash',
          openingBalance: 0,
          createdAt: now,
          updatedAt: now,
          uid: `fund-${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
        })
        await tx
          .table('transactions')
          .toCollection()
          .modify((t: { fundId?: number; updatedAt?: number }) => {
            if (t.fundId == null) {
              t.fundId = fundId as number
              t.updatedAt = now
            }
          })
      })
    this.addStampMiddleware()
  }

  /** درج uid و updatedAt برای همهٔ نوشتن‌ها — آماده‌سازی همگام‌سازی آینده */
  private addStampMiddleware() {
    this.use({
      stack: 'dbcore',
      name: 'sazora-stamp',
      create: (down: DBCore): DBCore => ({
        ...down,
        table: (name: string) => {
          const table = down.table(name)
          return {
            ...table,
            mutate: (req: DBCoreMutateRequest) => {
              if ((req.type === 'add' || req.type === 'put') && req.values) {
                const now = Date.now()
                req.values = (req.values as Record<string, unknown>[]).map((row) => ({
                  ...row,
                  uid: row.uid ?? newUid(),
                  updatedAt: now,
                }))
              }
              return table.mutate(req)
            },
          }
        },
      }),
    })
  }
}

function newUid(): string {
  try {
    return crypto.randomUUID()
  } catch {
    return Math.random().toString(36).slice(2) + Date.now().toString(36)
  }
}

export const db = new SazoraDB()

/** جدول‌های باقی‌مانده — مبناي بکاپ و پاک‌سازی */
const KEPT_TABLES = [
  db.spaces,
  db.projects,
  db.tasks,
  db.workers,
  db.attendances,
  db.payments,
  db.financeEntries,
  db.stages,
  db.projectPhotos,
  db.dayLogs,
  db.rateItems,
  db.measurements,
  db.transactions,
  db.budgets,
  db.funds,
  db.assets,
  db.prices,
]

/** جدول‌های حذف‌شده — اگر در بکاپ قدیمی باشند نادیده گرفته و گزارش می‌شوند */
const DROPPED_TABLE_NAMES = [
  'goals',
  'goalItems',
  'habits',
  'habitLogs',
  'workoutDays',
  'workoutPlans',
  'bodyMetrics',
  'progressPhotos',
  'books',
  'bookSessions',
]

/** پاک‌سازی کامل همه داده‌های محلی */
export async function wipeAll() {
  await db.transaction('rw', [...KEPT_TABLES, db.smsMessages, db.autoBackups], async () => {
    await Promise.all([...KEPT_TABLES.map((t) => t.clear()), db.smsMessages.clear(), db.autoBackups.clear()])
  })
  try {
    for (const k of ['sazora-tx-cats', 'sazora-budgets', 'sazora-settings', 'sazora-account']) {
      localStorage.removeItem(k)
    }
  } catch {
    /* ignore */
  }
}

/**
 * پاک‌کردن فقط داده‌های کاری (برای «جایگزینی کامل» هنگام بازیابی).
 * تنظیمات، حساب محلی، پیامک‌ها و نسخه‌های پشتیبان دست‌نخورده می‌مانند.
 */
export async function clearDataTables() {
  await db.transaction('rw', KEPT_TABLES, async () => {
    await Promise.all(KEPT_TABLES.map((t) => t.clear()))
  })
}

/** خروجی کامل داده‌ها برای بکاپ JSON — پیامک‌ها هرگز وارد بکاپ نمی‌شوند */
export async function exportAll() {
  const [spaces, projects, tasks, workers, attendances, payments, financeEntries, stages, projectPhotos, dayLogs, rateItems, measurements, transactions, budgets, funds, assets, prices] = await Promise.all(
    KEPT_TABLES.map((t) => t.toArray()),
  )
  // نسخهٔ ۱۴ و ساختار {profile, data} برای سازگاری بایت‌به‌بایت با فایل بکاپ ویندوز
  const { readBackupProfile } = await import('../lib/profile')
  return {
    app: 'sazora',
    version: 14,
    exportedAt: new Date().toISOString(),
    profile: readBackupProfile(),
    data: { spaces, projects, tasks, workers, attendances, payments, financeEntries, stages, projectPhotos, dayLogs, rateItems, measurements, transactions, budgets, funds, assets, prices },
  }
}

/**
 * صندوق پیش‌فرض برای تراکنش‌هایی که از صفحهٔ مالی ثبت نمی‌شوند
 * (پیامک بانکی، ثبت سریع، دفتر پروژه، دستمزد…)
 */
export async function defaultFundId(): Promise<number | undefined> {
  try {
    return (await db.funds.orderBy('createdAt').first())?.id
  } catch {
    return undefined
  }
}

export interface MergeStats {
  added: number
  updated: number
  tables: Record<string, { added: number; updated: number }>
  /** جدول‌های حذف‌شده در بکاپ قدیمی و تعداد رکورد نادیده‌گرفته‌شده */
  dropped: Record<string, number>
}

interface IdRow {
  id?: number
}

interface PreserveKeys {
  all: boolean
  keys: (number | string)[]
}

async function mergeTable(
  table: Table<IdRow, number>,
  rows: unknown[] | undefined,
  overwrite = true,
  preserve?: PreserveKeys,
): Promise<{ added: number; updated: number }> {
  if (!Array.isArray(rows) || rows.length === 0) return { added: 0, updated: 0 }
  const clean = rows.filter((r): r is IdRow => !!r && typeof r === 'object' && !Array.isArray(r))
  if (clean.length === 0) return { added: 0, updated: 0 }
  const existing = new Set<number | string>((await table.toCollection().primaryKeys()) as Array<number | string>)
  const pkPath = table.schema.primKey.keyPath
  const keyOf = (r: IdRow): number | string | undefined => {
    if (typeof pkPath !== 'string') return r.id
    const value = (r as Record<string, unknown>)[pkPath]
    return typeof value === 'number' || typeof value === 'string' ? value : undefined
  }
  const toWrite = clean.filter((r) => {
    const key = keyOf(r)
    if (preserve?.all || (key !== undefined && preserve?.keys.includes(key))) return false
    return overwrite || key === undefined || !existing.has(key)
  })
  let added = 0
  let updated = 0
  for (const r of toWrite) {
    const key = keyOf(r)
    if (key !== undefined && existing.has(key)) updated++
    else added++
  }
  if (toWrite.length) {
    if (overwrite) await table.bulkPut(toWrite)
    else await table.bulkAdd(toWrite)
  }
  return { added, updated }
}

/**
 * ادغام بکاپ با داده‌های فعلی بدون پاک‌کردن چیزی.
 * داده‌های ماژول‌های حذف‌شده در بکاپ قدیمی وارد نمی‌شوند و شمارش آن‌ها
 * در `dropped` برگردانده می‌شود تا به کاربر گزارش شود.
 */
export async function mergeAll(
  payload: unknown,
  opts: { overwrite?: boolean; preserveKeys?: Record<string, PreserveKeys> } = {},
): Promise<MergeStats> {
  const overwrite = opts.overwrite !== false
  const p = payload as { app?: string; data?: Record<string, unknown[]> }
  if (!p || p.app !== 'sazora' || !p.data) throw new Error('invalid-backup')
  const d = p.data
  const stats: MergeStats = { added: 0, updated: 0, tables: {}, dropped: {} }

  const pairs: Array<[string, Table<IdRow, number>, unknown[] | undefined]> = [
    ['spaces', db.spaces as unknown as Table<IdRow, number>, d.spaces],
    ['projects', db.projects as unknown as Table<IdRow, number>, d.projects],
    ['tasks', db.tasks as unknown as Table<IdRow, number>, d.tasks],
    ['workers', db.workers as unknown as Table<IdRow, number>, d.workers],
    ['attendances', db.attendances as unknown as Table<IdRow, number>, d.attendances],
    ['payments', db.payments as unknown as Table<IdRow, number>, d.payments],
    ['financeEntries', db.financeEntries as unknown as Table<IdRow, number>, d.financeEntries],
    ['stages', db.stages as unknown as Table<IdRow, number>, d.stages],
    ['projectPhotos', db.projectPhotos as unknown as Table<IdRow, number>, d.projectPhotos],
    ['dayLogs', db.dayLogs as unknown as Table<IdRow, number>, d.dayLogs],
    ['rateItems', db.rateItems as unknown as Table<IdRow, number>, d.rateItems],
    ['measurements', db.measurements as unknown as Table<IdRow, number>, d.measurements],
    ['transactions', db.transactions as unknown as Table<IdRow, number>, d.transactions],
    ['budgets', db.budgets as unknown as Table<IdRow, number>, d.budgets],
    ['funds', db.funds as unknown as Table<IdRow, number>, d.funds],
    ['assets', db.assets as unknown as Table<IdRow, number>, d.assets],
    ['prices', db.prices as unknown as Table<IdRow, number>, d.prices],
  ]

  await db.transaction('rw', KEPT_TABLES, async () => {
    for (const [name, table, rows] of pairs) {
      const preserve = opts.preserveKeys?.[name] ??
        (opts.preserveKeys?.['*']?.all ? { all: true, keys: [] } : undefined)
      const r = await mergeTable(table, rows, overwrite, preserve)
      stats.tables[name] = r
      stats.added += r.added
      stats.updated += r.updated
    }
  })

  for (const name of DROPPED_TABLE_NAMES) {
    const rows = d[name]
    if (Array.isArray(rows) && rows.length > 0) stats.dropped[name] = rows.length
  }
  return stats
}

export async function mergeMissingAll(payload: unknown): Promise<MergeStats> {
  return mergeAll(payload, { overwrite: false })
}

export async function importAll(payload: unknown): Promise<MergeStats> {
  return mergeAll(payload)
}

export interface ReplaceStats {
  tables: string[]
  rows: number
}

/**
 * جایگزینی فقط جدول‌هایی که در payload آمده‌اند (هم‌رفتار با بازیابی نسخهٔ ویندوز).
 * جدول‌های غایب در فایل — مثل بکاپ ناقص — دست‌نخورده می‌مانند.
 */
export async function replaceTablesFromPayload(payload: unknown): Promise<ReplaceStats> {
  const p = payload as { app?: string; data?: Record<string, unknown[]> }
  if (!p || p.app !== 'sazora' || !p.data) throw new Error('invalid-backup')

  const pairs: Array<[string, Table<IdRow, number>, unknown[] | undefined]> = [
    ['spaces', db.spaces as unknown as Table<IdRow, number>, p.data.spaces],
    ['projects', db.projects as unknown as Table<IdRow, number>, p.data.projects],
    ['tasks', db.tasks as unknown as Table<IdRow, number>, p.data.tasks],
    ['workers', db.workers as unknown as Table<IdRow, number>, p.data.workers],
    ['attendances', db.attendances as unknown as Table<IdRow, number>, p.data.attendances],
    ['payments', db.payments as unknown as Table<IdRow, number>, p.data.payments],
    ['financeEntries', db.financeEntries as unknown as Table<IdRow, number>, p.data.financeEntries],
    ['stages', db.stages as unknown as Table<IdRow, number>, p.data.stages],
    ['projectPhotos', db.projectPhotos as unknown as Table<IdRow, number>, p.data.projectPhotos],
    ['dayLogs', db.dayLogs as unknown as Table<IdRow, number>, p.data.dayLogs],
    ['rateItems', db.rateItems as unknown as Table<IdRow, number>, p.data.rateItems],
    ['measurements', db.measurements as unknown as Table<IdRow, number>, p.data.measurements],
    ['transactions', db.transactions as unknown as Table<IdRow, number>, p.data.transactions],
    ['budgets', db.budgets as unknown as Table<IdRow, number>, p.data.budgets],
    ['funds', db.funds as unknown as Table<IdRow, number>, p.data.funds],
    ['assets', db.assets as unknown as Table<IdRow, number>, p.data.assets],
    ['prices', db.prices as unknown as Table<IdRow, number>, p.data.prices],
  ]
  const present = pairs.filter(([, , rows]) => Array.isArray(rows))
  let total = 0

  await db.transaction('rw', KEPT_TABLES, async () => {
    for (const [, table, rows] of present) {
      await table.clear()
      const clean = (rows as unknown[]).filter(
        (r): r is IdRow => !!r && typeof r === 'object' && !Array.isArray(r),
      )
      if (clean.length) {
        await table.bulkPut(clean)
        total += clean.length
      }
    }
  })

  return { tables: present.map(([name]) => name), rows: total }
}
