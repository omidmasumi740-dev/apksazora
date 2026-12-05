import { Fragment, useEffect, useMemo, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, type Transaction, type Asset, type Fund } from '../db/schema'
import {
  todayJalali,
  startOfMonth,
  endOfMonth,
  addMonths,
  FA_MONTHS,
  formatJalali,
  weekdayOf,
  isValidJalali,
} from '../lib/jalali'
import { faDigits, groupDigits, groupDecimal, roi } from '../lib/format'
import { FUND_KINDS, fundKindMeta, fundStats } from '../lib/funds'
import {
  SYMBOLS,
  PRICE_REFRESH_MS,
  getPriceApiKey,
  refreshPrices,
  setManualPrice,
  setPriceApiKey,
  type PriceSymbol,
} from '../lib/prices'
import { exportExcel, exportJSON } from '../lib/export'
import {
  Chip,
  EmptyState,
  Field,
  TextInput,
  Bar,
  NumberInput,
} from '../ui/components'
import { CategoryPicker } from '../ui/categoryPicker'
import { DatePicker } from '../ui/datepicker'
import { BottomSheet } from '../ui/sheet'
import { toast } from '../ui/toast'
import { groupOfType, useTxCats } from '../lib/categories'

type TxType = Transaction['type']
/** انواعی که از فرم «تراکنش جدید» قابل ثبت‌اند — انتقال فرم جدا دارد */
const ADD_TX_TYPES: TxType[] = ['income', 'expense', 'invest', 'withdraw']

/** بودجه‌ها در دیتابیس ذخیره می‌شوند: دائمی‌اند، هر ماه تکرار می‌شوند و با بکاپ/سینک جابه‌جا می‌شوند */
function useBudgets() {
  const [budgets, setBudgets] = useState<Record<string, number>>({})

  useEffect(() => {
    let alive = true
    void (async () => {
      let map: Record<string, number> = {}
      try {
        const rows = await db.budgets.toArray()
        for (const r of rows) if (r.category && r.amount > 0) map[r.category] = r.amount
      } catch {
        /* ignore */
      }
      if (Object.keys(map).length === 0) {
        // انتقال یک‌بارهٔ بودجه‌های قدیمی localStorage در صورت خالی بودن دیتابیس
        try {
          const raw = localStorage.getItem('sazora-budgets')
          if (raw) {
            const p = JSON.parse(raw) as Record<string, unknown>
            const rows: Array<{ category: string; amount: number; updatedAt: number }> = []
            for (const [k, v] of Object.entries(p)) {
              const n = Number(v)
              if (k && Number.isFinite(n) && n > 0) rows.push({ category: k, amount: Math.round(n), updatedAt: Date.now() })
            }
            if (rows.length) {
              await db.budgets.bulkPut(rows)
              map = Object.fromEntries(rows.map((r) => [r.category, r.amount]))
            }
          }
          localStorage.removeItem('sazora-budgets')
        } catch {
          /* ignore */
        }
      }
      if (alive) setBudgets(map)
    })()
    return () => {
      alive = false
    }
  }, [])

  function persist(cat: string, amount: number) {
    void (async () => {
      try {
        if (amount > 0) await db.budgets.put({ category: cat, amount: Math.round(amount), updatedAt: Date.now() })
        else await db.budgets.delete(cat)
      } catch {
        /* ignore */
      }
    })()
  }

  function setBudget(cat: string, amount: number) {
    if (!cat) return
    persist(cat, amount)
    setBudgets((prev) => {
      if (!amount || amount <= 0) {
        const next = { ...prev }
        delete next[cat]
        return next
      }
      return { ...prev, [cat]: Math.round(amount) }
    })
  }

  function removeBudget(cat: string) {
    void db.budgets.delete(cat).catch(() => undefined)
    setBudgets((prev) => {
      const next = { ...prev }
      delete next[cat]
      return next
    })
  }

  function renameBudget(oldName: string, newName: string) {
    const n = newName.trim()
    if (!n || n === oldName) return
    setBudgets((prev) => {
      if (!(oldName in prev)) return prev
      if (n in prev) return prev
      const amount = prev[oldName]
      void (async () => {
        try {
          await db.budgets.delete(oldName)
          await db.budgets.put({ category: n, amount, updatedAt: Date.now() })
        } catch {
          /* ignore */
        }
      })()
      const next: Record<string, number> = {}
      for (const [k, v] of Object.entries(prev)) {
        next[k === oldName ? n : k] = v
      }
      return next
    })
  }

  return { budgets, setBudget, removeBudget, renameBudget }
}

export default function FinancePage() {
  const { t } = useTranslation()
  const txCats = useTxCats()
  const budgets = useBudgets()

  // بک‌فیل یک‌باره: آینه تراکنش‌های پروژه برای ورودی‌های قدیمی دفتر پروژه
  useEffect(() => {
    async function backfill() {
      try {
        if (localStorage.getItem('sazora-mirror-v1')) return
        const entries = await db.financeEntries.toArray()
        const txs = await db.transactions.toArray()
        const fundId = (await db.funds.orderBy('createdAt').first())?.id
        for (const e of entries) {
          if (e.id == null) continue
          const tag = `[projEntry:${e.id}]`
          const exists = txs.some((x) => (x.note ?? '').includes(tag))
          if (exists) continue
          await db.transactions.add({
            type: e.type === 'income' ? 'income' : 'expense',
            category: e.category,
            amount: e.amount,
            date: e.date,
            fundId,
            note: `${e.description || e.category} (پروژه) [projEntry:${e.id}]`,
            createdAt: Date.now(),
          })
        }
      } catch {
        /* ignore */
      }
      try {
        localStorage.setItem('sazora-mirror-v1', '1')
      } catch {
        /* ignore */
      }
    }
    void backfill()
  }, [])

  return (
    <div className="b-view max-w-6xl mx-auto space-y-3">
      <div>
        <h1 className="text-[19px] font-bold tracking-tight">{t('finance.title')}</h1>
        <p className="text-[12px] text-muted mt-0.5">{t('finance.subtitle')}</p>
      </div>

      <Tickers />
      <Ledger />
      <Portfolio />
      <BudgetBox
        expenseCats={txCats.cats.expense}
        budgets={budgets.budgets}
        onSet={budgets.setBudget}
        onRemove={budgets.removeBudget}
        onRename={budgets.renameBudget}
      />
      <SpendingCharts />
    </div>
  )
}

/* ============================================================
   بودجه‌بندی ماهانه دسته‌های هزینه
   ============================================================ */
