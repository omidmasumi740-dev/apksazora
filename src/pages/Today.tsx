import { useRef, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, type Task, type Priority, type TaskStatus } from '../db/schema'
import { useAuth } from '../auth/AuthProvider'
import { useSettings } from '../store/settings'
import {
  todayJalali,
  daysUntil,
  toJalali,
  formatJalali,
  addDays,
  monthDays,
  startOfMonth,
  startOfWeek,
  addMonths,
  weekdayOf,
  FA_MONTHS,
} from '../lib/jalali'
import { quoteOfDay } from '../lib/quotes'
import { faDigits } from '../lib/format'
import { EmptyState, Bar } from '../ui/components'
import { WeekStrip } from '../ui/weekStrip'
import { BottomSheet } from '../ui/sheet'
import { DatePicker } from '../ui/datepicker'
import { toast } from '../ui/toast'

const PRIO_TONE = ['chip-danger', 'chip-warn', 'chip-info', ''] as const
/** برچسب فارسی اولویت‌ها — جواب سوال P1/P2 */
export const PRIO_FA = ['فوری', 'مهم', 'معمولی', 'کم'] as const

export function prioLabel(p: Priority): string {
  return `${PRIO_FA[p]} P${p}`
}

function CloudSyncCard() {
  const { t } = useTranslation()
  const auth = useAuth()
  const nav = useNavigate()
  if (auth.status === 'cloud') return null
  return (
    <button
      type="button"
      onClick={() => nav('/settings/account')}
      className="card mb-4 flex w-full items-center gap-2.5 px-3.5 py-3 text-start"
    >
      <span
        className="grid h-9 w-9 shrink-0 place-items-center rounded-xl text-[17px]"
        style={{ background: 'var(--b-accent-soft)', color: 'var(--b-accent)' }}
      >
        ☁️
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[13.5px] font-bold">{t('today.cloudIntroTitle')}</span>
        <span className="mt-0.5 block text-[11.5px] leading-5 text-muted">{t('today.cloudIntroText')}</span>
      </span>
      <span
        className="shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold"
        style={{ background: 'var(--b-accent-soft)', color: 'var(--b-accent)' }}
      >
        {t('today.cloudIntroCta')}
      </span>
    </button>
  )
}

