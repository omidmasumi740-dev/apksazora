import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, defaultFundId, type Priority, type Transaction } from '../db/schema'
import { addDays, todayJalali } from '../lib/jalali'
import { faDigits, groupDigits } from '../lib/format'
import { groupOfType } from '../lib/categories'
import { DatePicker } from './datepicker'
import { CategoryPicker } from './categoryPicker'
import { NumberInput } from './components'
import { BottomSheet } from './sheet'
import { toast } from './toast'

/* ============================================================
   افزودن سریع — «چه چیزی اضافه کنیم؟»
   هر فرم همان مسیر ذخیرهٔ قبلی (ورودی) را دارد، فقط داخل برگه.
   ============================================================ */

type Step = 'task' | 'tx' | 'att' | 'log'

const STICKERS = ['⭐', '🔥', '📌', '✅', '💡', '📞', '💰', '🚧'] as const

export function QuickAddSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation()
  const [step, setStep] = useState<Step | null>(null)

  useEffect(() => {
    if (!open) setStep(null)
  }, [open])

  function done() {
    setStep(null)
    onClose()
    toast(t('quickAdd.saved'))
  }

  const options: { key: Step; icon: string; label: string }[] = [
    { key: 'task', icon: '✅', label: t('quickAdd.task') },
    { key: 'tx', icon: '💰', label: t('quickAdd.tx') },
    { key: 'att', icon: '👷', label: t('quickAdd.attendance') },
    { key: 'log', icon: '📝', label: t('quickAdd.log') },
  ]

  const title =
    step === 'task'
      ? t('quickAdd.task')
      : step === 'tx'
        ? t('quickAdd.tx')
        : step === 'att'
          ? t('quickAdd.attendance')
          : step === 'log'
            ? t('quickAdd.log')
            : t('quickAdd.title')

  return (
    <>
      <BottomSheet
        open={open && !step}
        onClose={onClose}
        title={t('quickAdd.title')}
        subtitle={t('quickAdd.optionsSubtitle')}
      >
        <div className="flex flex-col gap-2.5 pb-2">
          {options.map((o) => (
            <button
              key={o.key}
              type="button"
              onClick={() => setStep(o.key)}
              className="flex min-h-[64px] items-center gap-3 rounded-2xl border border-line bg-surface-2 px-4 text-start transition-transform active:scale-[0.98]"
            >
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-surface text-[19px]">
                {o.icon}
              </span>
              <span className="flex-1 text-[16px] font-semibold">{o.label}</span>
              <span className="text-[18px] text-faint">‹</span>
            </button>
          ))}
        </div>
      </BottomSheet>

      <BottomSheet
        open={open && !!step}
        onClose={() => setStep(null)}
        title={title}
        tall
        foot={
          step && (
            <button
              type="submit"
              form={`quick-form-${step}`}
              className="btn btn-primary w-full !text-[16px]"
            >
              {step === 'task'
                ? t('quickAdd.confirmTask')
                : step === 'tx'
                  ? t('quickAdd.submitTx')
                  : step === 'att'
                    ? t('quickAdd.submitAtt')
                    : t('quickAdd.submitLog')}
            </button>
          )
        }
      >
        {step === 'task' && <TaskForm formId="quick-form-task" onSaved={done} />}
        {step === 'tx' && <TxForm formId="quick-form-tx" onSaved={done} />}
        {step === 'att' && <AttForm formId="quick-form-att" onSaved={done} />}
        {step === 'log' && <LogForm formId="quick-form-log" onSaved={done} />}
      </BottomSheet>
    </>
  )
}

function Label({ children }: { children: ReactNode }) {
  return <span className="mb-1.5 block text-[13px] font-medium text-muted">{children}</span>
}

function ErrorMsg({ text }: { text: string }) {
  if (!text) return null
  return <p className="text-[13px] text-[color:var(--b-red)]">{text}</p>
}

