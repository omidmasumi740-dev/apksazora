import { useMemo, useRef, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useLiveQuery } from 'dexie-react-hooks'
import { useParams, useNavigate, Link } from 'react-router-dom'
import {
  db,
  defaultFundId,
  type Task,
  type Worker,
  type Attendance,
  type Payment,
  type FinanceEntry,
  type Stage,
  type ProjectPhoto,
  type RateItem,
  type Measurement,
} from '../db/schema'
import { groupDigits, tomanShort, faDigits, hours as fmtHours } from '../lib/format'
import { todayJalali } from '../lib/jalali'
import { compressImage, dataUrlKB, humanSize } from '../lib/photos'
import { Chip, EmptyState, Bar, Panel, Field, TextInput, NumberInput } from '../ui/components'
import { DatePicker } from '../ui/datepicker'
import { statusTone } from './Projects'
import RatesTab from './project/RatesTab'
import { ProjectExportSheet } from './project/ProjectExportSheet'
import { CategoryPicker } from '../ui/categoryPicker'
import { groupOfType } from '../lib/categories'

type Tab = 'overview' | 'finance' | 'rates' | 'stages' | 'photos' | 'workers' | 'tasks'

export default function ProjectDetail() {
  const { t } = useTranslation()
  const { id } = useParams()
  const nav = useNavigate()
  const projectId = Number(id)
  const [tab, setTab] = useState<Tab>('overview')
  const [editing, setEditing] = useState(false)
  const [details, setDetails] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)

  const project = useLiveQuery(() => db.projects.get(projectId), [projectId])
  const workers = useLiveQuery(() => db.workers.toArray(), [], [] as Worker[])
  const attendances = useLiveQuery(() => db.attendances.toArray(), [], [] as Attendance[])
  const payments = useLiveQuery(() => db.payments.toArray(), [], [] as Payment[])
  const photos = useLiveQuery(
    () => db.projectPhotos.where('projectId').equals(projectId).toArray(),
    [projectId],
    [] as ProjectPhoto[],
  )
  const rates = useLiveQuery(
    () => db.rateItems.where('projectId').equals(projectId).toArray(),
    [projectId],
    [] as RateItem[],
  )
  const measurements = useLiveQuery(
    () => db.measurements.where('projectId').equals(projectId).toArray(),
    [projectId],
    [] as Measurement[],
  )
  const finance = useLiveQuery(
    () => db.financeEntries.where('projectId').equals(projectId).toArray(),
    [projectId],
    [] as FinanceEntry[],
  )
  const stages = useLiveQuery(
    () => db.stages.where('projectId').equals(projectId).toArray(),
    [projectId],
    [] as Stage[],
  )
  const tasks = useLiveQuery(
    () => db.tasks.where('projectId').equals(projectId).toArray(),
    [projectId],
    [] as Task[],
  )

  const fin = useMemo(() => {
    const income = finance.filter((f) => f.type === 'income').reduce((s, f) => s + f.amount, 0)
    const expense = finance.filter((f) => f.type === 'expense').reduce((s, f) => s + f.amount, 0)
    return { income, expense, net: income - expense }
  }, [finance])

  async function removeProject() {
    if (!window.confirm('این پروژه برای همیشه حذف بشه؟ همه اطلاعاتش پاک می‌شه.')) return
    const pid = projectId
    await db.transaction(
      'rw',
      [db.projects, db.financeEntries, db.stages, db.projectPhotos, db.rateItems, db.measurements, db.tasks],
      async () => {
        await db.financeEntries.where('projectId').equals(pid).delete()
        await db.stages.where('projectId').equals(pid).delete()
        await db.projectPhotos.where('projectId').equals(pid).delete()
        await db.rateItems.where('projectId').equals(pid).delete()
        await db.measurements.where('projectId').equals(pid).delete()
        await db.tasks.where('projectId').equals(pid).delete()
        await db.projects.delete(pid)
      },
    )
    nav('/projects')
  }

  if (!project) {
    return (
      <div className="b-view">
        <EmptyState
          icon="🔍"
          title="پروژه پیدا نشد"
          action={
            <Link to="/projects" className="btn">
              {t('projects.back')}
            </Link>
          }
        />
      </div>
    )
  }

  const projectWorkers = workers.filter((w) => w.projectId === projectId)
  const workerIds = new Set(projectWorkers.map((w) => w.id))
  const myAtt = attendances.filter((a) => workerIds.has(a.workerId))
  const myPay = payments.filter((p) => workerIds.has(p.workerId))
  const totalHours = myAtt.reduce((s, a) => s + a.hours, 0)

  const myTasks = tasks.filter((x) => !x.parentId)
  const doneTasks = myTasks.filter((x) => x.status === 'done')

  // درآمد نمایشی: اگه دفتر مالی خالیه، از فیلد دریافتی پروژه استفاده کن
  const showIncome = fin.income > 0 ? fin.income : project.received
  const showExpense = fin.expense
  const showNet = showIncome - showExpense

  const tabs: { k: Tab; badge?: number }[] = [
    { k: 'overview' },
    { k: 'finance', badge: finance.length },
    { k: 'rates', badge: rates.length },
    { k: 'stages', badge: stages.length },
    { k: 'photos', badge: photos.length },
    { k: 'workers', badge: projectWorkers.length },
    { k: 'tasks', badge: myTasks.length },
  ]

  return (
    <div className="b-view max-w-6xl mx-auto">
      <button
        className="text-[12.5px] text-muted hover:text-accent mb-3 flex items-center gap-1.5"
        onClick={() => nav('/projects')}
      >
        → {t('projects.back')}
      </button>

      {/* هدر فشرده — جزئیات با یک لمس باز می‌شود */}
      <div className="mb-4">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-[19px] font-bold tracking-tight truncate">{project.name}</h1>
              <Chip tone={statusTone(project.status) as never}>{t(`projectStatus.${project.status}`)}</Chip>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-muted">
              <span className="truncate">
                {t('projects.client')}: <b className="text-ink">{project.client || '—'}</b>
              </span>
              <span aria-hidden>·</span>
              <span>
                {t('projects.netProfit')}:{' '}
                <b className="tabular-nums" dir="ltr" style={{ color: showNet >= 0 ? 'var(--b-green)' : 'var(--b-red)' }}>
                  {tomanShort(showNet)}
                </b>
              </span>
              <span aria-hidden>·</span>
              <span className="tabular-nums">
                {faDigits(project.progress)}٪ {t('projects.progress')}
              </span>
            </div>
          </div>
          <button
            type="button"
            className="btn shrink-0 !px-2.5 !py-1.5 text-[12px]"
            onClick={() => setExportOpen(true)}
            title={t('projects.exportTitle')}
            aria-label={t('projects.exportTitle')}
          >
            📤
          </button>
          <button
            type="button"
            className="btn shrink-0 !px-2.5 !py-1.5 text-[12px]"
            onClick={() => setDetails((v) => !v)}
            aria-expanded={details}
          >
            {details ? '▲' : '▼'} {t('projects.details')}
          </button>
        </div>

        {details && (
          <div className="mt-2.5 space-y-3 rounded-xl border border-line bg-surface-2 p-3 b-pop">
            <p className="text-[12.5px] leading-relaxed text-muted">
              {t('projects.client')}: <b className="text-ink">{project.client || '—'}</b>
              {project.address && <span> · {project.address}</span>}
              {project.startDate && (
                <span>
                  {' '}
                  · {project.startDate} تا {project.endDate || '—'}
                </span>
              )}
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                className="btn !py-1.5 text-[12px]"
                onClick={() => {
                  setDetails(true)
                  setEditing((v) => !v)
                }}
              >
                ✏️ {t('projects.editProject')}
              </button>
              <button className="btn btn-primary !py-1.5 text-[12px]" onClick={() => setExportOpen(true)}>
                📤 {t('projects.exportTitle')}
              </button>
              <button className="btn btn-danger !py-1.5 text-[12px]" onClick={removeProject}>
                🗑 {t('common.delete')}
              </button>
            </div>
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-2">
              <Kpi label={t('projects.contract')} value={tomanShort(project.contractAmount)} sub={`${groupDigits(project.contractAmount)} تومان`} />
              <Kpi label={t('projects.received')} value={tomanShort(showIncome)} sub={t('projects.totalIncome')} tone="success" />
              <Kpi label={t('projects.spent')} value={tomanShort(showExpense)} sub={t('projects.totalExpense')} tone="danger" />
              <Kpi label={t('projects.profit')} value={tomanShort(showNet)} sub={t('projects.netProfit')} tone={showNet >= 0 ? 'success' : 'danger'} />
              <Kpi label={t('projects.progress')} value={`${faDigits(project.progress)}٪`} sub="پیشرفت فیزیکی" tone="info" />
            </div>
          </div>
        )}
      </div>

      {editing && <EditProject projectId={project.id!} onDone={() => setEditing(false)} />}

      {/* تب‌ها */}
      <div className="flex gap-1 border-b border-line mb-5 overflow-x-auto">
        {tabs.map(({ k, badge }) => (
          <button
            key={k}
            onClick={() => setTab(k)}
            className={`px-4 py-2 text-[13px] border-b-2 -mb-px whitespace-nowrap transition-colors ${
              tab === k
                ? 'border-[color:var(--b-accent)] text-[color:var(--b-accent)] font-semibold'
                : 'border-transparent text-muted hover:text-ink'
            }`}
          >
            {t(`projects.${k}Tab`)}
            {!!badge && (
              <span className="ms-1.5 text-[10.5px] bg-surface-2 border border-line rounded-full px-1.5">
                {faDigits(badge)}
              </span>
            )}
          </button>
        ))}
      </div>

      {tab === 'overview' && (
        <OverviewTab
          projectId={project.id!}
          progress={project.progress}
          doneTasks={doneTasks.length}
          totalTasks={myTasks.length}
          workerCount={projectWorkers.length}
          totalHours={totalHours}
          income={showIncome}
          expense={showExpense}
          net={showNet}
        />
      )}
      {tab === 'finance' && (
        <FinanceTab projectId={project.id!} finance={finance} contractAmount={project.contractAmount} projectName={project.name} />
      )}
      {tab === 'rates' && (
        <RatesTab
          projectId={project.id!}
          rates={rates}
          measurements={measurements}
          incomeToman={showIncome}
          zones={[
            ...new Set(
              [
                ...photos.map((p) => (p.zone || '').trim()),
                ...measurements.map((m) => (m.zone || '').trim()),
              ].filter(Boolean),
            ),
          ].sort()}
        />
      )}
      {tab === 'stages' && <StagesTab projectId={project.id!} stages={[...stages].sort((a, b) => a.order - b.order)} />}
      {tab === 'photos' && <PhotosTab projectId={project.id!} photos={photos} />}
      {tab === 'workers' && (
        <WorkersTab projectId={project.id!} workers={projectWorkers} attendances={myAtt} payments={myPay} />
      )}
      {tab === 'tasks' && <TasksTab tasks={tasks} />}

      <ProjectExportSheet project={project} open={exportOpen} onClose={() => setExportOpen(false)} />
    </div>
  )
}