function BudgetBox({
  expenseCats,
  budgets,
  onSet,
  onRemove,
  onRename,
}: {
  expenseCats: string[]
  budgets: Record<string, number>
  onSet: (cat: string, amount: number) => void
  onRemove: (cat: string) => void
  onRename: (oldName: string, newName: string) => void
}) {
  const today = todayJalali()
  const mStart = startOfMonth(today)
  const mEnd = endOfMonth(today)
  const [newName, setNewName] = useState('')
  const [newCap, setNewCap] = useState('')
  const [open, setOpen] = useState(false)
  const [editingName, setEditingName] = useState<string | null>(null)
  const [editNameValue, setEditNameValue] = useState('')
  const monthTx = useLiveQuery(
    () => db.transactions.where('date').between(mStart, mEnd, true, true).toArray(),
    [mStart, mEnd],
    [] as Transaction[],
  )

  const spent = useMemo(() => {
    const m = new Map<string, number>()
    monthTx
      .filter((x) => x.type === 'expense')
      .forEach((x) => m.set(x.category, (m.get(x.category) ?? 0) + x.amount))
    return m
  }, [monthTx])

  const allCats = useMemo(() => {
    const s = new Set<string>([...expenseCats, ...Object.keys(budgets)])
    return [...s]
  }, [expenseCats, budgets])

  function submitNew(e: FormEvent) {
    e.preventDefault()
    const n = newName.trim()
    const cap = Number(newCap)
    if (!n || !cap || cap <= 0) return
    onSet(n, Math.round(cap))
    setNewName('')
    setNewCap('')
  }

  function rename(cat: string) {
    setEditingName(cat)
    setEditNameValue(cat)
  }

  function confirmRename(cat: string) {
    const n = editNameValue.trim()
    if (n && n !== cat) {
      onRename(cat, n)
      // دسته تراکنش‌های همان اسم هم به‌روز شود تا آمار درست بماند
      void (async () => {
        try {
          const txs = await db.transactions.where('category').equals(cat).toArray()
          await Promise.all(txs.map((x) => x.id && db.transactions.update(x.id, { category: n })))
        } catch {
          /* ignore */
        }
      })()
    }
    setEditingName(null)
    setEditNameValue('')
  }

  const totalCap = Object.values(budgets).reduce((s, v) => s + v, 0)
  const totalSpent = Object.keys(budgets).reduce((s, c) => s + (spent.get(c) ?? 0), 0)
  const overallPct = totalCap > 0 ? Math.min(100, (totalSpent / totalCap) * 100) : 0

  return (
    <>
      {/* خلاصهٔ مینیمال — همیشه در صفحه */}
      <div className="card p-3.5">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <b className="text-[13.5px]">💰 بودجه ماه</b>
            <div className="text-[11.5px] text-faint mt-0.5">
              {totalCap > 0 ? (
                <>
                  <span className="tabular-nums" dir="ltr">{groupDigits(totalSpent)}</span> از{' '}
                  <span className="tabular-nums" dir="ltr">{groupDigits(totalCap)}</span> تومان
                </>
              ) : (
                'برای دسته‌ها سقف ماهانه تعیین کنید.'
              )}
            </div>
          </div>
          <button className="btn !py-1.5 !px-3 text-[12px] whitespace-nowrap" onClick={() => setOpen(true)}>
            مدیریت بودجه
          </button>
        </div>
        {totalCap > 0 && (
          <div className="mt-2.5">
            <Bar value={overallPct} />
            <div className="flex justify-between text-[11px] text-faint mt-1">
              <span>{faDigits(Math.round(overallPct))}٪ مصرف</span>
              <span className={totalSpent > totalCap ? 'text-[color:var(--b-red)] font-semibold' : ''}>
                {totalSpent > totalCap ? '⚠️ از سقف رد شد' : 'در محدودهٔ بودجه'}
              </span>
            </div>
          </div>
        )}
      </div>

      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={() => setOpen(false)} />
          <div className="sheet-mobile relative bg-surface border border-line rounded-2xl shadow-float w-full max-w-2xl max-h-[85vh] overflow-auto m-4 p-4 sm:p-5">
            <div className="flex items-center justify-between mb-3">
              <b className="text-[15px]">💰 بودجه‌بندی ماه</b>
              <button className="text-faint hover:text-[color:var(--b-red)] text-[15px]" onClick={() => setOpen(false)}>✕</button>
            </div>
            <div className="text-[11.5px] text-faint mb-3">
              سقف ماهانه هر دسته هزینه را وارد کنید تا مصرف واقعی را ببینید. این سقف‌ها دائمی‌اند و هر ماه
              خودکار تکرار می‌شوند؛ فقط وقتی لازم شد تغییرشان دهید.
            </div>
            <form onSubmit={submitNew} className="flex flex-col sm:flex-row gap-2 mb-3">
              <div className="flex-1">
                <TextInput value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="نام دسته جدید…" />
              </div>
              <div className="sm:w-44">
                <NumberInput value={newCap} onChange={(n) => setNewCap(n === 0 ? '' : String(n))} placeholder="سقف (تومان)" />
              </div>
              <button type="submit" className="btn btn-primary">+ افزودن</button>
            </form>
            {allCats.length === 0 && <div className="text-[12px] text-faint">هنوز بودجه‌ای ثبت نشده.</div>}
            <div className="grid sm:grid-cols-2 gap-3">
              {allCats.map((c) => {
                const use = spent.get(c) ?? 0
                const cap = budgets[c] ?? 0
                const pct = cap > 0 ? Math.min(100, (use / cap) * 100) : 0
                const over = cap > 0 && use > cap
                return (
                  <div key={c} className="rounded-lg border border-line p-3">
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      {editingName === c ? (
                        <input
                          className="field !py-1 !text-[12px] flex-1"
                          value={editNameValue}
                          onChange={(e) => setEditNameValue(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') confirmRename(c)
                            if (e.key === 'Escape') setEditingName(null)
                          }}
                          onBlur={() => confirmRename(c)}
                          autoFocus
                        />
                      ) : (
                        <span className="text-[12.5px] font-semibold">{c}</span>
                      )}
                      <div className="flex items-center gap-1.5">
                        {over && <Chip tone="danger">⚠️ رد شد</Chip>}
                        {editingName !== c && (
                          <button
                            type="button"
                            className="text-faint hover:text-accent text-[12px]"
                            title="تغییر نام دسته"
                            onClick={() => rename(c)}
                          >
                            ✏️
                          </button>
                        )}
                        {cap > 0 && (
                          <button
                            type="button"
                            className="text-faint hover:text-[color:var(--b-red)] text-[13px]"
                            title="حذف بودجه"
                            onClick={() => onRemove(c)}
                          >
                            ×
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 mb-1.5">
                      <span className="text-[11px] text-muted whitespace-nowrap">سقف:</span>
                      <NumberInput
                        className="!py-1 !text-[12px]"
                        placeholder="مثلاً ۵٬۰۰۰٬۰۰۰"
                        value={cap > 0 ? cap : ''}
                        onChange={(n) => onSet(c, n)}
                      />
                    </div>
                    <div className="flex justify-between text-[11.5px] mb-1">
                      <span className="text-muted">مصرف این ماه</span>
                      <span className="tabular-nums" dir="ltr">{groupDigits(use)}</span>
                    </div>
                    {cap > 0 && <Bar value={pct} />}
                    {cap > 0 && (
                      <div className="text-[11px] text-faint mt-1 tabular-nums" dir="ltr">
                        {faDigits(Math.round(pct))}٪
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      )}
    </>
  )
}

/* ============================================================
   آمار و نمودار هزینه‌ها — ۶ ماه اخیر + تفکیک سال و ماه جاری
   ============================================================ */
function SpendingCharts() {
  const { t, i18n } = useTranslation()
  const lang = (i18n.language === 'en' ? 'en' : 'fa') as 'fa' | 'en'
  const today = todayJalali()
  /** پاپ‌آپ ریزتراکنش‌های یک دسته یا یک ماه */
  const [drill, setDrill] = useState<{
    title: string
    category?: string
    from: string
    to: string
  } | null>(null)

  /** ۱۲ ماه اخیر — برای انتخاب ماه در ریزمصرف */
  const months = useMemo(() => {
    const arr: { start: string; end: string; label: string }[] = []
    for (let i = 11; i >= 0; i--) {
      const ref = addMonths(today, -i)
      const s = startOfMonth(ref)
      const e = endOfMonth(ref)
      const mNum = Number(s.slice(5, 7))
      arr.push({ start: s, end: e, label: FA_MONTHS[mNum - 1] ?? s })
    }
    return arr
  }, [today])
  /** نمودار میله‌ای فقط ۶ ماه آخر را نشان می‌دهد تا خوانا بماند */
  const chartMonths = useMemo(() => months.slice(-6), [months])

  const year = today.slice(0, 4)
  const yStart = `${year}-01-01`
  const yEnd = `${year}-12-31`
  const rangeFrom = months[0].start < yStart ? months[0].start : yStart
  const rangeTo = months[months.length - 1].end > yEnd ? months[months.length - 1].end : yEnd

  // فقط بازهٔ لازم (۱۲ ماه اخیر + سال جاری) خوانده می‌شود، نه کل تاریخچه
  const allTx = useLiveQuery(
    () => db.transactions.where('date').between(rangeFrom, rangeTo, true, true).toArray(),
    [rangeFrom, rangeTo],
    [] as Transaction[],
  )

  const monthTotals = useMemo(
    () =>
      chartMonths.map((m) => {
        const inRange = (x: Transaction) => x.date >= m.start && x.date <= m.end
        const sumOf = (type: Transaction['type']) =>
          allTx.filter((x) => x.type === type && inRange(x)).reduce((s, x) => s + x.amount, 0)
        return {
          ...m,
          expense: sumOf('expense'),
          income: sumOf('income'),
          invest: sumOf('invest'),
        }
      }),
    [allTx, chartMonths],
  )
  const maxM = Math.max(
    1,
    ...monthTotals.flatMap((m) => [m.expense, m.income, m.invest]),
  )

  const series = [
    { key: 'expense' as const, label: t('finance.seriesExpense'), color: 'var(--b-red)' },
    { key: 'income' as const, label: t('finance.seriesIncome'), color: 'var(--b-green)' },
    { key: 'invest' as const, label: t('finance.seriesInvest'), color: 'var(--b-accent)' },
  ]

  const isOut = (t: Transaction['type']) => t === 'expense' || t === 'invest'

  const yearRows = useMemo(() => {
    const m = new Map<string, number>()
    allTx
      .filter((x) => isOut(x.type) && x.date >= yStart && x.date <= yEnd)
      .forEach((x) => m.set(x.category, (m.get(x.category) ?? 0) + x.amount))
    return [...m.entries()].sort((a, b) => b[1] - a[1])
  }, [allTx, yStart, yEnd])
  const yearTotal = yearRows.reduce((s, [, v]) => s + v, 0)

  /** ماه انتخاب‌شده برای ریزمصرف — پیش‌فرض ماه جاری، قابل تغییر به ۱۱ ماه قبل */
  const [selStart, setSelStart] = useState(() => startOfMonth(today))
  const selMonth = months.find((m) => m.start === selStart) ?? months[months.length - 1]
  const selRows = useMemo(() => {
    const m = new Map<string, number>()
    allTx
      .filter((x) => isOut(x.type) && x.date >= selMonth.start && x.date <= selMonth.end)
      .forEach((x) => m.set(x.category, (m.get(x.category) ?? 0) + x.amount))
    return [...m.entries()].sort((a, b) => b[1] - a[1])
  }, [allTx, selMonth.start, selMonth.end])
  const selTotal = selRows.reduce((s, [, v]) => s + v, 0)

  const renderRows = (rows: [string, number][], total: number, from: string, to: string) => {
    if (rows.length === 0) return <div className="text-[12px] text-faint">—</div>
    return rows.map(([c, v]) => {
      const pct = total > 0 ? (v / total) * 100 : 0
      return (
        <div
          key={c}
          className="mb-2.5 cursor-pointer rounded-lg px-2 py-1.5 -mx-2 hover:bg-surface-2 transition-colors"
          title={t('finance.showTxList')}
          onClick={() => setDrill({ title: c, category: c, from, to })}
        >
          <div className="flex justify-between text-[12px] mb-1 gap-2">
            <span className="truncate">{c}</span>
            <span className="tabular-nums text-muted whitespace-nowrap" dir="ltr">
              {groupDigits(v)} · {faDigits(Math.round(pct))}٪
            </span>
          </div>
          <Bar value={pct} />
        </div>
      )
    })
  }

  return (
    <details className="card overflow-hidden">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 [&::-webkit-details-marker]:hidden">
        <b className="text-[13px]">📊 {t('finance.chartsTitle')}</b>
        <span className="text-[11px] text-faint">{t('finance.last6')}</span>
      </summary>

      <div className="border-t border-line px-4 py-3">
      <div className="text-[11.5px] text-faint mb-3">{t('finance.chartsHint')}</div>

      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <b className="text-[12.5px]">{t('finance.last6')}</b>
        <div className="flex flex-wrap items-center gap-3 text-[11px]">
          {series.map((s) => (
            <span key={s.key} className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm" style={{ background: s.color }} />
              {s.label}
            </span>
          ))}
        </div>
      </div>

      <div className="flex items-end gap-2.5 h-44 mb-4" dir="ltr">
        {monthTotals.map((m) => (
          <div
            key={m.start}
            className="flex-1 flex flex-col items-center justify-end gap-1 h-full min-w-0 cursor-pointer rounded-lg hover:bg-surface-2 transition-colors"
            title={`${m.label} · ${t('finance.showTxList')}`}
            onClick={() => setDrill({ title: m.label, from: m.start, to: m.end })}
          >
            <div className="flex items-end justify-center gap-1 flex-1 w-full">
              {series.map((s) => {
                const v = m[s.key]
                const h = v > 0 ? Math.max(5, (v / maxM) * 100) : 2
                return (
                  <div
                    key={s.key}
                    className="w-2.5 sm:w-3 rounded-t border border-b-0 border-line"
                    style={{
                      height: `${h}%`,
                      background: s.color,
                      opacity: v > 0 ? 0.88 : 0.14,
                    }}
                    title={`${m.label} · ${s.label}: ${groupDigits(v)}`}
                  />
                )
              })}
            </div>
            <span className="text-[10px] text-muted leading-tight" dir={lang === 'fa' ? 'rtl' : 'ltr'}>{m.label}</span>
          </div>
        ))}
      </div>

      <div className="grid sm:grid-cols-2 gap-4">
        <div>
          <b className="text-[12.5px] block mb-2">
            {t('finance.breakdownYear', { year: faDigits(year) })}{' '}
            <span className="text-faint font-normal">· {t('common.total')} {groupDigits(yearTotal)}</span>
          </b>
          {renderRows(yearRows, yearTotal, yStart, yEnd)}
        </div>
        <div>
          <div className="flex items-center justify-between gap-2 mb-2">
            <b className="text-[12.5px]">ریزمصرف ماه</b>
            <select
              className="field !py-1 !text-[11.5px] !w-auto"
              value={selMonth.start}
              onChange={(e) => setSelStart(e.target.value)}
            >
              {months.map((m) => (
                <option key={m.start} value={m.start}>
                  {m.label} {faDigits(m.start.slice(0, 4))}
                </option>
              ))}
            </select>
          </div>
          <div className="text-[11px] text-faint mb-2">
            جمع: <b className="tabular-nums" dir="ltr">{groupDigits(selTotal)}</b> — روی هر دسته بزنید تا هزینه‌های همان ماه را ببینید.
          </div>
          {renderRows(selRows, selTotal, selMonth.start, selMonth.end)}
        </div>
      </div>

      {/* پاپ‌آپ ریزتراکنش‌های یک دسته/ماه — قابل اسکرول */}
      {drill &&
        createPortal(
          <div className="fixed inset-0 z-[92] flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-black/45" onClick={() => setDrill(null)} />
            <div className="sheet-mobile relative card w-full max-w-lg max-h-[82vh] flex flex-col p-4 shadow-float b-pop">
              <div className="flex items-center justify-between gap-2 mb-1">
                <b className="text-[14.5px] truncate">
                  {drill.category ? '🏷️' : '📅'} {drill.title}
                </b>
                <button
                  type="button"
                  className="text-faint hover:text-[color:var(--b-red)] text-[16px] leading-none"
                  onClick={() => setDrill(null)}
                  aria-label={t('common.close')}
                >
                  ✕
                </button>
              </div>
              <div className="text-[11px] text-faint mb-3 tabular-nums" dir="ltr">
                {drill.from} → {drill.to}
              </div>

              {(() => {
                const list = allTx
                  .filter((x) => x.date >= drill.from && x.date <= drill.to)
                  .filter((x) => (drill.category ? x.category === drill.category : true))
                  .slice()
                  .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
                const total = list.reduce((s, x) => s + x.amount, 0)
                if (list.length === 0)
                  return <div className="text-[12.5px] text-faint py-6 text-center">{t('finance.noTx')}</div>
                return (
                  <>
                    <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-1 pr-1">
                      {list.map((x) => {
                        const meta = TX_META[x.type] ?? TX_META.expense
                        return (
                          <div
                            key={x.id}
                            className="flex items-center gap-2.5 px-2.5 py-2 rounded-lg border border-line bg-surface-2"
                          >
                            <span className="text-[15px]">{meta.icon}</span>
                            <div className="flex-1 min-w-0">
                              <div className="text-[12.5px] font-medium truncate">{x.note || x.category}</div>
                              <div className="text-[10.5px] text-faint tabular-nums" dir="ltr">
                                {x.date} · {x.category}
                              </div>
                            </div>
                            <b className="tabular-nums text-[12.5px] whitespace-nowrap" dir="ltr" style={{ color: meta.color }}>
                              {meta.sign}{groupDigits(x.amount)}
                            </b>
                          </div>
                        )
                      })}
                    </div>
                    <div className="mt-3 pt-2.5 border-t border-line flex items-center justify-between text-[12.5px]">
                      <span className="text-muted">
                        {faDigits(list.length)} {t('finance.items')}
                      </span>
                      <b className="tabular-nums" dir="ltr">
                        {groupDigits(total)} {t('common.unitToman')}
                      </b>
                    </div>
                  </>
                )
              })()}
            </div>
          </div>,
          document.body,
        )}
      </div>
    </details>
  )
}

/* ============================================================
   قیمت‌های روز — دلار، یورو، طلا (خودکار + دستی)
   ============================================================ */
function Tickers() {
  const { t } = useTranslation()
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [msgTone, setMsgTone] = useState<'ok' | 'err'>('ok')
  const [editing, setEditing] = useState<PriceSymbol | null>(null)
  const [manualVal, setManualVal] = useState('')
  const [keyOpen, setKeyOpen] = useState(false)
  const [apiKey, setApiKey] = useState(() => getPriceApiKey())
  const prices = useLiveQuery(() => db.prices.toArray(), [], [])

  const cache: Record<string, { price: number; changePct?: number; updatedAt: number; manual?: boolean }> = {}
  for (const p of prices) if (p.id) cache[p.id] = { price: p.price, changePct: p.changePct, updatedAt: p.updatedAt, manual: p.manual }

  async function refresh() {
    setBusy(true)
    setMsg('')
    try {
      const res = await refreshPrices()
      if (res.errors.length > 0) {
        setMsgTone('err')
        setMsg(`${t('finance.refreshPartial')} (${res.errors.join('، ')})`)
      } else {
        setMsgTone('ok')
        setMsg(t('finance.refreshOk'))
      }
    } catch {
      setMsgTone('err')
      setMsg(t('finance.refreshFail'))
    } finally {
      setBusy(false)
      setTimeout(() => setMsg(''), 6000)
    }
  }

  // خودکار موقع ورود + هر ۱ ساعت (فقط وقتی اینترنت وصل است) + وقتی اینترنت وصل می‌شود
  useEffect(() => {
    const online = () => typeof navigator === 'undefined' || navigator.onLine
    const auto = async () => {
      if (!online()) return
      try {
        await refresh()
      } catch {
        /* پیام خطا در refresh تنظیم می‌شود */
      }
    }
    if (online()) void auto()
    const timer = setInterval(() => {
      if (online()) void auto()
    }, PRICE_REFRESH_MS)
    const onOnline = () => void auto()
    window.addEventListener('online', onOnline)
    return () => {
      clearInterval(timer)
      window.removeEventListener('online', onOnline)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function saveKey() {
    setPriceApiKey(apiKey)
    setKeyOpen(false)
    setMsgTone('ok')
    setMsg(t('finance.apiKeySaved'))
    setTimeout(() => setMsg(''), 4000)
  }

  async function saveManual(sym: PriceSymbol) {
    const v = Number(manualVal)
    if (!v || v <= 0) return
    await setManualPrice(sym, v)
    setEditing(null)
    setManualVal('')
  }

  const ago = (ts?: number) => {
    if (!ts) return '—'
    const m = Math.round((Date.now() - ts) / 60000)
    if (m < 1) return 'لحظاتی پیش'
    if (m < 60) return `${faDigits(m)} دقیقه پیش`
    const h = Math.round(m / 60)
    if (h < 24) return `${faDigits(h)} ساعت پیش`
    return `${faDigits(Math.round(h / 24))} روز پیش`
  }

  const lastUpdated = prices.reduce((mx, p) => Math.max(mx, p.updatedAt || 0), 0)

  return (
    <div className="card p-2.5">
      <div className="flex flex-wrap items-center gap-2 px-1 pb-2">
        <b className="text-[12.5px]">💱 قیمت روز</b>
        <span className="text-[10.5px] text-faint">{lastUpdated ? ago(lastUpdated) : '—'}</span>
        <div className="ms-auto flex items-center gap-1.5">
          <button
            type="button"
            className="btn !py-1 !px-2.5 text-[11px] min-h-[36px]"
            onClick={() => setKeyOpen(true)}
          >
            {t('finance.apiKey')}
          </button>
          <button
            type="button"
            className="btn !py-1 !px-2.5 text-[11.5px] min-h-[36px]"
            onClick={refresh}
            disabled={busy}
            aria-label={t('finance.refresh')}
          >
            {busy ? '…' : '↻'}
          </button>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-1 px-1 pb-2">
        <span className="text-[10px] text-faint">{t('finance.autoRefreshHourly')}</span>
        {msg && (
          <span
            role="status"
            className="min-w-0 break-words text-[10.5px]"
            style={{ color: msgTone === 'err' ? 'var(--b-red)' : 'var(--b-muted)' }}
          >
            {msg}
          </span>
        )}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
        {SYMBOLS.map((s) => {
          const c = cache[s.id]
          const up = (c?.changePct ?? 0) >= 0
          return (
            <button
              key={s.id}
              type="button"
              className="rounded-xl bg-surface-2 border border-line px-2 py-1.5 text-start min-h-[58px]"
              title={t('finance.setManual')}
              onClick={() => {
                setEditing(s.id)
                setManualVal(c ? String(c.price) : '')
              }}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-[10.5px] text-muted truncate">{s.fa}</span>
                <span className="text-[9px] text-faint shrink-0">
                  {!c ? '—' : c.manual ? t('finance.manual') : '●'}
                </span>
              </div>
              <div className="text-[14px] font-bold tabular-nums leading-tight mt-0.5" dir="ltr">
                {c ? groupDigits(c.price) : '—'}
              </div>
              <div className="flex items-center justify-between gap-1 text-[9.5px] text-faint">
                <span className="truncate">{s.unitFa}</span>
                {c?.changePct !== undefined && (
                  <span
                    className="tabular-nums shrink-0"
                    dir="ltr"
                    style={{ color: up ? 'var(--b-green)' : 'var(--b-red)' }}
                  >
                    {up ? '▲' : '▼'} {faDigits(Math.abs(c.changePct).toFixed(1))}٪
                  </span>
                )}
              </div>
            </button>
          )
        })}
      </div>

      {editing && (
        <div className="mt-2 flex items-center gap-1.5 rounded-lg border border-line bg-surface-2 p-1.5">
          <span className="text-[11px] text-muted ps-1 shrink-0">
            {SYMBOLS.find((x) => x.id === editing)?.fa}
          </span>
          <div className="flex-1 min-w-0">
            <NumberInput
              autoFocus
              className="!py-1 !text-[12px]"
              value={manualVal}
              onChange={(n) => setManualVal(n === 0 ? '' : String(n))}
              placeholder={String(cache[editing]?.price ?? '')}
            />
          </div>
          <button className="btn btn-primary !py-1 !px-2.5 text-[12px]" onClick={() => void saveManual(editing)}>
            ✓
          </button>
          <button className="btn !py-1 !px-2 text-[12px]" onClick={() => setEditing(null)}>
            ✕
          </button>
        </div>
      )}

      <BottomSheet open={keyOpen} onClose={() => setKeyOpen(false)} title={t('finance.apiKey')}>
        <div className="flex flex-col gap-3 pb-2">
          <p className="text-[12.5px] leading-relaxed text-muted">{t('finance.apiKeyHint')}</p>
          <TextInput
            autoFocus
            type="password"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder="CG-..."
            dir="ltr"
            autoComplete="off"
            spellCheck={false}
            aria-label={t('finance.apiKey')}
          />
          <div className="flex items-center gap-2">
            <button type="button" className="btn btn-primary flex-1" onClick={saveKey}>
              {t('common.save')}
            </button>
            <button
              type="button"
              className="btn flex-1"
              onClick={() => {
                setApiKey('')
                setPriceApiKey('')
                setKeyOpen(false)
              }}
            >
              {t('common.delete')}
            </button>
          </div>
        </div>
      </BottomSheet>
    </div>
  )
}

/* ============================================================
   سبد سرمایه‌گذاری با ROI + فروش/برداشت
   ============================================================ */
const ASSET_KINDS = ['gold', 'usd', 'eur', 'stock', 'other'] as const
type AssetKind = (typeof ASSET_KINDS)[number]

function currentOf(kind: string, cache: Record<string, { price: number }>, manual?: number): number | null {
  if (kind === 'usd') return cache['USD']?.price ?? null
  if (kind === 'eur') return cache['EUR']?.price ?? null
  if (kind === 'gold') return cache['GOLD_G']?.price ?? null
  return manual ?? null
}

function Portfolio() {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [kind, setKind] = useState<AssetKind>('gold')
  const [title, setTitle] = useState('')
  const [qty, setQty] = useState('')
  const [buyPrice, setBuyPrice] = useState('')
  const [buyDate, setBuyDate] = useState(todayJalali())
  const [current, setCurrent] = useState('')
  const [note, setNote] = useState('')

  const [sellId, setSellId] = useState<number | null>(null)
  const [sellQty, setSellQty] = useState('')
  const [sellPrice, setSellPrice] = useState('')

  const assets = useLiveQuery(() => db.assets.orderBy('createdAt').toArray(), [], [] as Asset[])
  const prices = useLiveQuery(() => db.prices.toArray(), [], [])
  const cache: Record<string, { price: number }> = {}
  for (const p of prices) if (p.id) cache[p.id] = { price: p.price }

  const [expanded, setExpanded] = useState<string | null>(null)
  const [show, setShow] = useState(false)

  // تجمیع دارایی‌های هم‌نام: مقدارها جمع، قیمت خرید میانگین وزنی
  const groups = useMemo(() => {
    const m = new Map<
      string,
      { key: string; kind: Asset['kind']; title: string; qty: number; cost: number; manual?: number; lots: Asset[] }
    >()
    for (const a of assets) {
      const key = `${a.kind}|${a.title.trim().toLowerCase()}`
      const g = m.get(key) ?? { key, kind: a.kind, title: a.title.trim(), qty: 0, cost: 0, lots: [] }
      g.qty += a.qty
      g.cost += a.qty * a.buyPrice
      g.lots.push(a)
      if (a.currentPrice) g.manual = a.currentPrice
      m.set(key, g)
    }
    return [...m.values()].map((g) => {
      const avgBuy = g.qty > 0 ? g.cost / g.qty : 0
      const cur = currentOf(g.kind, cache, g.manual) ?? avgBuy
      const value = g.qty * cur
      return { ...g, avgBuy, cur, value, profit: value - g.cost }
    })
  }, [assets, prices])

  const totalValue = groups.reduce((s, r) => s + r.value, 0)
  const totalCost = groups.reduce((s, r) => s + r.cost, 0)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!title.trim() || !Number(qty) || !Number(buyPrice)) return
    await db.assets.add({
      kind,
      title: title.trim(),
      qty: Number(qty),
      buyPrice: Math.round(Number(buyPrice)),
      buyDate: buyDate || todayJalali(),
      currentPrice: current ? Math.round(Number(current)) : undefined,
      note: note.trim() || undefined,
      createdAt: Date.now(),
    })
    setTitle(''); setQty(''); setBuyPrice(''); setCurrent(''); setNote('')
    setOpen(false)
  }

  async function remove(asset?: Asset) {
    if (!asset?.id) return
    const linked = !!asset.txId
    const msg = linked ? t('finance.deleteAssetLinkedConfirm') : t('projects.deleteConfirm')
    if (!window.confirm(msg)) return
    await db.transaction('rw', [db.assets, db.transactions], async () => {
      await db.assets.delete(asset.id!)
      if (asset.txId) await db.transactions.delete(asset.txId)
    })
  }

  function openSell(a: Asset, cur: number) {
    setSellId(a.id ?? null)
    setSellQty(String(a.qty))
    setSellPrice(String(cur))
  }

  async function submitSell(e: FormEvent, a: Asset) {
    e.preventDefault()
    if (!a.id) return
    const sold = Number(sellQty)
    const price = Number(sellPrice)
    if (!sold || sold <= 0 || !price || price <= 0) return
    const total = Math.round(sold * price)
    if (sold >= a.qty) {
      await db.assets.delete(a.id)
    } else {
      await db.assets.update(a.id, { qty: a.qty - sold })
    }
    await db.transactions.add({
      type: 'withdraw',
      category: a.title,
      amount: total,
      date: todayJalali(),
      note: `فروش ${sold} ${a.title} @ ${price}`,
      createdAt: Date.now(),
    })
    setSellId(null)
    setSellQty('')
    setSellPrice('')
  }

  const kindName = (k: string) =>
    k === 'gold' ? t('finance.kindGold') : k === 'usd' ? t('finance.kindUsd') : k === 'eur' ? t('finance.kindEur') : k === 'stock' ? t('finance.kindStock') : t('finance.kindOther')

  return (
    <div className="card overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 px-4 py-3 border-b border-line">
        <button type="button" className="flex items-center gap-1.5" onClick={() => setShow((v) => !v)}>
          <b className="text-[14px]">📈 {t('finance.portfolio')}</b>
          <span className="text-faint text-[12px]">{show ? '▲' : '▼'}</span>
        </button>
        <span className="ms-auto text-[11.5px] text-muted">
          {t('finance.totalValue')}: <b className="tabular-nums" dir="ltr">{groupDigits(totalValue)}</b>
        </span>
        <span
          className="text-[12px] font-bold tabular-nums"
          dir="ltr"
          style={{ color: totalValue - totalCost >= 0 ? 'var(--b-green)' : 'var(--b-red)' }}
        >
          {roi(totalCost, totalValue)} · {groupDigits(totalValue - totalCost)}
        </span>
        <button
          className="btn btn-primary !py-1.5 !px-2.5 text-[12px]"
          onClick={() => {
            setShow(true)
            setOpen(true)
          }}
        >
          + {t('finance.addAsset')}
        </button>
      </div>

      {open && (
        <form onSubmit={submit} className="p-4 border-b border-line bg-surface-2 b-pop">
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <Field label={t('finance.assetTitle')}>
              <TextInput value={title} onChange={(e) => setTitle(e.target.value)} placeholder="طلای ۱۸ عیار" required autoFocus />
            </Field>
            <Field label={t('finance.assetKind')}>
              <select className="field" value={kind} onChange={(e) => setKind(e.target.value as AssetKind)}>
                {ASSET_KINDS.map((k) => (
                  <option key={k} value={k}>{kindName(k)}</option>
                ))}
              </select>
            </Field>
            <Field label={t('finance.assetQty')}>
              <NumberInput decimal value={qty} onChange={(n) => setQty(n === 0 ? '' : String(n))} placeholder="20" required />
            </Field>
            <Field label={t('finance.assetBuyPrice')}>
              <NumberInput value={buyPrice} onChange={(n) => setBuyPrice(n === 0 ? '' : String(n))} placeholder="7850000" required />
            </Field>
            <Field label={t('finance.assetBuyDate')}>
              <TextInput value={buyDate} onChange={(e) => setBuyDate(e.target.value)} dir="ltr" />
            </Field>
            {(kind === 'stock' || kind === 'other') && (
              <Field label={t('finance.assetCurrent')}>
                <NumberInput value={current} onChange={(n) => setCurrent(n === 0 ? '' : String(n))} />
              </Field>
            )}
          </div>
          <div className="flex justify-end gap-2 mt-3">
            <button type="button" className="btn" onClick={() => setOpen(false)}>{t('common.cancel')}</button>
            <button type="submit" className="btn btn-primary">{t('common.save')}</button>
          </div>
        </form>
      )}

      {show &&
        (assets.length === 0 ? (
        <EmptyState icon="📈" title={t('finance.noAssets')} />
      ) : (
        <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] text-[12.5px]">
          <thead>
            <tr className="bg-surface-2 border-b border-line text-[11px] text-faint">
              <th className="text-start font-semibold px-3 py-2.5">دارایی</th>
              <th className="text-center font-semibold px-2 py-2.5">مقدار</th>
              <th className="text-center font-semibold px-2 py-2.5">خرید</th>
              <th className="text-center font-semibold px-2 py-2.5">روز</th>
              <th className="text-center font-semibold px-2 py-2.5">ارزش فعلی</th>
              <th className="text-center font-semibold px-2 py-2.5">ROI</th>
              <th className="w-24"></th>
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => (
              <Fragment key={g.key}>
                <tr className="border-b border-line hover:bg-surface-2">
                  <td className="px-3 py-2.5">
                    <div className="font-medium">{g.title}</div>
                    <div className="text-[11px] text-faint">
                      {kindName(g.kind)} · {faDigits(g.lots.length)} خرید · میانگین خرید:{' '}
                      <b className="tabular-nums" dir="ltr">{groupDigits(g.avgBuy)}</b>
                    </div>
                  </td>
                  <td className="px-2 py-2.5 text-center tabular-nums font-semibold" dir="ltr">{groupDecimal(g.qty)}</td>
                  <td className="px-2 py-2.5 text-center tabular-nums text-muted" dir="ltr">{groupDigits(g.avgBuy)}</td>
                  <td className="px-2 py-2.5 text-center tabular-nums" dir="ltr">{groupDigits(g.cur)}</td>
                  <td className="px-2 py-2.5 text-center tabular-nums font-semibold" dir="ltr">{groupDigits(g.value)}</td>
                  <td className="px-2 py-2.5 text-center">
                    <span className="font-bold tabular-nums" dir="ltr" style={{ color: g.profit >= 0 ? 'var(--b-green)' : 'var(--b-red)' }}>
                      {roi(g.cost, g.value)}
                    </span>
                  </td>
                  <td className="px-2 py-2.5 text-center whitespace-nowrap">
                    <button
                      type="button"
                      className="btn !py-1 !px-2 text-[11.5px]"
                      onClick={() => setExpanded(expanded === g.key ? null : g.key)}
                    >
                      {expanded === g.key ? 'بستن' : 'جزئیات'}
                    </button>
                  </td>
                </tr>
                {expanded === g.key &&
                  g.lots.map((a) => (
                    <Fragment key={`lot-${a.id}`}>
                      <tr className="border-b border-line bg-surface-2/60 text-[11.5px]">
                        <td className="px-3 py-2 ps-7 text-faint">{a.buyDate}</td>
                        <td className="px-2 py-2 text-center tabular-nums" dir="ltr">{groupDecimal(a.qty)}</td>
                        <td className="px-2 py-2 text-center tabular-nums" dir="ltr">{groupDigits(a.buyPrice)}</td>
                        <td className="px-2 py-2 text-center text-faint" colSpan={2}>
                          ارزش این خرید: <b className="tabular-nums" dir="ltr">{groupDigits(a.qty * (currentOf(a.kind, cache, a.currentPrice) ?? a.buyPrice))}</b>
                        </td>
                        <td className="px-2 py-2 text-center">
                          <button type="button" className="btn !py-0.5 !px-2 text-[11px]" onClick={() => openSell(a, currentOf(a.kind, cache, a.currentPrice) ?? a.buyPrice)}>
                            فروش
                          </button>
                        </td>
                        <td className="px-2 py-2 text-center">
                          <button className="w-7 h-7 rounded-md border border-line bg-surface text-faint hover:text-[color:var(--b-red)] grid place-items-center text-[11px]" onClick={() => remove(a)}>🗑</button>
                        </td>
                      </tr>
                      {sellId === a.id && (
                        <tr className="border-b border-line bg-surface-2">
                          <td colSpan={7} className="px-3 py-3">
                            <form onSubmit={(e) => void submitSell(e, a)} className="flex flex-col sm:flex-row items-stretch sm:items-end gap-2">
                              <div className="flex-1">
                                <Field label="مقدار فروش">
                                  <NumberInput decimal value={sellQty} onChange={(n) => setSellQty(n === 0 ? '' : String(n))} required />
                                </Field>
                              </div>
                              <div className="flex-1">
                                <Field label="قیمت فروش هر واحد">
                                  <NumberInput value={sellPrice} onChange={(n) => setSellPrice(n === 0 ? '' : String(n))} required />
                                </Field>
                              </div>
                              <div className="flex gap-2">
                                <button type="button" className="btn" onClick={() => setSellId(null)}>انصراف</button>
                                <button type="submit" className="btn btn-primary">ثبت فروش</button>
                              </div>
                            </form>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  ))}
              </Fragment>
            ))}
          </tbody>
          <tfoot>
            <tr className="bg-surface-2 border-t-2 border-line font-bold">
              <td className="px-3 py-2.5" colSpan={4}>{t('finance.totalValue')}</td>
              <td className="px-2 py-2.5 text-center tabular-nums" dir="ltr">{groupDigits(totalValue)}</td>
              <td className="px-2 py-2.5 text-center tabular-nums" dir="ltr" style={{ color: totalValue - totalCost >= 0 ? 'var(--b-green)' : 'var(--b-red)' }}>
                {roi(totalCost, totalValue)}
              </td>
              <td></td>
            </tr>
          </tfoot>
        </table>
        </div>
      ))}
    </div>
  )
}

/* ============================================================
   دفتر شخصی + خلاصه ماه + تاریخچه کامل
   ============================================================ */
const TX_META: Record<TxType, { label: string; icon: string; color: string; sign: string }> = {
  income: { label: 'دریافتی', icon: '💰', color: 'var(--b-green)', sign: '+' },
  expense: { label: 'پرداختی', icon: '🧾', color: 'var(--b-red)', sign: '−' },
  invest: { label: 'سرمایه‌گذاری', icon: '📈', color: 'var(--b-red)', sign: '−' },
  withdraw: { label: 'برداشت', icon: '💸', color: 'var(--b-green)', sign: '+' },
  transfer: { label: 'انتقال', icon: '⇄', color: 'var(--b-accent)', sign: '' },
}

/* ============================================================
   صندوق‌ها — نقد / بانک / تنخواه / صندوق پروژه
   انتقال بین صندوق‌ها در درآمد و سود شمرده نمی‌شود
   ============================================================ */
function FundsBar({
  funds,
  rows,
  usedIds,
  onTransfer,
}: {
  funds: Fund[]
  rows: ReturnType<typeof fundStats>
  usedIds: Set<number>
  onTransfer: (fundId: number) => void
}) {
  const [showForm, setShowForm] = useState(false)
  const [editId, setEditId] = useState<number | null>(null)
  const [name, setName] = useState('')
  const [kind, setKind] = useState<Fund['kind']>('petty')
  const [opening, setOpening] = useState('')

  function startAdd() {
    setEditId(null); setName(''); setKind('petty'); setOpening(''); setShowForm(true)
  }
  function startEdit(f: Fund) {
    setEditId(f.id ?? null); setName(f.name); setKind(f.kind)
    setOpening(f.openingBalance ? String(f.openingBalance) : ''); setShowForm(true)
  }

  async function save(e: FormEvent) {
    e.preventDefault()
    const n = name.trim()
    if (!n) return
    const ob = Math.round(Number(opening) || 0)
    if (editId != null) await db.funds.update(editId, { name: n, kind, openingBalance: ob })
    else await db.funds.add({ name: n, kind, openingBalance: ob, createdAt: Date.now() })
    setShowForm(false)
  }

  async function remove(f: Fund) {
    if (!f.id) return
    if (usedIds.has(f.id)) {
      window.alert('این صندوق تراکنش دارد؛ برای حذف، اول تراکنش‌هایش را جابه‌جا یا حذف کن.')
      return
    }
    if (!window.confirm(`صندوق «${f.name}» حذف شود؟`)) return
    await db.funds.delete(f.id)
  }

  const total = rows.reduce((s, r) => s + r.balance, 0)
  return (
    <div className="card p-3">
      <div className="flex items-center justify-between gap-2 mb-2">
        <b className="text-[12.5px]">👛 صندوق‌ها</b>
        <div className="flex items-center gap-2">
          <span className="text-[11px] text-muted">
            موجودی:{' '}
            <b className="tabular-nums" dir="ltr" style={{ color: total >= 0 ? 'var(--b-green)' : 'var(--b-red)' }}>
              {groupDigits(total)}
            </b>
          </span>
          <button type="button" className="btn !py-1 !px-2.5 text-[11.5px]" onClick={startAdd}>+ صندوق</button>
        </div>
      </div>
      {showForm && (
        <form onSubmit={save} className="grid gap-2 mb-2.5 p-2.5 rounded-xl border border-line bg-surface-2 b-pop">
          <Field label="نام صندوق">
            <TextInput value={name} onChange={(e) => setName(e.target.value)} placeholder="تنخواه" required />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="نوع">
              <select className="field" value={kind} onChange={(e) => setKind(e.target.value as Fund['kind'])}>
                {FUND_KINDS.map((k) => (
                  <option key={k.key} value={k.key}>{k.icon} {k.label}</option>
                ))}
              </select>
            </Field>
            <Field label="موجودی اولیه">
              <NumberInput value={opening} onChange={(n) => setOpening(n === 0 ? '' : String(n))} placeholder="0" />
            </Field>
          </div>
          <div className="flex gap-2">
            <button type="submit" className="btn btn-primary flex-1 !py-2 text-[12.5px]">{editId != null ? 'ذخیره' : 'افزودن'}</button>
            <button type="button" className="btn flex-1 !py-2 text-[12.5px]" onClick={() => setShowForm(false)}>انصراف</button>
          </div>
        </form>
      )}
      <div className="flex gap-2 overflow-x-auto overscroll-x-contain pb-1 -mx-0.5 px-0.5">
        {rows.length === 0 && (
          <div className="text-[11.5px] text-faint py-2">هنوز صندوقی نساخته‌ای — با «+ صندوق» شروع کن.</div>
        )}
        {rows.map((r) => {
          const meta = fundKindMeta(r.kind)
          const fund = funds.find((f) => f.id === r.id)
          return (
            <div key={r.id} className="shrink-0 w-[150px] rounded-xl border border-line bg-surface-2 p-2.5">
              <div className="flex items-center justify-between gap-1">
                <span className="text-[11.5px] font-semibold truncate">{meta.icon} {r.name}</span>
                <div className="flex items-center gap-1">
                  <button type="button" className="text-faint text-[11px]" title="انتقال" onClick={() => onTransfer(r.id)}>⇄</button>
                  {fund && <button type="button" className="text-faint text-[11px]" title="ویرایش" onClick={() => startEdit(fund)}>✏️</button>}
                  {fund && <button type="button" className="text-faint text-[11px]" title="حذف" onClick={() => remove(fund)}>🗑</button>}
                </div>
              </div>
              <div className="text-[14px] font-bold tabular-nums mt-1" dir="ltr" style={{ color: r.balance >= 0 ? 'var(--b-green)' : 'var(--b-red)' }}>
                {groupDigits(r.balance)}
              </div>
              <div className="text-[10px] text-faint mt-0.5" dir="ltr">
                +{groupDigits(r.inSum + r.transferIn)} / −{groupDigits(r.outSum + r.transferOut)}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function Ledger() {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [type, setType] = useState<TxType>('expense')
  const [category, setCategory] = useState('')
  const [amount, setAmount] = useState('')
  const [date, setDate] = useState(todayJalali())
  const [note, setNote] = useState('')
  const [fundId, setFundId] = useState<number | null>(null)

  // انتقال بین صندوق‌ها — درآمد/هزینه نیست، فقط مانده را جابه‌جا می‌کند
  const [transfer, setTransfer] = useState<{
    id?: number
    fromId: number | null
    toId: number | null
    amount: string
    date: string
    note: string
  } | null>(null)

  // فیلدهای اضافه سرمایه‌گذاری
  const [invKind, setInvKind] = useState<AssetKind>('gold')
  const [invTitle, setInvTitle] = useState('')
  const [invQty, setInvQty] = useState('')
  const [invPrice, setInvPrice] = useState('')

  // تاریخچه کامل
  const [filter, setFilter] = useState<'all' | TxType>('all')
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(20)
  const [exportOpen, setExportOpen] = useState(false)
  const [exportBusy, setExportBusy] = useState<'excel' | 'json' | null>(null)

  // ویرایش تراکنش
  const [editingTx, setEditingTx] = useState<Transaction | null>(null)
  // پاپ آپ فیلتر تراکنش بر اساس دسته
  const [txFilterPopup, setTxFilterPopup] = useState<{category: string; type: 'income' | 'expense'} | null>(null)
  const [editType, setEditType] = useState<TxType>('expense')
  const [editCategory, setEditCategory] = useState('')
  const [editAmount, setEditAmount] = useState('')
  const [editDate, setEditDate] = useState('')
  const [editNote, setEditNote] = useState('')
  const [editFundId, setEditFundId] = useState<number | null>(null)

  const today = todayJalali()
  const mStart = startOfMonth(today)
  const mEnd = endOfMonth(today)

  const monthTx = useLiveQuery(
    () => db.transactions.where('date').between(mStart, mEnd, true, true).toArray(),
    [mStart, mEnd],
    [] as Transaction[],
  )
  const allTx = useLiveQuery(
    () => db.transactions.orderBy('createdAt').reverse().toArray(),
    [],
    [] as Transaction[],
  )
  const funds = useLiveQuery(() => db.funds.orderBy('createdAt').toArray(), [], [] as Fund[])
  const fundRows = useMemo(() => fundStats(funds, allTx), [funds, allTx])
  const fundName = (id?: number | null) => funds.find((f) => f.id === id)?.name ?? '—'
  const usedFundIds = useMemo(() => {
    const s = new Set<number>()
    for (const x of allTx) {
      if (x.fundId != null) s.add(x.fundId)
      if (x.toFundId != null) s.add(x.toFundId)
    }
    return s
  }, [allTx])

  // صندوق پیش‌فرض — فقط یک‌بار و وقتی هیچ صندوقی وجود ندارد
  useEffect(() => {
    void (async () => {
      try {
        await db.transaction('rw', db.funds, async () => {
          if ((await db.funds.count()) === 0) {
            await db.funds.add({ name: 'نقد', kind: 'cash', openingBalance: 0, createdAt: Date.now() })
          }
        })
      } catch {
        /* ignore */
      }
    })()
  }, [])
  useEffect(() => {
    if (fundId == null && funds.length > 0) setFundId(funds[0]!.id ?? null)
  }, [funds, fundId])

  const mIn = monthTx.filter((x) => x.type === 'income').reduce((s, x) => s + x.amount, 0)
  const mOut = monthTx.filter((x) => x.type === 'expense').reduce((s, x) => s + x.amount, 0)
  const mInvest = monthTx.filter((x) => x.type === 'invest').reduce((s, x) => s + x.amount, 0)
  const mWithdraw = monthTx.filter((x) => x.type === 'withdraw').reduce((s, x) => s + x.amount, 0)
  const mNet = mIn + mWithdraw - mOut - mInvest

  const byCatOut = useMemo(() => {
    const m = new Map<string, number>()
    monthTx.filter((x) => x.type === 'expense').forEach((x) => m.set(x.category, (m.get(x.category) ?? 0) + x.amount))
    return [...m.entries()].sort((a, b) => b[1] - a[1])
  }, [monthTx])
  const byCatIn = useMemo(() => {
    const m = new Map<string, number>()
    monthTx.filter((x) => x.type === 'income').forEach((x) => m.set(x.category, (m.get(x.category) ?? 0) + x.amount))
    return [...m.entries()].sort((a, b) => b[1] - a[1])
  }, [monthTx])
  const maxCat = Math.max(byCatOut[0]?.[1] ?? 1, byCatIn[0]?.[1] ?? 1, 1)

  const filtered = useMemo(() => {
    const q = query.trim()
    return allTx.filter((x) => {
      if (filter !== 'all' && x.type !== filter) return false
      if (q && !`${x.note ?? ''} ${x.category}`.includes(q)) return false
      return true
    })
  }, [allTx, filter, query])
  // تاریخچه همیشه بر اساس تاریخ (نزولی) مرتب می‌شود، نه ترتیب ثبت
  const sortedFiltered = useMemo(
    () =>
      [...filtered].sort((a, b) =>
        a.date === b.date ? b.createdAt - a.createdAt : a.date < b.date ? 1 : -1,
      ),
    [filtered],
  )
  const visible = sortedFiltered.slice(0, limit)
  // گروه‌بندی خودکار بر اساس تاریخ
  const visibleGroups = useMemo(() => {
    const map = new Map<string, Transaction[]>()
    for (const x of visible) {
      const d = x.date || '—'
      if (!map.has(d)) map.set(d, [])
      map.get(d)!.push(x)
    }
    return [...map.entries()].map(([date, items]) => {
      let inSum = 0
      let outSum = 0
      for (const it of items) {
        if (it.type === 'transfer') continue
        if (it.type === 'income' || it.type === 'withdraw') inSum += it.amount
        else outSum += it.amount
      }
      return { date, items, inSum, outSum }
    })
  }, [visible])

  async function exportLedger(format: 'excel' | 'json') {
    if (exportBusy || sortedFiltered.length === 0) return
    setExportBusy(format)
    const typeLabels: Record<TxType, string> = {
      income: t('finance.txIncome'),
      expense: t('finance.txExpense'),
      invest: t('quickAdd.txInvest'),
      withdraw: t('quickAdd.txWithdraw'),
      transfer: 'انتقال',
    }
    const rows = sortedFiltered.map((x) => ({
      [t('quickAdd.date')]: x.date,
      [t('projects.entryType')]: typeLabels[x.type],
      [t('finance.txCategory')]: x.category,
      صندوق:
        x.type === 'transfer'
          ? `${fundName(x.fundId)} → ${fundName(x.toFundId)}`
          : fundName(x.fundId),
      [t('finance.txAmount')]: x.amount,
      [t('finance.txNote')]: x.note ?? '',
    }))
    const base = `sazora-transactions-${today}`
    const name = `${base}.${format === 'excel' ? 'xlsx' : 'json'}`
    try {
      if (format === 'excel') await exportExcel(rows, name, 'Transactions')
      else await exportJSON(rows, name)
      toast(t('settings.exportBuilt', { name }))
      setExportOpen(false)
    } catch {
      toast(t('settings.exportFailed'))
    } finally {
      setExportBusy(null)
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    const d = date || today
    if (!isValidJalali(d)) {
      window.alert(t('finance.invalidDate'))
      return
    }

    if (type === 'invest') {
      const q = Number(invQty)
      const p = Number(invPrice)
      if (!invTitle.trim() || !q || q <= 0 || !p || p <= 0) return
      const total = Math.round(q * p)
      const cat = category || invTitle.trim()
      const txId = await db.transactions.add({
        type: 'invest',
        category: cat,
        amount: total,
        date: d,
        fundId: fundId ?? undefined,
        note: note.trim() || `خرید ${invTitle.trim()}`,
        createdAt: Date.now(),
      })
      await db.assets.add({
        kind: invKind,
        title: invTitle.trim(),
        qty: q,
        buyPrice: Math.round(p),
        buyDate: d,
        note: note.trim() || undefined,
        txId,
        createdAt: Date.now(),
      })
      setInvTitle(''); setInvQty(''); setInvPrice(''); setAmount(''); setNote(''); setCategory('')
      setOpen(false)
      return
    }

    const amt = Number(amount)
    if (!amt || amt <= 0 || !category) return
    await db.transactions.add({
      type,
      category,
      amount: Math.round(amt),
      date: d,
      fundId: fundId ?? undefined,
      note: note.trim() || undefined,
      createdAt: Date.now(),
    })
    setAmount(''); setNote(''); setOpen(false)
  }

  /** ثبت یا ویرایش انتقال بین دو صندوق */
  async function submitTransfer(e: FormEvent) {
    e.preventDefault()
    if (!transfer) return
    const amt = Number(transfer.amount)
    if (!transfer.fromId || !transfer.toId || transfer.fromId === transfer.toId || !amt || amt <= 0) return
    const d = transfer.date || today
    if (!isValidJalali(d)) {
      window.alert(t('finance.invalidDate'))
      return
    }
    const row = {
      type: 'transfer' as const,
      category: 'انتقال',
      amount: Math.round(amt),
      date: d,
      fundId: transfer.fromId,
      toFundId: transfer.toId,
      note: transfer.note.trim() || undefined,
    }
    if (transfer.id) {
      await db.transactions.update(transfer.id, row)
    } else {
      const from = fundRows.find((s) => s.id === transfer.fromId)
      if (from && amt > from.balance && !window.confirm(t('finance.transferNegative', { name: from.name, amount: groupDigits(from.balance) }))) return
      await db.transactions.add({ ...row, createdAt: Date.now() })
    }
    setTransfer(null)
  }

  async function remove(id?: number) {
    if (!id) return
    const tx = await db.transactions.get(id)
    const linkedAsset = tx?.type === 'invest'
      ? await db.assets.filter((a) => a.txId === id).first()
      : undefined
    const msg = linkedAsset ? t('finance.deleteTxLinkedConfirm') : t('projects.deleteConfirm')
    if (!window.confirm(msg)) return
    await db.transaction('rw', [db.transactions, db.assets], async () => {
      if (linkedAsset?.id) await db.assets.delete(linkedAsset.id)
      await db.transactions.delete(id)
    })
  }

  /** شروع ویرایش یک تراکنش */
  function startEdit(tx: Transaction) {
    if (tx.type === 'transfer') {
      setTransfer({
        id: tx.id,
        fromId: tx.fundId ?? null,
        toId: tx.toFundId ?? null,
        amount: String(tx.amount),
        date: tx.date,
        note: tx.note ?? '',
      })
      return
    }
    setEditingTx(tx)
    setEditType(tx.type)
    setEditCategory(tx.category)
    setEditAmount(String(tx.amount))
    setEditDate(tx.date)
    setEditNote(tx.note ?? '')
    setEditFundId(tx.fundId ?? null)
  }

  /** ذخیره ویرایش تراکنش */
  async function submitEdit(e: FormEvent) {
    e.preventDefault()
    if (!editingTx?.id) return
    if (editingTx.type === 'invest' && editType !== 'invest') {
      window.alert(t('finance.investConversionBlocked'))
      return
    }
    const amt = Number(editAmount)
    if (!amt || amt <= 0) return
    if (!isValidJalali(editDate || today)) {
      window.alert(t('finance.invalidDate'))
      return
    }
    await db.transactions.update(editingTx.id, {
      type: editType,
      category: editCategory.trim() || 'سایر',
      amount: Math.round(amt),
      date: editDate || today,
      fundId: editFundId ?? undefined,
      note: editNote.trim() || undefined,
    })
    setEditingTx(null)
  }

  const kindName = (k: string) =>
    k === 'gold' ? 'طلا' : k === 'usd' ? 'دلار' : k === 'eur' ? 'یورو' : k === 'stock' ? 'سهام' : 'سایر'

  return (
    <div className="space-y-4">
      <FundsBar
        funds={funds}
        rows={fundRows}
        usedIds={usedFundIds}
        onTransfer={(id) =>
          setTransfer({ fromId: id, toId: null, amount: '', date: todayJalali(), note: '' })
        }
      />

      <div className="card p-2">
        <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5">
          {[
            { label: t('finance.monthIn'), value: `+${groupDigits(mIn)}`, color: 'var(--b-green)' },
            { label: t('finance.monthOut'), value: `−${groupDigits(mOut)}`, color: 'var(--b-red)' },
            { label: 'سرمایه‌گذاری', value: `−${groupDigits(mInvest)}`, color: 'var(--b-red)' },
            { label: 'برداشت', value: `+${groupDigits(mWithdraw)}`, color: 'var(--b-green)' },
            { label: t('finance.monthNet'), value: groupDigits(mNet), color: mNet >= 0 ? 'var(--b-accent)' : 'var(--b-red)' },
          ].map((x) => (
            <div key={x.label} className="min-w-0 rounded-lg bg-surface-2 border border-line px-1.5 py-1.5 text-center">
              <div className="text-[10px] text-muted truncate">{x.label}</div>
              <div className="text-[12.5px] font-bold tabular-nums truncate mt-0.5" dir="ltr" style={{ color: x.color }}>
                {x.value}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="grid lg:grid-cols-[1.5fr_1fr] gap-4 items-start">
        <div className="card overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 border-b border-line">
            <b className="text-[13.5px]">📒 تاریخچه تراکنش‌ها</b>
            <div className="flex items-center gap-2">
              <button
                type="button"
                className="btn !py-1 !px-2.5 text-[11.5px]"
                onClick={() => setExportOpen(true)}
              >
                {t('finance.export')}
              </button>
              {!open && (
                <button className="btn btn-primary !py-1.5 text-[12.5px]" onClick={() => { setOpen(true); setCategory('') }}>
                  + {t('finance.addTx')}
                </button>
              )}
            </div>
          </div>

          {open && (
            <form onSubmit={submit} className="p-4 border-b border-line bg-surface-2 b-pop">
              <div className="grid sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <Field label={t('projects.entryType')}>
                    <div className="flex gap-2 flex-wrap">
                      {ADD_TX_TYPES.map((k) => (
                        <button
                          key={k}
                          type="button"
                          className={`btn flex-1 ${type === k ? 'btn-primary' : ''}`}
                          onClick={() => { setType(k); setCategory('') }}
                        >
                          {TX_META[k].icon} {TX_META[k].label}
                        </button>
                      ))}
                    </div>
                  </Field>
                </div>
                <div className="sm:col-span-2">
                  <Field label={t('finance.txCategory')} hint="از دسته‌های آماده انتخاب کن یا دسته جدید بساز">
                    <CategoryPicker group={groupOfType(type)} value={category} onChange={setCategory} />
                  </Field>
                </div>
                <div className="sm:col-span-2">
                  <Field label="صندوق / کیف پول">
                    <select className="field" value={fundId ?? ''} onChange={(e) => setFundId(e.target.value ? Number(e.target.value) : null)}>
                      <option value="">بدون صندوق</option>
                      {funds.map((f) => (
                        <option key={f.id} value={f.id}>{fundKindMeta(f.kind).icon} {f.name}</option>
                      ))}
                    </select>
                  </Field>
                </div>
                {type === 'invest' ? (
                  <>
                    <Field label="نوع دارایی">
                      <select className="field" value={invKind} onChange={(e) => setInvKind(e.target.value as AssetKind)}>
                        {ASSET_KINDS.map((k) => (
                          <option key={k} value={k}>{kindName(k)}</option>
                        ))}
                      </select>
                    </Field>
                    <Field label="عنوان دارایی">
                      <TextInput value={invTitle} onChange={(e) => setInvTitle(e.target.value)} placeholder="طلای ۱۸ عیار" required />
                    </Field>
                    <Field label="مقدار">
                      <NumberInput value={invQty} onChange={(n) => setInvQty(n === 0 ? '' : String(n))} placeholder="5" required />
                    </Field>
                    <Field label="قیمت هر واحد">
                      <NumberInput value={invPrice} onChange={(n) => setInvPrice(n === 0 ? '' : String(n))} placeholder="8000000" required />
                    </Field>
                    <Field label={t('finance.txDate')}>
                      <DatePicker value={date} onChange={setDate} />
                    </Field>
                  </>
                ) : (
                  <>
                    <Field label={t('finance.txAmount')}>
                      <NumberInput value={amount} onChange={(n) => setAmount(n === 0 ? '' : String(n))} placeholder="2500000" required />
                    </Field>
                    <Field label={t('finance.txDate')}>
                      <DatePicker value={date} onChange={setDate} />
                    </Field>
                  </>
                )}
                <div className="sm:col-span-2">
                  <Field label={t('finance.txNote')}>
                    <TextInput value={note} onChange={(e) => setNote(e.target.value)} />
                  </Field>
                </div>
              </div>
              <div className="flex justify-end gap-2 mt-3">
                <button type="button" className="btn" onClick={() => setOpen(false)}>{t('common.cancel')}</button>
                <button type="submit" className="btn btn-primary">{t('common.save')}</button>
              </div>
            </form>
          )}

          <div className="px-4 py-3 border-b border-line flex flex-col sm:flex-row gap-2">
            <div className="flex gap-1.5 flex-wrap">
              {(['all', 'income', 'expense', 'invest', 'withdraw', 'transfer'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  className={`btn !py-1 !px-2.5 text-[12px] ${filter === f ? 'btn-primary' : ''}`}
                  onClick={() => { setFilter(f); setLimit(20) }}
                >
                  {f === 'all' ? 'همه' : `${TX_META[f].icon} ${TX_META[f].label}`}
                </button>
              ))}
            </div>
            <div className="flex-1">
              <TextInput value={query} onChange={(e) => { setQuery(e.target.value); setLimit(20) }} placeholder="جست‌وجو در عنوان و دسته…" />
            </div>
          </div>

          {visible.length === 0 ? (
            <div className="p-8 text-center text-faint text-[13px]">{t('finance.noTx')}</div>
          ) : (
            <div className="max-h-[42vh] min-h-[180px] overflow-y-auto overscroll-contain">
              {visibleGroups.map((g) => (
                <div key={g.date}>
                  <div className="sticky top-0 z-[1] flex flex-wrap items-center justify-between gap-x-2 gap-y-1 border-y border-line bg-surface-2 px-4 py-1.5 text-[11px] text-muted">
                    <span className="flex min-w-0 flex-wrap items-center gap-1.5">
                      <b className="font-semibold text-ink">
                        {g.date === today
                          ? t('quickAdd.today')
                          : isValidJalali(g.date)
                            ? formatJalali(g.date)
                            : g.date}
                      </b>
                      {isValidJalali(g.date) && <span className="text-faint">· {weekdayOf(g.date)}</span>}
                      <span className="text-faint">· {faDigits(g.items.length)} {t('finance.items')}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-2 tabular-nums whitespace-nowrap" dir="ltr">
                      {g.inSum > 0 && <b style={{ color: 'var(--b-green)' }}>+{groupDigits(g.inSum)}</b>}
                      {g.outSum > 0 && <b style={{ color: 'var(--b-red)' }}>−{groupDigits(g.outSum)}</b>}
                    </span>
                  </div>
                  {g.items.map((x) => {
                    const meta = TX_META[x.type] ?? TX_META.expense
                    return (
                      <div key={x.id} className="flex items-center gap-3 border-b border-line px-4 py-2.5 last:border-0 hover:bg-surface-2">
                        <span className="text-[16px]">{meta.icon}</span>
                        <div className="flex-1 min-w-0">
                          <div className="text-[13px] font-medium truncate">{x.note || x.category}</div>
                          <div className="text-[11px] text-faint truncate">
                            {x.type === 'transfer'
                              ? `انتقال · ${fundName(x.fundId)} → ${fundName(x.toFundId)}`
                              : `${x.category} · ${meta.label} · ${fundName(x.fundId)}`}
                          </div>
                        </div>
                        <b className="tabular-nums text-[13px]" dir="ltr" style={{ color: meta.color }}>
                          {meta.sign}{groupDigits(x.amount)}
                        </b>
                        <div className="flex items-center gap-1">
                          <button
                            className="text-faint hover:text-accent text-[13px]"
                            title="ویرایش تراکنش"
                            onClick={() => startEdit(x)}
                          >
                            ✏️
                          </button>
                          <button className="w-7 h-7 shrink-0 grid place-items-center rounded-md border border-line bg-surface text-[11px] text-faint hover:text-[color:var(--b-red)]" onClick={() => remove(x.id)}>🗑</button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              ))}
              {/* فرم ویرایش تراکنش به صورت مودال در پایین صفحه رندر می‌شود */}
              {filtered.length > visible.length && (
                <div className="p-3 text-center border-t border-line">
                  <button type="button" className="btn !py-1.5 text-[12.5px]" onClick={() => setLimit((v) => v + 20)}>
                    نمایش بیشتر ({faDigits(filtered.length - visible.length)} مورد باقی‌مانده)
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        <details className="card overflow-hidden">
          <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 [&::-webkit-details-marker]:hidden">
            <b className="text-[13px]">🏷️ {t('finance.byCategory')}</b>
            <span className="text-[11px] text-faint">
              {t('common.total')} · {groupDigits(mOut + mIn)}
            </span>
          </summary>
          <div className="grid sm:grid-cols-2 gap-4 border-t border-line px-4 py-3">
            <div>
              <b className="text-[12.5px] block mb-2">{t('finance.breakdownExpense')}</b>
              {byCatOut.length === 0 && <div className="text-[12px] text-faint">—</div>}
              {byCatOut.map(([c, v]) => (
                <div key={c} className="mb-2.5 cursor-pointer hover:bg-surface-2 rounded-lg p-2 transition-colors" onClick={() => setTxFilterPopup({category: c, type: 'expense'})}>
                  <div className="flex justify-between text-[12px] mb-1">
                    <span>{c}</span>
                    <span className="tabular-nums text-muted" dir="ltr">{groupDigits(v)}</span>
                  </div>
                  <Bar value={(v / maxCat) * 100} />
                </div>
              ))}
            </div>
            <div>
              <b className="text-[12.5px] block mb-2">{t('finance.breakdownIncome')}</b>
              {byCatIn.length === 0 && <div className="text-[12px] text-faint">—</div>}
              {byCatIn.map(([c, v]) => (
                <div key={c} className="mb-2.5 cursor-pointer hover:bg-surface-2 rounded-lg p-2 transition-colors" onClick={() => setTxFilterPopup({category: c, type: 'income'})}>
                  <div className="flex justify-between text-[12px] mb-1">
                    <span>{c}</span>
                    <span className="tabular-nums text-muted" dir="ltr">{groupDigits(v)}</span>
                  </div>
                  <Bar value={(v / maxCat) * 100} />
                </div>
              ))}
            </div>
          </div>
        </details>
      </div>

      <BottomSheet
        open={exportOpen}
        onClose={() => {
          if (!exportBusy) setExportOpen(false)
        }}
        dismissible={!exportBusy}
        title={t('finance.export')}
        subtitle={`${faDigits(sortedFiltered.length)} ${t('finance.items')}`}
      >
        <div className="flex flex-col gap-3 pb-2">
          <p className="text-[12.5px] leading-relaxed text-muted">{t('finance.ledger')}</p>
          {sortedFiltered.length === 0 ? (
            <p className="py-4 text-center text-[13px] text-faint">{t('finance.noTx')}</p>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                className="btn btn-primary min-h-[48px]"
                disabled={!!exportBusy}
                onClick={() => void exportLedger('excel')}
              >
                {exportBusy === 'excel' ? t('settings.buildingExport') : 'Excel'}
              </button>
              <button
                type="button"
                className="btn min-h-[48px]"
                disabled={!!exportBusy}
                onClick={() => void exportLedger('json')}
              >
                {exportBusy === 'json' ? t('settings.buildingExport') : 'JSON'}
              </button>
            </div>
          )}
        </div>
      </BottomSheet>

      {/* پاپ آپ لیست تراکنش‌های یک دسته — با Portal تا کل صفحه سفید نشود */}
      {txFilterPopup &&
        createPortal(
          <div className="fixed inset-0 z-[90] flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-black/45" onClick={() => setTxFilterPopup(null)} />
            <div className="sheet-mobile relative card w-full max-w-md max-h-[80vh] overflow-y-auto p-4 shadow-float b-pop">
              <div className="flex items-center justify-between gap-2 mb-3">
                <b className="text-[15px]">
                  {txFilterPopup.type === 'expense' ? t('finance.expenseList') : t('finance.incomeList')}
                </b>
                <b className="text-[13px] font-bold text-accent truncate">{txFilterPopup.category}</b>
                <button
                  type="button"
                  className="text-faint hover:text-[color:var(--b-red)] text-[16px] leading-none"
                  onClick={() => setTxFilterPopup(null)}
                  aria-label={t('common.close')}
                >
                  ✕
                </button>
              </div>
              {(() => {
                const list = allTx.filter((x) => x.category === txFilterPopup.category && x.type === txFilterPopup.type)
                const total = list.reduce((s, x) => s + x.amount, 0)
                if (list.length === 0) return <div className="text-[12.5px] text-faint py-4 text-center">{t('finance.noTx')}</div>
                return (
                  <>
                    <div className="space-y-1">
                      {list.map((x) => {
                        const meta = TX_META[x.type] ?? TX_META.expense
                        return (
                          <div key={x.id} className="flex items-center gap-2.5 px-2.5 py-2 rounded-lg border border-line bg-surface-2">
                            <span className="text-[15px]">{meta.icon}</span>
                            <div className="flex-1 min-w-0">
                              <div className="text-[12.5px] font-medium truncate">{x.note || x.category}</div>
                              <div className="text-[10.5px] text-faint tabular-nums" dir="ltr">{x.date}</div>
                            </div>
                            <b className="tabular-nums text-[12.5px]" dir="ltr" style={{ color: meta.color }}>
                              {meta.sign}{groupDigits(x.amount)}
                            </b>
                          </div>
                        )
                      })}
                    </div>
                    <div className="mt-3 pt-2.5 border-t border-line flex items-center justify-between text-[12.5px]">
                      <span className="text-muted">{faDigits(list.length)} {t('finance.items')}</span>
                      <b className="tabular-nums" dir="ltr">{groupDigits(total)} {t('common.unitToman')}</b>
                    </div>
                  </>
                )
              })()}
              <div className="mt-3 flex justify-end">
                <button type="button" className="btn !py-1 !px-3 text-[12px]" onClick={() => setTxFilterPopup(null)}>
                  {t('common.close')}
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}

      {/* مودال ویرایش تراکنش */}
      {editingTx &&
        createPortal(
          <div className="fixed inset-0 z-[95] flex items-center justify-center p-4" onClick={() => setEditingTx(null)}>
            <div className="absolute inset-0 bg-black/45" />
            <form
              onSubmit={submitEdit}
              onClick={(e) => e.stopPropagation()}
              className="sheet-mobile relative card w-full max-w-lg max-h-[88vh] overflow-y-auto p-4 b-pop"
            >
              <div className="flex items-center justify-between mb-3">
                <b className="text-[14.5px]">✏️ {t('finance.editTx')}</b>
                <button
                  type="button"
                  className="btn btn-ghost !px-2 !py-1 text-[12px]"
                  onClick={() => setEditingTx(null)}
                  aria-label={t('common.close')}
                >
                  ✕
                </button>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <Field label={t('projects.entryType')}>
                  <select className="field" value={editType} onChange={(e) => setEditType(e.target.value as TxType)}>
                    {ADD_TX_TYPES.map((k) => (
                      <option key={k} value={k}>{TX_META[k].icon} {TX_META[k].label}</option>
                    ))}
                  </select>
                </Field>
                <div className="sm:col-span-2">
                  <Field label={t('finance.txCategory')}>
                    <CategoryPicker group={groupOfType(editType)} value={editCategory} onChange={setEditCategory} />
                  </Field>
                </div>
                <div className="sm:col-span-2">
                  <Field label="صندوق / کیف پول">
                    <select className="field" value={editFundId ?? ''} onChange={(e) => setEditFundId(e.target.value ? Number(e.target.value) : null)}>
                      <option value="">بدون صندوق</option>
                      {funds.map((f) => (
                        <option key={f.id} value={f.id}>{fundKindMeta(f.kind).icon} {f.name}</option>
                      ))}
                    </select>
                  </Field>
                </div>
                <Field label={t('finance.txAmount')}>
                  <NumberInput
                    value={editAmount}
                    onChange={(n) => setEditAmount(n === 0 ? '' : String(n))}
                    required
                  />
                </Field>
                <Field label={t('finance.txDate')}>
                  <DatePicker value={editDate} onChange={setEditDate} />
                </Field>
                <div className="sm:col-span-2">
                  <Field label={t('finance.txNote')}>
                    <TextInput value={editNote} onChange={(e) => setEditNote(e.target.value)} />
                  </Field>
                </div>
              </div>

              <div className="flex justify-end gap-2 mt-4">
                <button type="button" className="btn" onClick={() => setEditingTx(null)}>
                  {t('common.cancel')}
                </button>
                <button type="submit" className="btn btn-primary">
                  ✓ {t('common.save')}
                </button>
              </div>
            </form>
          </div>,
          document.body,
        )}

      {/* مودال انتقال بین صندوق‌ها */}
      {transfer && (
        <BottomSheet
          open
          onClose={() => setTransfer(null)}
          title={transfer.id ? 'ویرایش انتقال' : '⇄ انتقال بین صندوق‌ها'}
          subtitle="انتقال در درآمد، هزینه و سود شمرده نمی‌شود"
        >
          <form onSubmit={submitTransfer} className="grid gap-3 pb-2">
            <Field label="از صندوق">
              <select
                className="field"
                value={transfer.fromId ?? ''}
                onChange={(e) => setTransfer({ ...transfer, fromId: e.target.value ? Number(e.target.value) : null })}
                required
              >
                <option value="">انتخاب…</option>
                {fundRows.map((r) => (
                  <option key={r.id} value={r.id}>
                    {fundKindMeta(r.kind).icon} {r.name} — {groupDigits(r.balance)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="به صندوق">
              <select
                className="field"
                value={transfer.toId ?? ''}
                onChange={(e) => setTransfer({ ...transfer, toId: e.target.value ? Number(e.target.value) : null })}
                required
              >
                <option value="">انتخاب…</option>
                {fundRows.filter((r) => r.id !== transfer.fromId).map((r) => (
                  <option key={r.id} value={r.id}>
                    {fundKindMeta(r.kind).icon} {r.name} — {groupDigits(r.balance)}
                  </option>
                ))}
              </select>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label={t('finance.txAmount')}>
                <NumberInput
                  value={transfer.amount}
                  onChange={(n) => setTransfer({ ...transfer, amount: n === 0 ? '' : String(n) })}
                  placeholder="500000"
                  required
                />
              </Field>
              <Field label={t('finance.txDate')}>
                <DatePicker value={transfer.date} onChange={(d) => setTransfer({ ...transfer, date: d })} />
              </Field>
            </div>
            <Field label={t('finance.txNote')}>
              <TextInput
                value={transfer.note}
                onChange={(e) => setTransfer({ ...transfer, note: e.target.value })}
                placeholder="مثلاً تأمین تنخواه"
              />
            </Field>
            {transfer.fromId != null && (
              <div className="text-[11.5px] text-muted">
                موجودی فعلی مبدأ:{' '}
                <b className="tabular-nums" dir="ltr">
                  {groupDigits(fundRows.find((r) => r.id === transfer.fromId)?.balance ?? 0)}
                </b>
              </div>
            )}
            <div className="flex gap-2 mt-1">
              {transfer.id != null && (
                <button
                  type="button"
                  className="btn text-[12.5px]"
                  style={{ color: 'var(--b-red)' }}
                  onClick={async () => {
                    const id = transfer.id
                    setTransfer(null)
                    await remove(id)
                  }}
                >
                  🗑 حذف
                </button>
              )}
              <button type="submit" className="btn btn-primary flex-1 text-[13px]" disabled={!transfer.fromId || !transfer.toId || transfer.fromId === transfer.toId}>
                ✓ {transfer.id ? t('common.save') : 'ثبت انتقال'}
              </button>
            </div>
          </form>
        </BottomSheet>
      )}
    </div>
  )
}