/* ---------- تسک ---------- */
function TaskForm({ formId, onSaved }: { formId: string; onSaved: () => void }) {
  const { t } = useTranslation()
  const today = todayJalali()
  const [title, setTitle] = useState('')
  const [due, setDue] = useState(today)
  const [dueTime, setDueTime] = useState('')
  const [prio, setPrio] = useState<Priority>(2)
  const [saving, setSaving] = useState(false)
  const [sticker, setSticker] = useState('')
  const [projectId, setProjectId] = useState('')
  const [err, setErr] = useState('')
  const projects = useLiveQuery(() => db.projects.orderBy('createdAt').toArray(), [], [])

  async function submit(e: FormEvent) {
    e.preventDefault()
    const clean = title.trim()
    if (!clean) {
      setErr(t('quickAdd.errTaskTitle'))
      return
    }
    if (saving) return
    setSaving(true)
    try {
      await db.tasks.add({
        title: sticker ? `${sticker} ${clean}` : clean,
        notes: '',
        projectId: projectId ? Number(projectId) : null,
        parentId: null,
        status: 'todo',
        priority: prio,
        dueDate: due.trim() || null,
        dueTime: dueTime || null,
        tags: [],
        order: Date.now(),
        createdAt: Date.now(),
        completedAt: null,
      })
      setTitle('')
      setSticker('')
      setErr('')
      onSaved()
    } catch {
      setErr(t('quickAdd.errSave'))
    } finally {
      setSaving(false)
    }
  }

  const prios: { value: Priority; label: string }[] = [
    { value: 0, label: t('quickAdd.p0') },
    { value: 1, label: t('quickAdd.p1') },
    { value: 2, label: t('quickAdd.p2') },
    { value: 3, label: t('quickAdd.p3') },
  ]

  return (
    <form id={formId} onSubmit={submit} className="flex flex-col gap-4">
      <label className="block">
        <Label>{t('quickAdd.task')}</Label>
        <input
          className="field text-[16px]"
          placeholder={t('quickAdd.taskPh')}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>

      <div>
        <Label>{t('quickAdd.priority')}</Label>
        <div className="grid grid-cols-4 gap-1.5">
          {prios.map((p) => {
            const active = prio === p.value
            return (
              <button
                key={p.value}
                type="button"
                onClick={() => setPrio(p.value)}
                className={`min-h-[48px] rounded-xl border text-[13.5px] font-semibold transition-colors ${
                  active
                    ? 'border-[color:var(--b-accent)] bg-[color:var(--b-accent-soft)] text-[color:var(--b-accent)]'
                    : 'border-line bg-surface text-muted'
                }`}
              >
                {p.label}
              </button>
            )
          })}
        </div>
      </div>

      <div>
        <Label>{t('quickAdd.due')}</Label>
        <div className="flex flex-wrap items-center gap-2">
          <DatePicker value={due} onChange={setDue} />
          <input
            type="time"
            className="field !w-auto !min-h-[42px] !py-1.5 text-[14px]"
            value={dueTime}
            onChange={(e) => setDueTime(e.target.value)}
            dir="ltr"
            aria-label={t('quickAdd.dueTime')}
          />
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5">
          <button type="button" className="btn !min-h-[44px] !px-3 text-[13px]" onClick={() => setDue(today)}>
            {t('quickAdd.today')}
          </button>
          <button
            type="button"
            className="btn !min-h-[44px] !px-3 text-[13px]"
            onClick={() => setDue(addDays(today, 1))}
          >
            {t('quickAdd.tomorrow')}
          </button>
          <button
            type="button"
            className="btn !min-h-[44px] !px-3 text-[13px]"
            onClick={() => setDue(addDays(today, 7))}
          >
            {t('quickAdd.plus7')}
          </button>
        </div>
      </div>

      <label className="block">
        <Label>{t('quickAdd.projectOptional')}</Label>
        <select className="field text-[16px]" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
          <option value="">{t('quickAdd.noProject')}</option>
          {projects.filter((p) => p.status !== 'done').map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>

      <div>
        <Label>{t('quickAdd.sticker')}</Label>
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setSticker('')}
            className={`min-h-[44px] rounded-xl border px-3 text-[13px] ${
              sticker === ''
                ? 'border-[color:var(--b-accent)] bg-[color:var(--b-accent-soft)] text-[color:var(--b-accent)]'
                : 'border-line bg-surface text-muted'
            }`}
          >
            {t('quickAdd.none')}
          </button>
          {STICKERS.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setSticker(s)}
              className={`grid h-11 w-11 place-items-center rounded-xl border text-[18px] ${
                sticker === s
                  ? 'border-[color:var(--b-accent)] bg-[color:var(--b-accent-soft)]'
                  : 'border-line bg-surface'
              }`}
            >
              {s}
            </button>
          ))}
        </div>
      </div>

      <ErrorMsg text={err} />
    </form>
  )
}