export default function TodayPage() {
  const { t } = useTranslation()
  const [draft, setDraft] = useState('')
  const [prio, setPrio] = useState<Priority>(2)
  const [dueDate, setDueDate] = useState(todayJalali())
  const [dueTime, setDueTime] = useState('')
  const [saving, setSaving] = useState(false)
  const [expanded, setExpanded] = useState<number | null>(null)
  const [addingSub, setAddingSub] = useState<number | null>(null)
  const [subDraft, setSubDraft] = useState('')
  const [helpOpen, setHelpOpen] = useState(false)
  const [monthOpen, setMonthOpen] = useState(false)
  const quickRef = useRef<HTMLInputElement>(null)

  const today = todayJalali()

  const tasks = useLiveQuery(async () => {
    const all = await db.tasks.orderBy('order').toArray()
    return all
  }, [], [] as Task[])

  /** کارهای روز: سررسید امروز یا عقب‌افتاده یا بدون تاریخ (در جریان) */
  const roots = tasks.filter((x) => !x.parentId)
  const open = roots.filter((x) => x.status !== 'done')
  const todayList: Task[] = []
  const restList: Task[] = []
  for (const task of open) {
    if (!task.dueDate) restList.push(task)
    else if (task.dueDate <= today) todayList.push(task)
    else restList.push(task)
  }
  const byPrio = (a: Task, b: Task) => a.priority - b.priority || a.order - b.order
  todayList.sort(byPrio)
  restList.sort(byPrio)
  const doneToday = roots.filter(
    (x) => x.status === 'done' && x.completedAt && sameDay(new Date(x.completedAt), today),
  )
  const todayTasks = todayList
  const restTasks = [...restList, ...doneToday]

  const allVisible = [...todayTasks, ...restTasks]
  const doneCount = allVisible.filter((x) => x.status === 'done').length
  const totalCount = allVisible.length
  const pct = totalCount ? Math.round((doneCount / totalCount) * 100) : 0

  const hour = new Date().getHours()
  const greetingKey = hour < 12 ? 'today.greeting' : hour < 17 ? 'today.greetingAfternoon' : 'today.greetingEvening'
  const userName = useSettings((s) => s.userName).trim()
  const greeting = userName ? `${t(greetingKey)} ${userName}` : t(greetingKey)
  const quote = quoteOfDay(today)

  /* تسک‌های آینده — همان لیست‌های صفحهٔ ورودی، این‌جا زیر نوار هفته */
  const tomorrow = addDays(today, 1)
  const weekEnd = addDays(today, 7)
  const monthEnd = addDays(today, 30)
  const byDue = (a: Task, b: Task) =>
    (a.dueDate! < b.dueDate! ? -1 : a.dueDate! > b.dueDate! ? 1 : 0) || a.priority - b.priority
  const weekUpcoming = open
    .filter((x) => x.dueDate && x.dueDate >= tomorrow && x.dueDate <= weekEnd)
    .sort(byDue)
  const monthUpcoming = open
    .filter((x) => x.dueDate && x.dueDate > weekEnd && x.dueDate <= monthEnd)
    .sort(byDue)

  const projects = useLiveQuery(() => db.projects.toArray(), [], [])
  const projectName = (id?: number | null) => projects.find((p) => p.id === id)?.name

  /* نقطهٔ نوار هفته: سررسید کارهای باز + تاریخ انجام کارهای انجام‌شده */
  const markedDays = new Set(
    roots
      .map((x) =>
        x.status === 'done' ? (x.completedAt ? toJalali(new Date(x.completedAt)) : null) : x.dueDate,
      )
      .filter((d): d is string => !!d),
  )

  async function addTask(e: FormEvent) {
    e.preventDefault()
    const title = draft.trim()
    if (!title || saving) return
    setSaving(true)
    try {
      await db.tasks.add({
        title,
        notes: '',
        projectId: null,
        parentId: null,
        status: 'todo',
        priority: prio,
        dueDate,
        dueTime: dueTime || null,
        tags: [],
        order: Date.now(),
        createdAt: Date.now(),
        completedAt: null,
      })
      setDraft('')
      setDueDate(todayJalali())
      setDueTime('')
    } catch {
      toast(t('quickAdd.errSave'))
    } finally {
      setSaving(false)
    }
  }

  async function addSubtask(parentId: number, e: FormEvent) {
    e.preventDefault()
    const title = subDraft.trim()
    if (!title) return
    await db.tasks.add({
      title,
      notes: '',
      projectId: null,
      parentId,
      status: 'todo',
      priority: 2,
      dueDate: null,
      tags: [],
      order: Date.now(),
      createdAt: Date.now(),
      completedAt: null,
    })
    setSubDraft('')
    setAddingSub(null)
  }

  async function toggle(task: Task) {
    if (!task.id) return
    const done = task.status === 'done'
    await db.tasks.update(task.id, {
      status: done ? 'todo' : 'done',
      completedAt: done ? null : Date.now(),
    })
    if (!done) {
      const subs = await db.tasks.where('parentId').equals(task.id).toArray()
      await Promise.all(
        subs.map((s) => s.id && db.tasks.update(s.id, { status: 'done', completedAt: Date.now() })),
      )
    }
  }

  async function cycleStatus(task: Task) {
    if (!task.id) return
    const order: TaskStatus[] = ['todo', 'doing', 'waiting', 'done']
    const next = order[(order.indexOf(task.status) + 1) % order.length]!
    await db.tasks.update(task.id, {
      status: next,
      completedAt: next === 'done' ? Date.now() : null,
    })
  }

  async function remove(id?: number) {
    if (!id) return
    if (!window.confirm('این تسک حذف بشه؟')) return
    const subs = await db.tasks.where('parentId').equals(id).toArray()
    await db.tasks.bulkDelete([...subs.map((s) => s.id!), id])
  }

  async function removeUpcoming(id?: number) {
    if (!id) return
    if (!window.confirm('این تسک حذف بشه؟')) return
    const subs = await db.tasks.where('parentId').equals(id).toArray()
    await db.tasks.bulkDelete([...subs.map((s) => s.id!), id])
  }

  return (
    <div className="b-view mx-auto max-w-3xl">
      {/* سلام + تاریخ در یک خط */}
      <div className="mb-3 flex items-start gap-2">
        <h1 className="min-w-0 flex-1 truncate text-[19px] font-bold leading-snug tracking-tight">
          {greeting}
          <span className="font-medium text-muted">
            {' '}
            · {weekdayOf(today)} {faDigits(formatJalali(today))}
          </span>
        </h1>
        <button
          type="button"
          onClick={() => setHelpOpen(true)}
          aria-label={t('today.priorityHelp')}
          className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-line bg-surface text-[15px] font-bold text-muted"
        >
          ؟
        </button>
      </div>
      <p className="mb-4 truncate text-[13px] text-faint">
        ✨ {quote.text} — {quote.author}
      </p>

      <CloudSyncCard />

      {/* پیشرفت امروز */}
      <div className="mb-4 flex items-center gap-3">
        <Bar value={pct} className="flex-1" />
        <span className="whitespace-nowrap text-[13px] tabular-nums text-muted">
          {t('today.progress', {
            done: faDigits(doneCount),
            total: faDigits(totalCount),
            pct: faDigits(pct),
          })}
        </span>
      </div>

      {/* افزودن سریع */}
      <form
        onSubmit={addTask}
        className="mb-4 flex flex-col gap-2.5 rounded-2xl border border-dashed border-line bg-surface px-3 py-3 transition-colors focus-within:border-accent"
      >
        <div className="flex items-center gap-2">
          <span
            className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-[16px] font-semibold"
            style={{ background: 'var(--b-accent-soft)', color: 'var(--b-accent)' }}
          >
            +
          </span>
          <input
            ref={quickRef}
            className="min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-faint"
            placeholder={t('today.quickAdd')}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
          <select
            className="field !w-auto !min-h-[40px] !py-1 !ps-2 !pe-7 !text-[12px]"
            value={prio}
            onChange={(e) => setPrio(Number(e.target.value) as Priority)}
            title={t('quickAdd.priority')}
            aria-label={t('quickAdd.priority')}
          >
            <option value={0}>{t('quickAdd.p0')}</option>
            <option value={1}>{t('quickAdd.p1')}</option>
            <option value={2}>{t('quickAdd.p2')}</option>
            <option value={3}>{t('quickAdd.p3')}</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <DatePicker value={dueDate} onChange={setDueDate} />
          <label className="flex min-h-[42px] min-w-0 flex-1 items-center gap-2 rounded-xl border border-line bg-surface px-2.5">
            <span className="whitespace-nowrap text-[12px] text-muted">{t('quickAdd.dueTime')}</span>
            <input
              type="time"
              value={dueTime}
              onChange={(e) => setDueTime(e.target.value)}
              className="min-w-0 flex-1 bg-transparent text-[14px] outline-none"
              dir="ltr"
              aria-label={t('quickAdd.dueTime')}
            />
          </label>
        </div>

        <button
          type="submit"
          className="btn btn-primary w-full !min-h-[44px]"
          disabled={saving || !draft.trim()}
        >
          {t('quickAdd.confirmTask')}
        </button>
      </form>

      {todayTasks.length > 0 && (
        <TaskGroup
          title={t('today.important')}
          color="var(--b-red)"
          tasks={todayTasks}
          expanded={expanded}
          setExpanded={setExpanded}
          onToggle={toggle}
          onCycleStatus={cycleStatus}
          onRemove={remove}
          addingSub={addingSub}
          setAddingSub={setAddingSub}
          subDraft={subDraft}
          setSubDraft={setSubDraft}
          onAddSub={addSubtask}
          today={today}
        />
      )}

      {restTasks.length > 0 && (
        <TaskGroup
          title={t('today.restOfDay')}
          color="var(--b-blue)"
          tasks={restTasks}
          expanded={expanded}
          setExpanded={setExpanded}
          onToggle={toggle}
          onCycleStatus={cycleStatus}
          onRemove={remove}
          addingSub={addingSub}
          setAddingSub={setAddingSub}
          subDraft={subDraft}
          setSubDraft={setSubDraft}
          onAddSub={addSubtask}
          today={today}
        />
      )}

      {allVisible.length === 0 && (
        <EmptyState
          icon="🌤️"
          title={t('today.noTasks')}
          action={
            <button className="btn btn-primary" onClick={() => quickRef.current?.focus()}>
              + {t('today.addFirst')}
            </button>
          }
        />
      )}

      {/* نوار هفته */}
      <div className="mt-6">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-[14.5px] font-semibold">{t('today.weekLabel')}</h2>
          <button
            type="button"
            onClick={() => setMonthOpen(true)}
            className="rounded-full border border-line px-3 py-1.5 text-[12.5px] font-medium text-muted hover:text-ink"
          >
            {t('today.monthView')}
          </button>
        </div>
        <WeekStrip selected={today} hasItems={(d) => markedDays.has(d)} />
      </div>

      {/* هفته آینده */}
      <h2 className="mb-2 mt-6 text-[15px] font-bold">
        {t('today.nextWeek')}{' '}
        <span className="text-[12px] font-normal text-faint">
          · {t('today.items', { n: faDigits(weekUpcoming.length) })}
        </span>
      </h2>
      {weekUpcoming.length === 0 ? (
        <p className="mb-5 text-[13px] text-faint">{t('today.nextWeekEmpty')}</p>
      ) : (
        <div className="mb-5 card overflow-hidden">
          {[1, 2, 3, 4, 5, 6, 7].map((i) => {
            const d = addDays(today, i)
            const rows = weekUpcoming.filter((x) => x.dueDate === d)
            if (rows.length === 0) return null
            return (
              <div key={d}>
                <div className="border-b border-line bg-surface-2/60 px-4 py-1.5 text-[12px] font-semibold text-muted">
                  {weekdayOf(d)} · {faDigits(formatJalali(d, false))}
                </div>
                {rows.map((x) => (
                  <FutureRow
                    key={x.id}
                    title={x.title}
                    due={x.dueDate!}
                    priority={x.priority}
                    project={projectName(x.projectId)}
                    onRemove={() => removeUpcoming(x.id)}
                  />
                ))}
              </div>
            )
          })}
        </div>
      )}

      {/* ماه آینده */}
      <h2 className="mb-2 text-[15px] font-bold">
        {t('today.nextMonth')}{' '}
        <span className="text-[12px] font-normal text-faint">
          · {t('today.items', { n: faDigits(monthUpcoming.length) })}
        </span>
      </h2>
      {monthUpcoming.length === 0 ? (
        <p className="text-[13px] text-faint">{t('today.nextMonthEmpty')}</p>
      ) : (
        <div className="card overflow-hidden">
          {monthUpcoming.map((x) => (
            <FutureRow
              key={x.id}
              title={x.title}
              due={x.dueDate!}
              priority={x.priority}
              project={projectName(x.projectId)}
              onRemove={() => removeUpcoming(x.id)}
            />
          ))}
        </div>
      )}

      {/* راهنمای اولویت‌ها — جای کارت بزرگ قبلی */}
      <BottomSheet
        open={helpOpen}
        onClose={() => setHelpOpen(false)}
        title={t('today.priorityHelp')}
      >
        <div className="flex flex-col gap-2 pb-2">
          <HelpRow tone="chip-danger" label={PRIO_FA[0] + ' P0'} text={t('today.p0Hint')} />
          <HelpRow tone="chip-warn" label={PRIO_FA[1] + ' P1'} text={t('today.p1Hint')} />
          <HelpRow tone="chip-info" label={PRIO_FA[2] + ' P2'} text={t('today.p2Hint')} />
          <HelpRow tone="" label={PRIO_FA[3] + ' P3'} text={t('today.p3Hint')} />
          <p className="mt-1 text-[13px] leading-relaxed text-muted">{t('today.priorityHelpHint')}</p>
          <div className="mt-3 text-[13px] font-semibold text-muted">{t('today.statusLegend')}</div>
          <div className="flex flex-wrap gap-2">
            <span className="chip">◐ {t('status.doing')}</span>
            <span className="chip">○ {t('status.todo')}</span>
            <span className="chip">⏸ {t('status.waiting')}</span>
            <span className="chip">✓ {t('status.done')}</span>
          </div>
        </div>
      </BottomSheet>

      {/* تقویم تسک‌ها — هفته/ماه، شامل کارهای انجام‌شده */}
      <BottomSheet
        open={monthOpen}
        onClose={() => setMonthOpen(false)}
        title="📅 تقویم تسک‌ها"
      >
        <MonthGrid tasks={tasks} today={today} />
      </BottomSheet>
    </div>
  )
}