/* ================= نمای کلی ================= */
function OverviewTab(props: {
  projectId: number
  progress: number
  doneTasks: number
  totalTasks: number
  workerCount: number
  totalHours: number
  income: number
  expense: number
  net: number
}) {
  const { t } = useTranslation()
  const [val, setVal] = useState(props.progress)

  async function saveProgress(v: number) {
    setVal(v)
    await db.projects.update(props.projectId, { progress: v })
  }

  return (
    <div className="grid lg:grid-cols-2 gap-4 b-view">
      <Panel>
        <div className="flex items-center justify-between mb-3">
          <b className="text-[14px]">پیشرفت کار</b>
          <span className="text-[12px] text-muted">
            {faDigits(props.doneTasks)} از {faDigits(props.totalTasks)} کار تمام‌شده
          </span>
        </div>
        <Bar value={val} className="!h-2.5" />
        <div className="flex items-center gap-3 mt-3">
          <input
            type="range"
            min={0}
            max={100}
            value={val}
            onChange={(e) => saveProgress(Number(e.target.value))}
            className="flex-1 accent-[var(--b-accent)]"
          />
          <b className="tabular-nums text-[14px]">{faDigits(val)}٪</b>
        </div>
        <div className="mt-3 grid grid-cols-3 gap-3 text-center">
          <div>
            <div className="text-[17px] font-bold" style={{ color: 'var(--b-accent)' }}>
              {faDigits(val)}٪
            </div>
            <div className="text-[10.5px] text-faint">فیزیکی</div>
          </div>
          <div>
            <div className="text-[17px] font-bold">
              {faDigits(Math.round((props.doneTasks / (props.totalTasks || 1)) * 100))}٪
            </div>
            <div className="text-[10.5px] text-faint">کارها</div>
          </div>
          <div>
            <div className="text-[17px] font-bold">{faDigits(props.workerCount)}</div>
            <div className="text-[10.5px] text-faint">نیرو</div>
          </div>
        </div>
      </Panel>

      <Panel>
        <b className="text-[14px] block mb-3">خلاصه مالی</b>
        <Row label={t('projects.totalIncome')} value={`${groupDigits(props.income)} تومان`} tone="success" />
        <Row label={t('projects.totalExpense')} value={`${groupDigits(props.expense)} تومان`} tone="danger" />
        <Row label="کل ساعت کارکرد نیروها" value={`${fmtHours(props.totalHours)} ساعت`} />
        <div className="flex items-center justify-between pt-3 mt-2 border-t border-dashed border-line">
          <span className="text-[13px] font-semibold">{t('projects.netProfit')}</span>
          <b className="tabular-nums" style={{ color: props.net >= 0 ? 'var(--b-green)' : 'var(--b-red)' }}>
            {groupDigits(props.net)} تومان
          </b>
        </div>
        <Link to="/workers" className="btn w-full mt-3 text-[12.5px]">
          {t('nav.workers')} →
        </Link>
      </Panel>
    </div>
  )
}