/* ---------- تراکنش ---------- */
function TxForm({ formId, onSaved }: { formId: string; onSaved: () => void }) {
  const { t } = useTranslation()
  const today = todayJalali()
  const [type, setType] = useState<Transaction['type']>('expense')
  const [category, setCategory] = useState('')
  const [amount, setAmount] = useState(0)
  const [date, setDate] = useState(today)
  const [note, setNote] = useState('')
  const [err, setErr] = useState('')

  const types: { id: Transaction['type']; label: string }[] = [
    { id: 'income', label: t('quickAdd.txIncome') },
    { id: 'expense', label: t('quickAdd.txExpense') },
    { id: 'invest', label: t('quickAdd.txInvest') },
    { id: 'withdraw', label: t('quickAdd.txWithdraw') },
  ]

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!category.trim() || amount <= 0) {
      setErr(t('quickAdd.errTx'))
      return
    }
    await db.transactions.add({
      type,
      category: category.trim(),
      amount,
      date: date.trim() || today,
      fundId: await defaultFundId(),
      note: note.trim() || undefined,
      createdAt: Date.now(),
    })
    setCategory('')
    setAmount(0)
    setNote('')
    setErr('')
    onSaved()
  }

  return (
    <form id={formId} onSubmit={submit} className="flex flex-col gap-4">
      <div>
        <Label>{t('quickAdd.txType')}</Label>
        <div className="grid grid-cols-2 gap-1.5">
          {types.map((tp) => {
            const active = type === tp.id
            return (
              <button
                key={tp.id}
                type="button"
                onClick={() => {
                  setType(tp.id)
                  setCategory('')
                }}
                className={`min-h-[48px] rounded-xl border px-2 text-[13.5px] font-semibold transition-colors ${
                  active
                    ? 'border-[color:var(--b-accent)] bg-[color:var(--b-accent-soft)] text-[color:var(--b-accent)]'
                    : 'border-line bg-surface text-muted'
                }`}
              >
                {tp.label}
              </button>
            )
          })}
        </div>
      </div>

      <div>
        <Label>{t('quickAdd.category')}</Label>
        <CategoryPicker group={groupOfType(type)} value={category} onChange={setCategory} />
      </div>

      <label className="block">
        <Label>{t('quickAdd.amount')}</Label>
        <NumberInput
          value={amount === 0 ? '' : amount}
          onChange={setAmount}
          className="!text-[16px]"
          placeholder="0"
        />
      </label>
      {amount > 0 && (
        <p className="-mt-2 text-[13px] text-muted">
          {faDigits(groupDigits(amount))} {t('common.unitToman')}
        </p>
      )}

      <div>
        <Label>{t('quickAdd.date')}</Label>
        <DatePicker value={date} onChange={setDate} />
      </div>

      <label className="block">
        <Label>{t('quickAdd.note')}</Label>
        <input className="field text-[16px]" value={note} onChange={(e) => setNote(e.target.value)} placeholder="—" />
      </label>

      <p className="text-[13px] text-faint">{t('quickAdd.investHint')}</p>
      <ErrorMsg text={err} />
    </form>
  )
}

/* ---------- کارکرد کارگر ---------- */
function AttForm({ formId, onSaved }: { formId: string; onSaved: () => void }) {
  const { t } = useTranslation()
  const today = todayJalali()
  const workers = useLiveQuery(() => db.workers.toArray(), [], [])
  const [workerId, setWorkerId] = useState('')
  const [date, setDate] = useState(today)
  const [hours, setHours] = useState('۸')
  const [err, setErr] = useState('')

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!workerId) {
      setErr(t('quickAdd.errWorker'))
      return
    }
    const h =
      Number(String(hours).replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[^0-9.]/g, '')) || 0
    if (h <= 0) {
      setErr(t('quickAdd.errHours'))
      return
    }
    const d = date.trim() || today
    const wid = Number(workerId)
    const dup = await db.attendances.where('[workerId+date]').equals([wid, d]).first()
    if (dup) {
      setErr(t('quickAdd.errDup'))
      return
    }
    await db.attendances.add({ workerId: wid, date: d, hours: h, createdAt: Date.now() })
    setErr('')
    onSaved()
  }

  return (
    <form id={formId} onSubmit={submit} className="flex flex-col gap-4">
      <label className="block">
        <Label>{t('quickAdd.worker')}</Label>
        <select className="field text-[16px]" value={workerId} onChange={(e) => setWorkerId(e.target.value)}>
          <option value="">{t('quickAdd.pickWorker')}</option>
          {workers.map((w) => (
            <option key={w.id} value={w.id}>
              {w.name}
            </option>
          ))}
        </select>
      </label>

      <div>
        <Label>{t('quickAdd.date')}</Label>
        <DatePicker value={date} onChange={setDate} />
      </div>

      <label className="block">
        <Label>{t('quickAdd.hours')}</Label>
        <input
          className="field text-[16px]"
          value={hours}
          onChange={(e) => setHours(e.target.value)}
          inputMode="decimal"
          placeholder={t('quickAdd.hoursPlaceholder')}
        />
      </label>

      <ErrorMsg text={err} />
    </form>
  )
}

/* ---------- گزارش کار ---------- */
function LogForm({ formId, onSaved }: { formId: string; onSaved: () => void }) {
  const { t } = useTranslation()
  const today = todayJalali()
  const projects = useLiveQuery(() => db.projects.orderBy('createdAt').toArray(), [], [])
  const [projectId, setProjectId] = useState(0)
  const [text, setText] = useState('')
  const [err, setErr] = useState('')

  async function submit(e: FormEvent) {
    e.preventDefault()
    const clean = text.trim()
    if (!clean) {
      setErr(t('quickAdd.errLogText'))
      return
    }
    await db.dayLogs.add({ date: today, projectId, text: clean, createdAt: Date.now() })
    setText('')
    setErr('')
    onSaved()
  }

  return (
    <form id={formId} onSubmit={submit} className="flex flex-col gap-4">
      <label className="block">
        <Label>{t('quickAdd.projectOptional')}</Label>
        <select
          className="field text-[16px]"
          value={projectId}
          onChange={(e) => setProjectId(Number(e.target.value))}
        >
          <option value={0}>{t('quickAdd.noProject')}</option>
          {projects.filter((p) => p.status !== 'done').map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>

      <label className="block">
        <Label>{t('quickAdd.log')}</Label>
        <textarea
          className="field min-h-[140px] resize-y text-[16px]"
          placeholder={t('quickAdd.logText')}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </label>

      <ErrorMsg text={err} />
    </form>
  )
}
