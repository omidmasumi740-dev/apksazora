/* ============================================================
   مرکز خروجی — ساخت فایل از داده‌های انتخاب‌شده
   Excel / CSV / PDF / JSON با فیلتر پروژه و بازه تاریخ شمسی
   ============================================================ */
import { db } from '../db/schema'
import {
  addMonths,
  endOfMonth,
  formatJalali,
  startOfMonth,
  toJalali,
  todayJalali,
} from './jalali'
import { faDigits, groupDecimal, groupDigits } from './format'
import { saveBlobFile } from './native'

export type DatasetKey =
  | 'tasks'
  | 'tx'
  | 'att'
  | 'logs'
  | 'projects'
  | 'finance'
  | 'payments'
  | 'rates'
  | 'stages'
  | 'assets'

export type ExportFormat = 'xlsx' | 'csv' | 'pdf' | 'json'
export type RangeKey = 'all' | 'month' | 'lastMonth' | 'year' | 'custom'

export interface ExportRequest {
  datasets: DatasetKey[]
  format: ExportFormat
  /** 0 = همه پروژه‌ها */
  projectId: number
  range: RangeKey
  /** فقط برای بازه دلخواه */
  from: string
  to: string
}

export interface ExportOutcome {
  files: string[]
  rows: number
}

interface ExportTable {
  key: DatasetKey
  title: string
  columns: string[]
  rows: (string | number)[][]
}

export const DATASET_TITLES: Record<DatasetKey, string> = {
  tasks: 'تسک‌ها',
  tx: 'تراکنش‌ها',
  att: 'کارکرد کارگران',
  logs: 'گزارش‌های کار',
  projects: 'پروژه‌ها',
  finance: 'مالی پروژه',
  payments: 'پرداختی کارگران',
  rates: 'نرخ‌نامه و متراژ',
  stages: 'مراحل پروژه',
  assets: 'سرمایه‌گذاری‌ها',
}

const TASK_STATUS: Record<string, string> = {
  todo: 'انجام‌نشده',
  doing: 'در حال انجام',
  waiting: 'در انتظار',
  done: 'انجام‌شده',
}
const PROJECT_STATUS: Record<string, string> = {
  active: 'فعال',
  waiting: 'در انتظار',
  paused: 'متوقف',
  done: 'تمام‌شده',
}
const STAGE_STATUS: Record<string, string> = {
  pending: 'در انتظار',
  active: 'در حال انجام',
  done: 'تمام‌شده',
}
const TX_TYPE: Record<string, string> = {
  income: 'دریافتی',
  expense: 'پرداختی',
  invest: 'سرمایه‌گذاری',
  withdraw: 'برداشت',
  transfer: 'انتقال',
}
const RATE_UNIT: Record<string, string> = {
  m2: 'مترمربع',
  m: 'متر',
  item: 'عدد',
  day: 'روز',
  hour: 'ساعت',
  kg: 'کیلوگرم',
  lump: 'مقطوع',
}
const ASSET_KIND: Record<string, string> = {
  gold: 'طلا',
  usd: 'دلار',
  eur: 'یورو',
  stock: 'سهام',
  other: 'سایر',
}

/** بازه تاریخ شمسی — رشته خالی یعنی بدون محدودیت */
export function rangeBounds(
  range: RangeKey,
  customFrom: string,
  customTo: string,
): { from: string; to: string } {
  const today = todayJalali()
  switch (range) {
    case 'month':
      return { from: startOfMonth(today), to: endOfMonth(today) }
    case 'lastMonth': {
      const m = addMonths(today, -1)
      return { from: startOfMonth(m), to: endOfMonth(m) }
    }
    case 'year': {
      const jy = today.slice(0, 4)
      return { from: `${jy}-01-01`, to: endOfMonth(`${jy}-12-01`) }
    }
    case 'custom':
      return { from: customFrom, to: customTo }
    default:
      return { from: '', to: '' }
  }
}

function dateOf(ts?: number | null): string {
  return ts ? toJalali(new Date(ts)) : ''
}

/* ============================================================
   جمع‌آوری داده‌ها
   ============================================================ */