/* ================= دفتر مالی ================= */
function FinanceTab({
  projectId,
  finance,
  contractAmount,
  projectName,
}: {
  projectId: number
  finance: FinanceEntry[]
  contractAmount: number
  projectName?: string
}) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [type, setType] = useState<'income' | 'expense'>('expense')
  const [category, setCategory] = useState('')
  const [amount, setAmount] = useState('')
  const [date, setDate] = useState(todayJalali())
  const [desc, setDesc] = useState('')

  const income = finance.filter((f) => f.type === 'income').reduce((s, f) => s + f.amount, 0)
  const expense = finance.filter((f) => f.type === 'expense').reduce((s, f) => s + f.amount, 0)

  const sorted = [...finance].sort((a, b) => (a.date < b.date ? 1 : -1))

  const byCat = (() => {
    const m = new Map<string, number>()
    finance.filter((f) => f.type === 'expense').forEach((f) => m.set(f.category, (m.get(f.category) ?? 0) + f.amount))
    return [...m.entries()].sort((a, b) => b[1] - a[1])
  })()
  const maxCat = byCat[0]?.[1] ?? 1

  async function submit(e: FormEvent) {
    e.preventDefault()
    const amt = Number(amount)
    if (!amt || amt <= 0 || !category) return
    const entryDate = date || todayJalali()
    const entryId = await db.financeEntries.add({
      projectId,
      type,
      category,
      amount: Math.round(amt),
      date: entryDate,
      description: desc.trim() || undefined,
      createdAt: Date.now(),
    })
    const pname = projectName || '(پروژه)'
    await db.transactions.add({
      type: type === 'income' ? 'income' : 'expense',
      category,
      amount: Math.round(amt),
      date: entryDate,
      fundId: await defaultFundId(),
      note: `${desc.trim() || category} (پروژه: ${pname}) [projEntry:${entryId}]`,
      createdAt: Date.now(),
    })
    setAmount('')
    setDesc('')
    setOpen(false)
  }

  async function remove(id?: number) {
    if (!id) return
    if (!window.confirm(t('projects.deleteConfirm'))) return
    await db.financeEntries.delete(id)
    const tag = `[projEntry:${id}]`
    const all = await db.transactions.toArray()
    const mirrors = all.filter((x) => (x.note ?? '').includes(tag))
    if (mirrors.length > 0) {
      await db.transactions.bulkDelete(mirrors.map((m) => m.id!))
    }
  }

  return (
    <div className="b-view space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <MiniKpi label={t('projects.totalIncome')} value={groupDigits(income)} tone="success" />
        <MiniKpi label={t('projects.totalExpense')} value={groupDigits(expense)} tone="danger" />
        <MiniKpi label={t('projects.netProfit')} value={groupDigits(income - expense)} tone={income - expense >= 0 ? 'success' : 'danger'} />
        <MiniKpi
          label={t('projects.remaining')}
          value={groupDigits(contractAmount - income)}
          tone={contractAmount - income > 0 ? 'info' : 'success'}
          hint={t('projects.remainingHint')}
        />
      </div>

      {!open ? (
        <button className="btn btn-primary" onClick={() => { setOpen(true); setCategory(''); setAmount('') }}>
          + {t('projects.addEntry')}
        </button>
      ) : (
        <form onSubmit={submit} className="card p-4 b-pop">
          <div className="flex items-center justify-between mb-3">
            <b className="text-[14px]">{t('projects.addEntry')}</b>
            <button type="button" className="btn btn-ghost !px-2 !py-1 text-[12px]" onClick={() => setOpen(false)}>✕</button>
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label={t('projects.entryType')}>
              <div className="flex gap-2">
                <button type="button" className={`btn flex-1 ${type === 'income' ? 'btn-primary' : ''}`} onClick={() => { setType('income'); setCategory('') }}>
                  {t('projects.income')}
                </button>
                <button type="button" className={`btn flex-1 ${type === 'expense' ? 'btn-primary' : ''}`} onClick={() => { setType('expense'); setCategory('') }}>
                  {t('projects.expense')}
                </button>
              </div>
            </Field>
            <div className="sm:col-span-2">
              <Field label={t('projects.entryCategory')}>
                <CategoryPicker group={groupOfType(type)} value={category} onChange={setCategory} />
              </Field>
            </div>
            <Field label={t('projects.entryAmount')} hint="تومان">
              <NumberInput value={amount} onChange={(n) => setAmount(n === 0 ? '' : String(n))} placeholder="58000000" required />
            </Field>
            <Field label={t('projects.entryDate')} hint="شمسی: 1404-07-17">
              <TextInput value={date} onChange={(e) => setDate(e.target.value)} dir="ltr" placeholder="1404-07-17" />
            </Field>
            <div className="sm:col-span-2">
              <Field label={t('projects.entryDesc')}>
                <TextInput value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="خرید ۲۰۰ کیسه گچ" />
              </Field>
            </div>
          </div>
          <div className="flex justify-end gap-2 mt-3">
            <button type="button" className="btn" onClick={() => setOpen(false)}>{t('common.cancel')}</button>
            <button type="submit" className="btn btn-primary">{t('common.save')}</button>
          </div>
        </form>
      )}

      <div className="grid lg:grid-cols-[1.6fr_1fr] gap-4 items-start">
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
          <table className="w-full min-w-[480px] text-[12.5px]">
            <thead>
              <tr className="bg-surface-2 border-b border-line text-[11px] text-faint">
                <th className="text-start font-semibold px-3 py-2.5">تاریخ</th>
                <th className="text-start font-semibold px-2 py-2.5">شرح / دسته</th>
                <th className="text-center font-semibold px-2 py-2.5">نوع</th>
                <th className="text-end font-semibold px-3 py-2.5">مبلغ</th>
                <th className="w-10"></th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((f) => (
                <tr key={f.id} className="border-b border-line last:border-0 hover:bg-surface-2">
                  <td className="px-3 py-2.5 text-muted text-[11.5px] whitespace-nowrap" dir="ltr">{f.date}</td>
                  <td className="px-2 py-2.5">
                    <div className="font-medium">{f.description || f.category}</div>
                    <div className="text-[11px] text-faint">{f.category}</div>
                  </td>
                  <td className="px-2 py-2.5 text-center">
                    <Chip tone={f.type === 'income' ? 'success' : 'danger'}>
                      {f.type === 'income' ? t('projects.income') : t('projects.expense')}
                    </Chip>
                  </td>
                  <td className="px-3 py-2.5 text-end tabular-nums font-semibold" dir="ltr" style={{ color: f.type === 'income' ? 'var(--b-green)' : 'var(--b-red)' }}>
                    {f.type === 'income' ? '+' : '−'}{groupDigits(f.amount)}
                  </td>
                  <td className="px-2 py-2.5 text-center">
                    <button className="w-7 h-7 rounded-md border border-line bg-surface text-faint hover:text-[color:var(--b-red)] grid place-items-center text-[11px]" onClick={() => remove(f.id)} title={t('common.delete')}>🗑</button>
                  </td>
                </tr>
              ))}
              {sorted.length === 0 && (
                <tr><td colSpan={5} className="px-4 py-8 text-center text-faint">{t('projects.noEntries')}</td></tr>
              )}
            </tbody>
          </table>
          </div>
        </div>

        <Panel>
          <b className="text-[13.5px] block mb-3">ترکیب هزینه‌ها</b>
          {byCat.length === 0 && <div className="text-[12px] text-faint">هزینه‌ای ثبت نشده</div>}
          {byCat.map(([c, v]) => (
            <div key={c} className="mb-2.5">
              <div className="flex justify-between text-[12px] mb-1">
                <span>{c}</span>
                <span className="tabular-nums text-muted">{groupDigits(v)}</span>
              </div>
              <Bar value={(v / maxCat) * 100} />
            </div>
          ))}
        </Panel>
      </div>
    </div>
  )
}