function HelpRow({ tone, label, text }: { tone: string; label: string; text: string }) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-line bg-surface-2 px-3 py-2.5">
      <span className={`chip ${tone}`}>{label}</span>
      <span className="text-[14px] text-ink">{text}</span>
    </div>
  )
}

/* ---------- تقویم تسک‌ها (هفته/ماه) — شامل کارهای انجام‌شده ---------- */
const CAL_PRIO_COLOR = ['var(--b-red)', 'var(--b-orange)', 'var(--b-accent)', 'var(--b-muted)'] as const

function MonthGrid({ tasks, today }: { tasks: Task[]; today: string }) {
  const [mode, setMode] = useState<'week' | 'month'>('week')
  const [cursor, setCursor] = useState(today)

  /* کار انجام‌شده روی «تاریخ انجام» و بقیه روی «سررسید» قرار می‌گیرد */
  const byDate = new Map<string, Task[]>()
  const put = (date: string | null | undefined, x: Task) => {
    if (!date) return
    if (!byDate.has(date)) byDate.set(date, [])
    byDate.get(date)!.push(x)
  }
  for (const x of tasks) {
    if (x.parentId) continue
    if (x.status === 'done') put(x.completedAt ? toJalali(new Date(x.completedAt)) : x.dueDate, x)
    else if (x.dueDate) put(x.dueDate, x)
  }
  for (const list of byDate.values())
    list.sort((a, b) => (a.status === 'done' ? 1 : 0) - (b.status === 'done' ? 1 : 0) || a.priority - b.priority)

  const chip = (x: Task) => (
    <span
      key={x.id}
      className={`flex items-center gap-1 truncate rounded-md border border-line bg-surface-2 px-1.5 py-1 text-[11px] leading-tight ${
        x.status === 'done' ? 'text-faint line-through' : ''
      }`}
      title={`${x.title}${x.status === 'done' ? ' ✓ انجام‌شده' : ''}`}
    >
      <span
        className="h-1.5 w-1.5 shrink-0 rounded-full"
        style={{ background: x.status === 'done' ? 'var(--b-green)' : CAL_PRIO_COLOR[x.priority] }}
      />
      <span className="truncate">{x.title}</span>
    </span>
  )

  const [cy, cm] = cursor.split('-').map(Number)
  const weekStart = startOfWeek(cursor)
  const weekList = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i))
  const monthList = monthDays(cursor)
  const shownCount = (mode === 'week' ? weekList : monthList).reduce(
    (n, d) => n + (byDate.get(d)?.length ?? 0),
    0,
  )
  const nav = (dir: -1 | 1) => setCursor(mode === 'week' ? addDays(cursor, dir * 7) : addMonths(cursor, dir))

  return (
    <div className="pb-2">
      <div className="mb-2 flex items-center justify-between gap-1">
        <button className="btn btn-ghost !px-2 !py-1 text-[13px]" onClick={() => nav(-1)} title="قبلی">
          ›
        </button>
        <div className="min-w-0 flex-1 text-center">
          <div className="text-[13.5px] font-semibold">
            {mode === 'month'
              ? `${FA_MONTHS[cm! - 1]} ${faDigits(cy!)}`
              : `${faDigits(formatJalali(weekStart, false))} تا ${faDigits(formatJalali(weekList[6]!, false))}`}
          </div>
          <div className="text-[11px] text-faint">{faDigits(shownCount)} مورد</div>
        </div>
        <button className="btn btn-ghost !px-2 !py-1 text-[13px]" onClick={() => nav(1)} title="بعدی">
          ‹
        </button>
      </div>

      <div className="mb-2 flex items-center justify-center gap-1.5">
        <button
          className={`btn !py-1 !px-3 text-[12px] ${mode === 'week' ? 'btn-primary' : ''}`}
          onClick={() => setMode('week')}
        >
          هفته
        </button>
        <button
          className={`btn !py-1 !px-3 text-[12px] ${mode === 'month' ? 'btn-primary' : ''}`}
          onClick={() => setMode('month')}
        >
          ماه
        </button>
        <button className="btn btn-ghost !py-1 !px-2 text-[11.5px]" onClick={() => setCursor(today)}>
          امروز
        </button>
      </div>

      {mode === 'week' ? (
        <div className="overflow-hidden rounded-xl border border-line">
          {weekList.map((d) => {
            const list = byDate.get(d) ?? []
            const isToday = d === today
            return (
              <div
                key={d}
                className={`border-b border-line p-2 last:border-0 ${
                  isToday ? 'bg-[color:var(--b-accent-soft)]' : ''
                }`}
              >
                <div className="mb-1 flex items-center gap-2 text-[11.5px] font-semibold">
                  <span className="w-14 shrink-0">{weekdayOf(d)}</span>
                  <span className="font-normal tabular-nums text-faint">{faDigits(formatJalali(d, false))}</span>
                </div>
                <div className="flex flex-col gap-1">
                  {list.map(chip)}
                  {list.length === 0 && <span className="text-[10.5px] text-faint">—</span>}
                </div>
              </div>
            )
          })}
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-line">
          <div className="grid grid-cols-7 border-b border-line bg-surface-2">
            {['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج'].map((d) => (
              <div key={d} className="py-1.5 text-center text-[11.5px] font-semibold text-muted">
                {d}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7">
            {Array.from({ length: monthLeadingBlanks(cursor) }).map((_, i) => (
              <div key={`e${i}`} className="min-h-[86px] border-b border-e border-line bg-surface-2/40" />
            ))}
            {monthList.map((d) => {
              const list = byDate.get(d) ?? []
              const isToday = d === today
              return (
                <div
                  key={d}
                  className={`min-h-[86px] border-b border-e border-line p-1 ${
                    isToday ? 'bg-[color:var(--b-accent-soft)]' : ''
                  }`}
                >
                  <div
                    className="mb-1 text-[11px] tabular-nums text-muted"
                    style={isToday ? { color: 'var(--b-accent)', fontWeight: 700 } : undefined}
                  >
                    {faDigits(Number(d.split('-')[2]))}
                  </div>
                  <div className="flex flex-col gap-1">
                    {list.slice(0, 3).map(chip)}
                    {list.length > 3 && (
                      <span className="text-[10px] text-faint">+{faDigits(list.length - 3)} مورد دیگر</span>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}

function monthLeadingBlanks(monthCursor: string): number {
  const first = startOfMonth(monthCursor)
  const wd = weekdayOf(first)
  const map: Record<string, number> = {
    شنبه: 0,
    یکشنبه: 1,
    دوشنبه: 2,
    'سه‌شنبه': 3,
    چهارشنبه: 4,
    پنجشنبه: 5,
    جمعه: 6,
  }
  return map[wd] ?? 0
}

function FutureRow({
  title,
  due,
  priority,
  project,
  onRemove,
}: {
  title: string
  due: string
  priority: Priority
  project?: string
  onRemove: () => void
}) {
  return (
    <div className="flex min-h-[52px] items-center gap-2.5 border-b border-line px-4 py-2.5 last:border-0 transition-colors hover:bg-surface-2">
      <span className="min-w-0 flex-1 truncate text-[15px] font-medium">{title}</span>
      <span className={`chip ${PRIO_TONE[priority]}`}>{PRIO_FA[priority]}</span>
      {project && <span className="chip chip-info hidden sm:inline-flex">{project.slice(0, 22)}</span>}
      <span className="chip whitespace-nowrap">
        {faDigits(formatJalali(due, false))} · {weekdayOf(due)}
      </span>
      <button
        type="button"
        className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-line bg-surface text-[12px] text-faint hover:text-[color:var(--b-red)]"
        onClick={onRemove}
        title="حذف"
      >
        🗑
      </button>
    </div>
  )
}

function TaskGroup(props: {
  title: string
  color: string
  tasks: Task[]
  expanded: number | null
  setExpanded: (v: number | null) => void
  onToggle: (t: Task) => void
  onCycleStatus: (t: Task) => void
  onRemove: (id?: number) => void
  addingSub: number | null
  setAddingSub: (v: number | null) => void
  subDraft: string
  setSubDraft: (v: string) => void
  onAddSub: (parentId: number, e: FormEvent) => void
  today: string
}) {
  const { t } = useTranslation()
  const { tasks } = props
  const [shown, setShown] = useState(120)
  const visibleTasks = tasks.length > shown ? tasks.slice(0, shown) : tasks

  const subs = useLiveQuery(
    async () => {
      const ids = visibleTasks.map((x) => x.id!).filter(Boolean)
      if (!ids.length) return [] as Task[]
      const all = await db.tasks.where('parentId').anyOf(ids).toArray()
      return all
    },
    [visibleTasks.map((x) => x.id).join(',')],
    [] as Task[],
  )

  const projects = useLiveQuery(() => db.projects.toArray(), [], [])

  return (
    <div className="mb-4 card overflow-hidden">
      <div className="flex items-center gap-2.5 border-b border-line px-4 py-3">
        <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: props.color }} />
        <span className="text-[14px] font-semibold">{props.title}</span>
        <span className="text-[12px] text-faint">· {faDigits(tasks.length)}</span>
      </div>

      {visibleTasks.map((task) => {
        const isDone = task.status === 'done'
        const open = props.expanded === task.id
        const mySubs = (subs ?? []).filter((s) => s.parentId === task.id)
        const project = projects.find((p) => p.id === task.projectId)
        const overdue = task.dueDate && !isDone && daysUntil(task.dueDate) < 0 && task.dueDate <= props.today

        return (
          <div
            key={task.id}
            className={`border-b border-line transition-colors last:border-0 hover:bg-surface-2 ${
              isDone ? 'opacity-70' : ''
            }`}
          >
            <div className="flex items-start gap-3 px-4 py-3.5">
              <button
                onClick={() => props.onToggle(task)}
                aria-label="toggle"
                className={`mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-lg border-[1.5px] text-[12px] transition-colors ${
                  isDone ? 'border-transparent text-white' : 'border-line bg-surface hover:border-accent'
                }`}
                style={isDone ? { background: 'var(--b-accent)' } : undefined}
              >
                {isDone ? '✓' : ''}
              </button>

              <div className="min-w-0 flex-1">
                <div
                  className={`cursor-pointer text-[16px] font-medium leading-snug ${
                    isDone ? 'text-faint line-through' : ''
                  }`}
                  onClick={() => props.setExpanded(open ? null : (task.id ?? null))}
                >
                  {task.title}
                </div>

                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  <span className={`chip ${PRIO_TONE[task.priority]}`}>{prioLabel(task.priority)}</span>

                  <button onClick={() => props.onCycleStatus(task)} className="cursor-pointer" title={t('task.status')}>
                    <span className="chip">
                      {task.status === 'doing'
                        ? '◐'
                        : task.status === 'waiting'
                          ? '⏸'
                          : task.status === 'done'
                            ? '✓'
                            : '○'}{' '}
                      {t(`status.${task.status}`)}
                    </span>
                  </button>

                  {task.dueDate && (
                    <span
                      className={`chip ${
                        overdue ? 'chip-danger' : task.dueDate === props.today ? 'chip-accent' : ''
                      }`}
                    >
                      {task.dueDate === props.today ? t('today.dueToday') : fmtDue(task.dueDate, props.today)}
                      {task.dueTime && (
                        <>
                          {' · '}
                          <span className="tabular-nums" dir="ltr">{faDigits(task.dueTime)}</span>
                        </>
                      )}
                    </span>
                  )}

                  {project && <span className="chip chip-info">{project.name.slice(0, 22)}</span>}

                  {task.tags.map((tag) => (
                    <span key={tag} className="chip">
                      #{tag}
                    </span>
                  ))}

                  {mySubs.length > 0 && (
                    <span className="chip !text-[11px]">
                      {t('task.subtasks')} {faDigits(mySubs.filter((s) => s.status === 'done').length)}/
                      {faDigits(mySubs.length)}
                    </span>
                  )}
                </div>

                {open && (
                  <div className="mt-2.5 flex flex-col gap-1.5 border-s-2 border-line ps-4">
                    {mySubs.map((sub) => (
                      <div key={sub.id} className="flex items-center gap-2 text-[14px] text-muted">
                        <button
                          onClick={() => sub.id && props.onToggle(sub)}
                          className={`grid h-5 w-5 shrink-0 place-items-center rounded-[6px] border-[1.5px] text-[10px] ${
                            sub.status === 'done' ? 'border-transparent text-white' : 'border-line bg-surface'
                          }`}
                          style={sub.status === 'done' ? { background: 'var(--b-accent)' } : undefined}
                        >
                          {sub.status === 'done' ? '✓' : ''}
                        </button>
                        <span className={sub.status === 'done' ? 'text-faint line-through' : ''}>{sub.title}</span>
                      </div>
                    ))}

                    {props.addingSub === task.id ? (
                      <form onSubmit={(e) => task.id && props.onAddSub(task.id, e)} className="mt-1">
                        <input
                          autoFocus
                          className="field !py-1.5 !text-[14px]"
                          placeholder={t('task.addSubtask')}
                          value={props.subDraft}
                          onChange={(e) => props.setSubDraft(e.target.value)}
                          onBlur={() => props.setAddingSub(null)}
                        />
                      </form>
                    ) : (
                      <button
                        className="text-start text-[13px] text-faint transition-colors hover:text-accent"
                        onClick={() => {
                          props.setAddingSub(task.id ?? null)
                          props.setSubDraft('')
                        }}
                      >
                        + {t('task.addSubtask')}
                      </button>
                    )}
                  </div>
                )}
              </div>

              <button
                className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-line bg-surface text-[12px] text-faint hover:text-[color:var(--b-red)]"
                onClick={() => props.onRemove(task.id)}
                title={t('task.delete')}
              >
                🗑
              </button>
            </div>
          </div>
        )
      })}

      {tasks.length > visibleTasks.length && (
        <div className="border-t border-line p-3 text-center">
          <button
            type="button"
            className="btn w-full !min-h-[44px]"
            onClick={() => setShown((n) => n + 300)}
          >
            {t('today.showMore', { n: faDigits(tasks.length - visibleTasks.length) })}
          </button>
        </div>
      )}
    </div>
  )
}

function fmtDue(due: string, today: string): string {
  const d = daysUntil(due)
  if (d === 0) return 'امروز'
  if (d === 1) return 'فردا'
  if (d === -1) return 'دیروز'
  if (d < 0) return faDigits(Math.abs(d)) + ' روز پیش'
  if (d <= 7) return faDigits(d) + ' روز دیگر'
  const [, m, day] = due.split('-')
  return faDigits(Number(day)) + '/' + faDigits(Number(m))
}

function sameDay(d: Date, jalali: string): boolean {
  return toJalali(d) === jalali
}