async function gatherTables(req: ExportRequest): Promise<ExportTable[]> {
  const { from, to } = rangeBounds(req.range, req.from, req.to)
  const filtered = !!from || !!to
  const inRange = (d?: string | null) => {
    if (!filtered) return true
    if (!d) return false
    return (!from || d >= from) && (!to || d <= to)
  }
  const pid = req.projectId

  const [
    projects,
    tasks,
    workers,
    attendances,
    payments,
    finance,
    stages,
    logs,
    rates,
    measurements,
    transactions,
    assets,
  ] = await Promise.all([
    db.projects.toArray(),
    db.tasks.toArray(),
    db.workers.toArray(),
    db.attendances.toArray(),
    db.payments.toArray(),
    db.financeEntries.toArray(),
    db.stages.toArray(),
    db.dayLogs.toArray(),
    db.rateItems.toArray(),
    db.measurements.toArray(),
    db.transactions.toArray(),
    db.assets.toArray(),
  ])

  const pName = new Map<number, string>(projects.map((p) => [p.id ?? 0, p.name]))
  const wMap = new Map(workers.map((w) => [w.id ?? 0, w]))
  const projectName = (id?: number | null) => (id ? pName.get(id) ?? '—' : '—')
  const sel = req.datasets

  const tables: ExportTable[] = []

  if (sel.includes('tasks')) {
    const rows = tasks
      .filter((t) => (pid === 0 || t.projectId === pid) && inRange(t.dueDate || dateOf(t.createdAt)))
      .sort((a, b) => (a.dueDate ?? '').localeCompare(b.dueDate ?? ''))
      .map((t) => [
        t.title,
        projectName(t.projectId),
        TASK_STATUS[t.status] ?? t.status,
        `P${t.priority}`,
        t.dueDate ? `${t.dueDate}${t.dueTime ? ` ${t.dueTime}` : ''}` : '',
        t.tags.join('، '),
        t.notes ?? '',
      ])
    tables.push({ key: 'tasks', title: DATASET_TITLES.tasks, columns: ['عنوان', 'پروژه', 'وضعیت', 'اولویت', 'سررسید', 'برچسب‌ها', 'یادداشت'], rows })
  }

  if (sel.includes('tx')) {
    const rows = transactions
      .filter((x) => inRange(x.date))
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((x) => [
        x.date,
        TX_TYPE[x.type] ?? x.type,
        x.category,
        x.amount,
        x.note ?? '',
        x.source === 'sms' ? 'پیامک بانک' : 'دستی',
      ])
    tables.push({ key: 'tx', title: DATASET_TITLES.tx, columns: ['تاریخ', 'نوع', 'دسته', 'مبلغ (تومان)', 'توضیح', 'منبع'], rows })
  }

  if (sel.includes('att')) {
    const rows = attendances
      .filter((a) => {
        const w = wMap.get(a.workerId)
        const proj = a.projectId ?? w?.projectId ?? 0
        return (pid === 0 || proj === pid) && inRange(a.date)
      })
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((a) => {
        const w = wMap.get(a.workerId)
        const wage = w?.dailyWage ?? 0
        return [
          a.date,
          w?.name ?? '—',
          projectName(a.projectId ?? w?.projectId),
          a.hours,
          wage,
          Math.round((a.hours / 8) * wage),
        ]
      })
    tables.push({
      key: 'att',
      title: DATASET_TITLES.att,
      columns: ['تاریخ', 'کارگر', 'پروژه', 'ساعت کار', 'مزد روز (تومان)', 'مبلغ کارکرد (تومان)'],
      rows,
    })
  }

  if (sel.includes('logs')) {
    const rows = logs
      .filter((l) => (pid === 0 || l.projectId === pid) && inRange(l.date))
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((l) => [l.date, projectName(l.projectId), l.text])
    tables.push({ key: 'logs', title: DATASET_TITLES.logs, columns: ['تاریخ', 'پروژه', 'شرح گزارش'], rows })
  }

  if (sel.includes('projects')) {
    const rows = projects
      .filter((p) => (pid === 0 || p.id === pid) && inRange(p.startDate || dateOf(p.createdAt)))
      .map((p) => [
        p.name,
        p.client ?? '',
        PROJECT_STATUS[p.status] ?? p.status,
        p.contractAmount,
        p.received,
        p.progress,
        p.startDate ?? '',
        p.endDate ?? '',
      ])
    tables.push({
      key: 'projects',
      title: DATASET_TITLES.projects,
      columns: ['نام', 'کارفرما', 'وضعیت', 'مبلغ قرارداد (تومان)', 'دریافتی (تومان)', 'پیشرفت (٪)', 'شروع', 'پایان'],
      rows,
    })
  }

  if (sel.includes('finance')) {
    const rows = finance
      .filter((f) => (pid === 0 || f.projectId === pid) && inRange(f.date))
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((f) => [
        f.date,
        projectName(f.projectId),
        f.type === 'income' ? 'درآمد' : 'هزینه',
        f.category,
        f.amount,
        f.description ?? '',
      ])
    tables.push({
      key: 'finance',
      title: DATASET_TITLES.finance,
      columns: ['تاریخ', 'پروژه', 'نوع', 'دسته', 'مبلغ (تومان)', 'شرح'],
      rows,
    })
  }

  if (sel.includes('payments')) {
    const rows = payments
      .filter((p) => {
        const w = wMap.get(p.workerId)
        const proj = p.projectId ?? w?.projectId ?? 0
        return (pid === 0 || proj === pid) && inRange(p.date)
      })
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((p) => {
        const w = wMap.get(p.workerId)
        return [p.date, w?.name ?? '—', projectName(p.projectId ?? w?.projectId), p.amount, p.note ?? '']
      })
    tables.push({
      key: 'payments',
      title: DATASET_TITLES.payments,
      columns: ['تاریخ', 'کارگر', 'پروژه', 'مبلغ (تومان)', 'توضیح'],
      rows,
    })
  }

  if (sel.includes('rates')) {
    const rows = rates
      .filter((r) => pid === 0 || r.projectId === pid)
      .sort((a, b) => a.order - b.order)
      .map((r) => {
        const qty = measurements
          .filter((m) => m.rateId === r.id && inRange(m.date))
          .reduce((s, m) => s + m.qty, 0)
        return [
          projectName(r.projectId),
          r.title,
          RATE_UNIT[r.unit] ?? r.unit,
          r.price,
          r.currency === 'dollar' ? 'دلار' : 'تومان',
          qty,
          Math.round(qty * r.price),
        ]
      })
      .filter((row) => !filtered || Number(row[5]) > 0)
    tables.push({
      key: 'rates',
      title: DATASET_TITLES.rates,
      columns: ['پروژه', 'شرح کار', 'واحد', 'نرخ', 'واحد پول', 'متراژ', 'مبلغ'],
      rows,
    })
  }

  if (sel.includes('stages')) {
    const rows = stages
      .filter((s) => (pid === 0 || s.projectId === pid) && (!filtered || inRange(s.startDate || s.endDate)))
      .sort((a, b) => a.order - b.order)
      .map((s) => [
        projectName(s.projectId),
        s.title,
        STAGE_STATUS[s.status] ?? s.status,
        s.progress,
        s.startDate ?? '',
        s.endDate ?? '',
        s.estimatedCost ?? 0,
      ])
    tables.push({
      key: 'stages',
      title: DATASET_TITLES.stages,
      columns: ['پروژه', 'مرحله', 'وضعیت', 'پیشرفت (٪)', 'شروع', 'پایان', 'هزینه تخمینی (تومان)'],
      rows,
    })
  }

  if (sel.includes('assets')) {
    const rows = assets
      .filter((a) => inRange(a.buyDate))
      .map((a) => [
        ASSET_KIND[a.kind] ?? a.kind,
        a.title,
        a.qty,
        a.buyPrice,
        Math.round(a.qty * (a.currentPrice ?? a.buyPrice)),
        a.buyDate,
      ])
    tables.push({
      key: 'assets',
      title: DATASET_TITLES.assets,
      columns: ['نوع', 'عنوان', 'مقدار', 'قیمت خرید واحد (تومان)', 'ارزش فعلی (تومان)', 'تاریخ خرید'],
      rows,
    })
  }

  return tables.filter((t) => t.rows.length > 0)
}