/* ================= مراحل اجرا ================= */
function StagesTab({ projectId, stages }: { projectId: number; stages: Stage[] }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [title, setTitle] = useState('')

  async function add(e: FormEvent) {
    e.preventDefault()
    if (!title.trim()) return
    const maxOrder = stages.reduce((m, s) => Math.max(m, s.order), 0)
    await db.stages.add({
      projectId,
      title: title.trim(),
      progress: 0,
      status: 'pending',
      order: maxOrder + 1,
    })
    setTitle('')
    setOpen(false)
  }

  async function setStatus(s: Stage, next: Stage['status']) {
    if (!s.id) return
    await db.stages.update(s.id, {
      status: next,
      progress: next === 'done' ? 100 : next === 'pending' ? 0 : s.progress === 100 ? 50 : s.progress,
    })
  }

  async function setProgress(s: Stage, v: number) {
    if (!s.id) return
    await db.stages.update(s.id, {
      progress: v,
      status: v >= 100 ? 'done' : v > 0 ? 'active' : 'pending',
    })
  }

  async function setStageDate(s: Stage, field: 'startDate' | 'endDate', v: string) {
    if (!s.id) return
    await db.stages.update(s.id, field === 'startDate' ? { startDate: v || undefined } : { endDate: v || undefined })
  }

  async function remove(id?: number) {
    if (!id) return
    if (!window.confirm(t('projects.deleteConfirm'))) return
    await db.stages.delete(id)
  }

  return (
    <div className="b-view">
      {!open ? (
        <button className="btn btn-primary mb-4" onClick={() => setOpen(true)}>+ {t('projects.addStage')}</button>
      ) : (
        <form onSubmit={add} className="card p-4 mb-4 b-pop flex gap-2">
          <input autoFocus className="field flex-1" placeholder={t('projects.stageTitle')} value={title} onChange={(e) => setTitle(e.target.value)} />
          <button type="submit" className="btn btn-primary">{t('common.save')}</button>
          <button type="button" className="btn" onClick={() => setOpen(false)}>{t('common.cancel')}</button>
        </form>
      )}

      {stages.length === 0 ? (
        <EmptyState icon="📈" title={t('projects.noStages')} hint="مراحل اجرا مثل فونداسیون، اسکلت، نازک‌کاری…" />
      ) : (
        <div className="card p-4 sm:p-5">
          {stages.map((s, i) => (
            <div key={s.id} className="flex gap-3 relative pb-5 last:pb-0">
              {i < stages.length - 1 && (
                <span className="absolute top-[22px] bottom-0 w-[2px] bg-line" style={{ insetInlineStart: 9 }} />
              )}
              <span
                className={`w-5 h-5 rounded-full border-2 grid place-items-center text-[10px] shrink-0 z-[1] ${
                  s.status === 'done' ? 'text-white border-transparent' : 'bg-surface border-line'
                }`}
                style={s.status === 'done' ? { background: 'var(--b-accent)', borderColor: 'var(--b-accent)' } : s.status === 'active' ? { borderColor: 'var(--b-accent)' } : undefined}
              >
                {s.status === 'done' ? '✓' : ''}
              </span>
              <div className={`flex-1 border border-line rounded-xl p-3 ${s.status === 'active' ? 'bg-[color:var(--b-accent-soft)]' : 'bg-surface-2'}`}>
                <div className="flex flex-wrap items-center gap-2">
                  <b className="text-[13.5px] flex-1">{s.title}</b>
                  <div className="flex gap-1">
                    {(['pending', 'active', 'done'] as Stage['status'][]).map((st) => (
                      <button
                        key={st}
                        onClick={() => setStatus(s, st)}
                        className={`text-[10.5px] px-2 py-0.5 rounded-full border transition-colors ${
                          s.status === st ? 'text-white border-transparent' : 'border-line text-faint hover:text-ink'
                        }`}
                        style={s.status === st ? { background: 'var(--b-accent)' } : undefined}
                      >
                        {st === 'pending' ? 'شروع‌نشده' : st === 'active' ? 'در حال اجرا' : 'تمام‌شده'}
                      </button>
                    ))}
                    <button className="w-7 h-7 rounded-md border border-line bg-surface text-faint hover:text-[color:var(--b-red)] grid place-items-center text-[11px] shrink-0" onClick={() => remove(s.id)}>🗑</button>
                  </div>
                </div>
                {(s.startDate || s.endDate) && (
                  <div className="text-[11px] text-muted mt-1" dir="ltr">{s.startDate || '—'} → {s.endDate || '—'}</div>
                )}
                <div className="flex flex-wrap items-center gap-2 mt-2">
                  <span className="text-[11px] text-muted">شروع:</span>
                  <DatePicker value={s.startDate ?? ''} onChange={(v) => setStageDate(s, 'startDate', v)} placeholder="تاریخ شروع" />
                  <span className="text-[11px] text-muted">پایان:</span>
                  <DatePicker value={s.endDate ?? ''} onChange={(v) => setStageDate(s, 'endDate', v)} placeholder="تاریخ پایان" />
                </div>
                <div className="flex items-center gap-2.5 mt-2">
                  <input type="range" min={0} max={100} value={s.progress} onChange={(e) => setProgress(s, Number(e.target.value))} className="flex-1 accent-[var(--b-accent)]" />
                  <b className="text-[12px] tabular-nums">{faDigits(s.progress)}٪</b>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

/* ================= کارت اختصاصی تصویر قرارداد ================= */
function ContractCard({
  projectId,
  photos,
  onView,
  onRemove,
  busy,
}: {
  projectId: number
  photos: ProjectPhoto[]
  onView: (p: ProjectPhoto) => void
  onRemove: (id?: number) => void
  busy: boolean
}) {
  const { t } = useTranslation()
  const contractRef = useRef<HTMLInputElement>(null)
  const [working, setWorking] = useState(false)

  async function onContractFiles(files: FileList | null) {
    if (!files?.length) return
    setWorking(true)
    try {
      for (const f of Array.from(files)) {
        if (!f.type.startsWith('image/')) continue
        try {
          const dataUrl = await compressImage(f)
          await db.projectPhotos.add({
            projectId,
            category: 'contract',
            dataUrl,
            caption: 'تصویر قرارداد',
            date: todayJalali(),
            createdAt: Date.now(),
          })
        } catch {
          /* ignore */
        }
      }
    } finally {
      setWorking(false)
    }
  }

  return (
    <div className="card p-3.5 mb-4" style={{ borderColor: photos.length ? 'var(--b-accent)' : undefined }}>
      <div className="flex flex-wrap items-center gap-2.5">
        <span className="text-[20px]">📄</span>
        <div className="flex-1 min-w-[140px]">
          <b className="text-[13.5px] block">{t('projects.catContract')}</b>
          <span className="text-[11.5px] text-faint">
            {photos.length > 0 ? `${faDigits(photos.length)} عکس ثبت شده` : 'هنوز تصویری ثبت نشده'}
          </span>
        </div>
        <button className="btn btn-primary !py-1.5 text-[12.5px]" onClick={() => contractRef.current?.click()} disabled={busy || working}>
          {working ? '…' : photos.length > 0 ? '＋ افزودن' : '📷 بارگذاری تصویر قرارداد'}
        </button>
        <input
          ref={contractRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => { onContractFiles(e.target.files); e.target.value = '' }}
        />
      </div>
      {photos.length > 0 && (
        <div className="flex gap-2 mt-3 overflow-x-auto pb-1">
          {photos.map((p) => (
            <div key={p.id} className="relative shrink-0 group cursor-pointer" onClick={() => onView(p)}>
              <img src={p.dataUrl} alt="" className="w-24 h-24 object-cover rounded-lg border border-line" loading="lazy" />
              <button
                className="absolute top-1 end-1 w-7 h-7 rounded-md bg-black/55 text-white text-[11px] opacity-0 touch-visible group-hover:opacity-100 transition-opacity"
                onClick={(e) => { e.stopPropagation(); onRemove(p.id) }}
              >
                🗑
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

/* ================= گالری عکس ================= */
function PhotosTab({ projectId, photos }: { projectId: number; photos: ProjectPhoto[] }) {
  const { t } = useTranslation()
  const [cat, setCat] = useState<ProjectPhoto['category']>('during')
  const [zone, setZone] = useState('')
  const [area, setArea] = useState('')
  const [busy, setBusy] = useState(false)
  const [catFilter, setCatFilter] = useState<'all' | ProjectPhoto['category']>('all')
  const [zoneFilter, setZoneFilter] = useState<string>('all')
  const [viewerId, setViewerId] = useState<number | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const totalKB = photos.reduce((s, p) => s + dataUrlKB(p.dataUrl), 0)
  const zones = useMemo(
    () => [...new Set(photos.map((p) => (p.zone || '').trim()).filter(Boolean))].sort(),
    [photos],
  )
  const groups: { k: ProjectPhoto['category']; label: string }[] = [
    { k: 'before', label: t('projects.catBefore') },
    { k: 'during', label: t('projects.catDuring') },
    { k: 'after', label: t('projects.catAfter') },
    { k: 'contract', label: t('projects.catContract') },
  ]
  const catLabel = (c: ProjectPhoto['category']) => groups.find((g) => g.k === c)?.label ?? c

  async function onFiles(files: FileList | null) {
    if (!files?.length) return
    setBusy(true)
    try {
      const z = zone.trim() || undefined
      for (const f of Array.from(files)) {
        if (!f.type.startsWith('image/')) continue
        const dataUrl = await compressImage(f)
        await db.projectPhotos.add({
          projectId,
          category: cat,
          zone: z,
          area: area.trim() ? Number(area) : undefined,
          dataUrl,
          date: todayJalali(),
          createdAt: Date.now(),
        })
      }
      // عنوان برای عکس‌های بعدی حفظ می‌مونه تا سری‌عکس یک قسمت قاطی نشه
    } finally {
      setBusy(false)
    }
  }

  async function remove(id?: number) {
    if (!id) return
    if (!window.confirm(t('projects.deleteConfirm'))) return
    await db.projectPhotos.delete(id)
    if (viewerId === id) setViewerId(null)
  }

  // اعمال فیلترها
  const filtered = photos.filter(
    (p) =>
      (catFilter === 'all' || p.category === catFilter) &&
      (zoneFilter === 'all' || (p.zone || '').trim() === zoneFilter),
  )
  // گروه‌بندی بر اساس قسمت ساختمان
  const byZone = useMemo(() => {
    const m = new Map<string, ProjectPhoto[]>()
    for (const p of filtered) {
      const z = (p.zone || '').trim()
      if (!m.has(z)) m.set(z, [])
      m.get(z)!.push(p)
    }
    // قسمت‌های دارای عکس اول، «بدون عنوان» آخر
    return [...m.entries()].sort((a, b) => (a[0] === '' ? 1 : 0) - (b[0] === '' ? 1 : 0))
  }, [filtered])

  const viewer = viewerId ? photos.find((p) => p.id === viewerId) ?? null : null

  // متراژ ثبت‌شده برای هر قسمت (بیشترین مقدار بین عکس‌های همان قسمت)
  const zoneArea = (z: string) => {
    const list = photos.filter((p) => (p.zone || '').trim() === z && p.area)
    return list.length ? Math.max(...list.map((p) => p.area ?? 0)) : 0
  }

  return (
    <div className="b-view">
      <ContractCard projectId={projectId} photos={photos.filter((p) => p.category === 'contract')} onView={(p) => setViewerId(p.id!)} onRemove={remove} busy={busy} />
      <div className="card p-3.5 mb-4">
        <div className="flex flex-wrap items-end gap-2.5">
          <label className="block">
            <span className="text-[11px] text-muted block mb-1">دسته</span>
            <select className="field !w-auto !py-1.5" value={cat} onChange={(e) => setCat(e.target.value as never)}>
              {groups.map((g) => (
                <option key={g.k} value={g.k}>{g.label}</option>
              ))}
            </select>
          </label>
          <label className="block flex-1 min-w-[180px]">
            <span className="text-[11px] text-muted block mb-1">{t('projects.zoneLabel')}</span>
            <input
              className="field !py-1.5"
              list="zone-suggestions"
              value={zone}
              onChange={(e) => setZone(e.target.value)}
              placeholder="سرویس بهداشتی، راهرو، کف سالن…"
            />
            <datalist id="zone-suggestions">
              {zones.map((z) => (
                <option key={z} value={z} />
              ))}
            </datalist>
          </label>
          <label className="block w-28">
            <span className="text-[11px] text-muted block mb-1">متراژ (م²)</span>
            <NumberInput
              decimal
              className="!py-1.5"
              value={area}
              onChange={(n) => setArea(n === 0 ? '' : String(n))}
              placeholder="۱۲٫۵"
            />
          </label>
          <button className="btn btn-primary" onClick={() => fileRef.current?.click()} disabled={busy}>
            📷 {busy ? '…' : t('projects.addPhoto')}
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => { onFiles(e.target.files); e.target.value = '' }}
          />
        </div>
        <div className="text-[11px] text-faint mt-2">
          💾 {humanSize(totalKB)} · {t('projects.zoneHint')}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 mb-4">
        <select className="field !w-auto !py-1 !text-[12px]" value={zoneFilter} onChange={(e) => setZoneFilter(e.target.value)}>
          <option value="all">{t('projects.allZones')} ({faDigits(photos.length)})</option>
          {zones.map((z) => (
            <option key={z} value={z}>{z}</option>
          ))}
          <option value="">{t('projects.noZone')}</option>
        </select>
        <div className="flex gap-1 flex-wrap">
          {(['all', 'before', 'during', 'after', 'contract'] as const).map((f) => (
            <button
              key={f}
              onClick={() => setCatFilter(f)}
              className={`text-[11.5px] px-2.5 py-1 rounded-full border transition-colors ${
                catFilter === f ? 'text-white border-transparent' : 'border-line text-muted'
              }`}
              style={catFilter === f ? { background: 'var(--b-accent)' } : undefined}
            >
              {f === 'all' ? t('common.all') : catLabel(f)}
            </button>
          ))}
        </div>
      </div>

      {photos.length === 0 ? (
        <EmptyState icon="🖼️" title={t('projects.noPhotos')} hint="عکس قبل، حین و بعد اجرا رو اینجا نگه دار" />
      ) : byZone.length === 0 ? (
        <EmptyState icon="🔍" title={t('common.empty')} />
      ) : (
        <div className="space-y-5">
          {byZone.map(([z, list]) => (
            <div key={z || '__none'}>
              <div className="text-[13.5px] font-semibold mb-2 flex items-center gap-2">
                <span style={{ color: 'var(--b-accent)' }}>📍</span>
                {z || t('projects.noZone')}
                <span className="text-[11px] text-faint font-normal">· {faDigits(list.length)} عکس</span>
                {zoneArea(z) > 0 && (
                  <span className="chip chip-success !text-[10.5px] !py-0">
                    {faDigits(zoneArea(z))} م²
                  </span>
                )}
              </div>
              <div className="space-y-3">
                {groups.map((g) => {
                  const gl = list.filter((p) => p.category === g.k)
                  if (!gl.length) return null
                  return (
                    <div key={g.k}>
                      <div className="text-[12px] text-muted mb-1.5">
                        {g.label} <span className="text-[10.5px] text-faint">· {faDigits(gl.length)}</span>
                      </div>
                      <PhotoGrid list={gl} onView={(p) => setViewerId(p.id!)} onRemove={remove} showZone={false} />
                    </div>
                  )
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {viewer && (
        <PhotoViewer
          photo={viewer}
          zones={zones}
          catLabel={catLabel}
          onClose={() => setViewerId(null)}
          onRemove={remove}
        />
      )}
    </div>
  )
}

/* دیالوگ نمایش عکس با امکان ویرایش دسته و عنوان قسمت */
function PhotoViewer({
  photo,
  zones,
  catLabel,
  onClose,
  onRemove,
}: {
  photo: ProjectPhoto
  zones: string[]
  catLabel: (c: ProjectPhoto['category']) => string
  onClose: () => void
  onRemove: (id?: number) => void
}) {
  const { t } = useTranslation()
  const [zone, setZone] = useState(photo.zone ?? '')
  const [area, setArea] = useState(photo.area ? String(photo.area) : '')
  const [cat, setCat] = useState(photo.category)
  const [saved, setSaved] = useState(false)

  async function save() {
    if (!photo.id) return
    await db.projectPhotos.update(photo.id, {
      zone: zone.trim() || undefined,
      area: area.trim() ? Number(area) : undefined,
      category: cat,
    })
    setSaved(true)
    setTimeout(() => setSaved(false), 2000)
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/80 grid place-items-center p-4" onClick={onClose}>
      <div className="sheet-mobile max-w-3xl w-full bg-surface rounded-xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
        <img src={photo.dataUrl} alt="" className="w-full max-h-[40dvh] sm:max-h-[60vh] object-contain bg-black" />
        <div className="p-3.5 space-y-2.5">
          <div className="text-[12px] text-muted">
            {photo.date} · {humanSize(dataUrlKB(photo.dataUrl))}
          </div>
          <div className="grid sm:grid-cols-3 gap-2.5">
            <label className="block">
              <span className="text-[11px] text-muted block mb-1">دسته</span>
              <select className="field !py-1.5" value={cat} onChange={(e) => setCat(e.target.value as ProjectPhoto['category'])}>
                {(['before', 'during', 'after', 'contract'] as const).map((c) => (
                  <option key={c} value={c}>{catLabel(c)}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-[11px] text-muted block mb-1">{t('projects.zoneLabel')}</span>
              <input
                className="field !py-1.5"
                list="zone-suggestions-viewer"
                value={zone}
                onChange={(e) => setZone(e.target.value)}
              />
              <datalist id="zone-suggestions-viewer">
                {zones.map((z) => (
                  <option key={z} value={z} />
                ))}
              </datalist>
            </label>
            <label className="block">
              <span className="text-[11px] text-muted block mb-1">متراژ قسمت (م²)</span>
              <NumberInput decimal value={area} onChange={(n) => setArea(n === 0 ? '' : String(n))} placeholder="۱۲٫۵" />
            </label>
          </div>
          <div className="flex items-center gap-2">
            {saved && <span className="text-[12px]" style={{ color: 'var(--b-green)' }}>{t('workers.logSaved')}</span>}
            <span className="flex-1" />
            <button className="btn btn-danger !py-1" onClick={() => onRemove(photo.id)}>🗑 {t('common.delete')}</button>
            <button className="btn btn-primary !py-1" onClick={save}>{t('common.save')}</button>
            <button className="btn !py-1" onClick={onClose}>{t('common.close')}</button>
          </div>
        </div>
      </div>
    </div>
  )
}

function PhotoGrid({ list, onView, onRemove, showZone = true }: { list: ProjectPhoto[]; onView: (p: ProjectPhoto) => void; onRemove: (id?: number) => void; showZone?: boolean }) {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
      {list.map((p) => (
        <div key={p.id} className="card overflow-hidden group cursor-pointer" onClick={() => onView(p)}>
          <div className="relative">
            <img src={p.dataUrl} alt="" className="w-full h-32 object-cover" loading="lazy" />
            <button
              className="absolute top-1.5 end-1.5 w-8 h-8 rounded-lg bg-black/55 text-white text-[12px] opacity-0 touch-visible group-hover:opacity-100 transition-opacity"
              onClick={(e) => { e.stopPropagation(); onRemove(p.id) }}
            >
              🗑
            </button>
          </div>
          <div className="px-2.5 py-1.5 text-[11px] text-muted">
            <div className="flex justify-between" dir="ltr">
              <span>{p.date}</span>
              <span>{humanSize(dataUrlKB(p.dataUrl))}</span>
            </div>
            {showZone && p.zone && <div className="truncate mt-0.5" dir="rtl">📍 {p.zone}</div>}
          </div>
        </div>
      ))}
    </div>
  )
}

/* ================= کارگران پروژه ================= */
function WorkersTab({ workers, attendances, payments }: { projectId: number; workers: Worker[]; attendances: Attendance[]; payments: Payment[] }) {
  const { t } = useTranslation()
  if (!workers.length) {
    return (
      <EmptyState
        icon="👷"
        title={t('workers.noWorkers')}
        hint={t('workers.noWorkersHint')}
        action={<Link to="/workers" className="btn btn-primary">{t('workers.addWorker')} →</Link>}
      />
    )
  }
  return (
    <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 b-view">
      {workers.map((w) => {
        const h = attendances.filter((a) => a.workerId === w.id).reduce((s, a) => s + a.hours, 0)
        const earned = Math.round((h / 8) * w.dailyWage)
        const paid = payments.filter((p) => p.workerId === w.id).reduce((s, p) => s + p.amount, 0)
        const bal = earned - paid
        return (
          <div key={w.id} className="card p-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-[14px] font-semibold">{w.name}</div>
                <div className="text-[12px] text-muted">{w.role}</div>
              </div>
              <Chip>{groupDigits(w.dailyWage)} تومان/روز</Chip>
            </div>
            <div className="grid grid-cols-3 gap-2 mt-3 text-center">
              <div className="bg-surface-2 border border-line rounded-lg py-1.5">
                <div className="text-[14px] font-bold tabular-nums">{fmtHours(h)}</div>
                <div className="text-[10px] text-faint">ساعت</div>
              </div>
              <div className="bg-surface-2 border border-line rounded-lg py-1.5">
                <div className="text-[14px] font-bold tabular-nums" style={{ color: 'var(--b-red)' }}>{tomanShort(earned)}</div>
                <div className="text-[10px] text-faint">مزد</div>
              </div>
              <div className="bg-surface-2 border border-line rounded-lg py-1.5">
                <div className="text-[14px] font-bold tabular-nums" style={{ color: 'var(--b-green)' }}>{tomanShort(paid)}</div>
                <div className="text-[10px] text-faint">پرداختی</div>
              </div>
            </div>
            <div className="mt-2.5 flex justify-center">
              {Math.abs(bal) < 1 ? (
                <Chip tone="success">{t('workers.settled')}</Chip>
              ) : bal > 0 ? (
                <Chip tone="warn">{t('workers.creditor')} {groupDigits(bal)}</Chip>
              ) : (
                <Chip tone="info">{t('workers.debtor')} {groupDigits(Math.abs(bal))}</Chip>
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}

/* ================= کارهای پروژه ================= */
function TasksTab({ tasks }: { tasks: Task[] }) {
  const { t } = useTranslation()
  const roots = tasks.filter((x) => !x.parentId)
  if (!roots.length) {
    return <EmptyState icon="📋" title="کاری برای این پروژه ثبت نشده" hint="از صفحه امروز تسک بساز و به پروژه وصل کن" />
  }
  return (
    <div className="card divide-y divide-[color:var(--b-border)] b-view">
      {roots.map((task) => {
        const subs = tasks.filter((x) => x.parentId === task.id)
        const done = task.status === 'done'
        return (
          <div key={task.id} className="px-4 py-3">
            <div className="flex items-center gap-3">
              <span className={`w-[18px] h-[18px] rounded-md border-[1.5px] grid place-items-center text-[10px] ${done ? 'text-white border-transparent' : 'bg-surface border-line'}`} style={done ? { background: 'var(--b-accent)' } : undefined}>
                {done ? '✓' : ''}
              </span>
              <span className={`flex-1 text-[13.5px] ${done ? 'line-through text-faint' : 'font-medium'}`}>{task.title}</span>
              <Chip tone={task.priority === 0 ? 'danger' : task.priority === 1 ? 'warn' : 'default'}>P{task.priority}</Chip>
              <Chip>{t(`status.${task.status}`)}</Chip>
              {task.dueDate && (
                <span className="text-[11.5px] text-faint">
                  {task.dueDate}
                  {task.dueTime && <span className="tabular-nums" dir="ltr"> · {task.dueTime}</span>}
                </span>
              )}
            </div>
            {subs.length > 0 && (
              <div className="ms-[30px] mt-2 flex flex-wrap gap-1.5">
                {subs.map((s) => (
                  <span key={s.id} className={`chip ${s.status === 'done' ? 'chip-success' : ''}`}>
                    {s.status === 'done' ? '✓ ' : ''}{s.title}
                  </span>
                ))}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

/* ================= ویرایش پروژه ================= */
function EditProject({ projectId, onDone }: { projectId: number; onDone: () => void }) {
  const { t } = useTranslation()
  const project = useLiveQuery(() => db.projects.get(projectId), [projectId])
  const [name, setName] = useState<string | null>(null)
  const [client, setClient] = useState<string | null>(null)
  const [address, setAddress] = useState<string | null>(null)
  const [contract, setContract] = useState<string | null>(null)
  const [status, setStatus] = useState<string | null>(null)

  if (!project) return null
  const proj = project
  const v = {
    name: name ?? proj.name,
    client: client ?? proj.client ?? '',
    address: address ?? proj.address ?? '',
    contract: contract ?? String(proj.contractAmount),
    status: status ?? proj.status,
  }

  async function save(e: FormEvent) {
    e.preventDefault()
    await db.projects.update(projectId, {
      name: v.name.trim() || proj.name,
      client: v.client.trim() || undefined,
      address: v.address.trim() || undefined,
      contractAmount: Number(v.contract) || 0,
      status: v.status as never,
    })
    onDone()
  }

  return (
    <form onSubmit={save} className="card p-4 mb-4 b-pop">
      <div className="grid sm:grid-cols-2 gap-3">
        <Field label="نام پروژه"><TextInput value={v.name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label={t('projects.client')}><TextInput value={v.client} onChange={(e) => setClient(e.target.value)} /></Field>
        <Field label={t('projects.address')}><TextInput value={v.address} onChange={(e) => setAddress(e.target.value)} /></Field>
        <Field label={t('projects.contract')} hint="تومان">
          <NumberInput value={v.contract} onChange={(n) => setContract(n === 0 ? '' : String(n))} />
        </Field>
        <Field label={t('projects.status')}>
          <select className="field" value={v.status} onChange={(e) => setStatus(e.target.value)}>
            <option value="active">{t('projectStatus.active')}</option>
            <option value="waiting">{t('projectStatus.waiting')}</option>
            <option value="paused">{t('projectStatus.paused')}</option>
            <option value="done">{t('projectStatus.done')}</option>
          </select>
        </Field>
      </div>
      <div className="flex justify-end gap-2 mt-3">
        <button type="button" className="btn" onClick={onDone}>{t('common.cancel')}</button>
        <button type="submit" className="btn btn-primary">{t('common.save')}</button>
      </div>
    </form>
  )
}

/* ================= قطعات ================= */
function Kpi({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: 'success' | 'danger' | 'info' }) {
  const colors = { success: 'var(--b-green)', danger: 'var(--b-red)', info: 'var(--b-blue)' }
  return (
    <div className="card p-3.5">
      <div className="text-[11.5px] text-muted">{label}</div>
      <div className="text-[19px] font-bold mt-0.5 leading-tight" style={{ color: tone ? colors[tone] : undefined }}>{value}</div>
      {sub && <div className="text-[10.5px] text-faint mt-0.5">{sub}</div>}
    </div>
  )
}

function MiniKpi({ label, value, tone, hint }: { label: string; value: string; tone?: 'success' | 'danger' | 'info'; hint?: string }) {
  const colors = { success: 'var(--b-green)', danger: 'var(--b-red)', info: 'var(--b-blue)' }
  return (
    <div className="card p-3.5 text-center">
      <div className="text-[11.5px] text-muted">{label}</div>
      <div className="text-[17px] font-bold tabular-nums mt-0.5" dir="ltr" style={{ color: tone ? colors[tone] : undefined }}>{value}</div>
      <div className="text-[10px] text-faint">{hint ?? 'تومان'}</div>
    </div>
  )
}

function Row({ label, value, tone }: { label: string; value: string; tone?: 'success' | 'danger' }) {
  const colors = { success: 'var(--b-green)', danger: 'var(--b-red)' }
  return (
    <div className="flex items-center justify-between py-1.5">
      <span className="text-[12.5px] text-muted">{label}</span>
      <span className="text-[13px] font-semibold tabular-nums" style={{ color: tone ? colors[tone] : undefined }}>{value}</span>
    </div>
  )
}