/* ============================================================
   سازنده‌های فایل
   ============================================================ */

function stamp(): string {
  return todayJalali()
}

function csvCell(v: string | number): string {
  const s = String(v)
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

function tableToCsv(t: ExportTable): string {
  const lines = [t.columns.map(csvCell).join(','), ...t.rows.map((r) => r.map(csvCell).join(','))]
  return '\uFEFF' + lines.join('\r\n') + '\r\n'
}

async function exportCsv(tables: ExportTable[], prefix: string): Promise<string[]> {
  const files: string[] = []
  for (const t of tables) {
    const name = `${prefix}-${t.key}-${stamp()}.csv`
    await saveBlobFile(name, new Blob([tableToCsv(t)], { type: 'text/csv;charset=utf-8' }))
    files.push(name)
  }
  return files
}

function colWidths(t: ExportTable): { wch: number }[] {
  return t.columns.map((c, i) => {
    const max = t.rows.slice(0, 300).reduce((m, r) => Math.max(m, String(r[i] ?? '').length), 0)
    return { wch: Math.min(48, Math.max(10, c.length + 2, max + 2)) }
  })
}

async function exportXlsx(tables: ExportTable[], prefix: string): Promise<string[]> {
  const XLSX = await import('xlsx')
  const wb = XLSX.utils.book_new()
  for (const t of tables) {
    const ws = XLSX.utils.aoa_to_sheet([t.columns, ...t.rows])
    ws['!cols'] = colWidths(t)
    XLSX.utils.book_append_sheet(wb, ws, t.title.slice(0, 31))
  }
  const bytes = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer
  const name =
    tables.length === 1 ? `${prefix}-${tables[0]!.key}-${stamp()}.xlsx` : `${prefix}-export-${stamp()}.xlsx`
  await saveBlobFile(
    name,
    new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
  )
  return [name]
}

async function exportJson(tables: ExportTable[], req: ExportRequest, prefix: string): Promise<string[]> {
  const name = tables.length === 1 ? `${prefix}-${tables[0]!.key}-${stamp()}.json` : `${prefix}-export-${stamp()}.json`
  const data: Record<string, unknown> = {}
  for (const t of tables) {
    data[t.key] = t.rows.map((r) =>
      Object.fromEntries(t.columns.map((c, i) => [c, r[i] ?? ''])),
    )
  }
  const payload = {
    app: 'sazora',
    exportedAt: new Date().toISOString(),
    projectId: req.projectId,
    range: req.range,
    from: req.from || null,
    to: req.to || null,
    data,
  }
  await saveBlobFile(name, new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }))
  return [name]
}

function esc(s: string | number): string {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function faCell(v: string | number): string {
  if (typeof v !== 'number') return v
  return Number.isInteger(v) ? faDigits(groupDigits(v)) : faDigits(groupDecimal(v))
}

function buildReportElement(tables: ExportTable[], projectLabel: string, rangeLabel: string): HTMLElement {
  const el = document.createElement('div')
  el.setAttribute('dir', 'rtl')
  el.style.cssText =
    'position:absolute;left:-99999px;top:0;width:794px;background:#ffffff;color:#1c1c22;padding:32px;box-sizing:border-box;'
  try {
    el.style.fontFamily = getComputedStyle(document.body).fontFamily
  } catch {
    /* ignore */
  }

  const now = faDigits(formatJalali(todayJalali()))
  const head = `
    <div style="border-bottom:2px solid #b8945a;padding-bottom:12px;margin-bottom:18px">
      <div style="font-size:20px;font-weight:700">گزارش سازورا</div>
      <div style="font-size:11px;color:#6b6b72;margin-top:6px">
        ${esc(tables.map((t) => t.title).join(' · '))} &nbsp;|&nbsp; ${esc(projectLabel)} &nbsp;|&nbsp; ${esc(rangeLabel)} &nbsp;|&nbsp; ${now}
      </div>
    </div>`

  const sections = tables
    .map((t) => {
      const ths = t.columns
        .map(
          (c) =>
            `<th style="border:1px solid #e5dfd5;background:#f5f1eb;padding:6px 7px;font-size:10px;text-align:right;white-space:nowrap">${esc(c)}</th>`,
        )
        .join('')
      const trs = t.rows
        .map(
          (r) =>
            `<tr>${r
              .map(
                (v) =>
                  `<td style="border:1px solid #e5dfd5;padding:5px 7px;font-size:10px;text-align:right;vertical-align:top">${esc(faCell(v))}</td>`,
              )
              .join('')}</tr>`,
        )
        .join('')
      return `
        <div style="margin-bottom:22px">
          <div style="font-size:13px;font-weight:700;margin:0 0 6px">${esc(t.title)} <span style="font-weight:400;color:#6b6b72;font-size:10px">(${esc(faDigits(t.rows.length))} ردیف)</span></div>
          <table style="width:100%;border-collapse:collapse;table-layout:auto">
            <thead><tr>${ths}</tr></thead>
            <tbody>${trs}</tbody>
          </table>
        </div>`
    })
    .join('')

  el.innerHTML = `${head}${sections}<div style="margin-top:10px;font-size:9px;color:#9a9aa2;text-align:center">SAZORA · ${esc(stamp())}</div>`
  return el
}

async function exportPdf(
  tables: ExportTable[],
  projectLabel: string,
  rangeLabel: string,
  prefix: string,
): Promise<string[]> {
  const [{ default: html2canvas }, { default: jsPDF }] = await Promise.all([
    import('html2canvas'),
    import('jspdf'),
  ])
  const el = buildReportElement(tables, projectLabel, rangeLabel)
  document.body.appendChild(el)
  try {
    const canvas = await html2canvas(el, {
      scale: 2,
      backgroundColor: '#ffffff',
      windowWidth: el.scrollWidth,
    })
    const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
    const margin = 10
    const contentW = 210 - margin * 2
    const contentH = 297 - margin * 2
    const pxPerMm = canvas.width / contentW
    const pagePx = contentH * pxPerMm
    let y = 0
    let first = true
    let guard = 0
    while (y < canvas.height - 2 && guard++ < 80) {
      if (!first) pdf.addPage()
      first = false
      const sliceH = Math.min(pagePx, canvas.height - y)
      const tmp = document.createElement('canvas')
      tmp.width = canvas.width
      tmp.height = Math.ceil(sliceH)
      const ctx = tmp.getContext('2d')
      if (ctx) ctx.drawImage(canvas, 0, y, canvas.width, sliceH, 0, 0, canvas.width, sliceH)
      pdf.addImage(tmp.toDataURL('image/jpeg', 0.92), 'JPEG', margin, margin, contentW, sliceH / pxPerMm)
      y += sliceH
    }
    const name = `${prefix}-report-${stamp()}.pdf`
    await saveBlobFile(name, pdf.output('blob'))
    return [name]
  } finally {
    el.remove()
  }
}

/* ============================================================
   نقطه ورود
   ============================================================ */

export async function runExport(req: ExportRequest): Promise<ExportOutcome> {
  const tables = await gatherTables(req)
  if (tables.length === 0) throw new Error('no-data')
  const rows = tables.reduce((s, t) => s + t.rows.length, 0)
  const prefix = 'sazora'

  let projectLabel = 'همه پروژه‌ها'
  if (req.projectId) {
    const p = await db.projects.get(req.projectId)
    projectLabel = p?.name ?? 'پروژه'
  }
  const bounds = rangeBounds(req.range, req.from, req.to)
  const rangeLabel = !bounds.from && !bounds.to
    ? 'همه زمان‌ها'
    : `${faDigits(formatJalali(bounds.from))} تا ${faDigits(formatJalali(bounds.to))}`

  let files: string[]
  switch (req.format) {
    case 'csv':
      files = await exportCsv(tables, prefix)
      break
    case 'pdf':
      files = await exportPdf(tables, projectLabel, rangeLabel, prefix)
      break
    case 'json':
      files = await exportJson(tables, req, prefix)
      break
    default:
      files = await exportXlsx(tables, prefix)
  }
  return { files, rows }
}
