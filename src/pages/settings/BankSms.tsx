import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, defaultFundId, type SmsMessage } from '../../db/schema'
import { SubPage } from './parts'
import { Field, NumberInput, TextInput } from '../../ui/components'
import { toast } from '../../ui/toast'
import { useSettings } from '../../store/settings'
import { todayJalali, isValidJalali } from '../../lib/jalali'
import { faDigits } from '../../lib/format'
import { useTxCats } from '../../lib/categories'
import {
  BankSms,
  hashSms,
  parseBankSms,
  smsNativeAvailable,
  type SmsSender,
} from '../../lib/sms'

interface Draft {
  direction: 'debit' | 'credit'
  amount: string
  date: string
  category: string
}

function timeOf(ts: number): string {
  const d = new Date(ts)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

export default function BankSmsPage() {
  const { t } = useTranslation()
  const settings = useSettings()
  const { cats } = useTxCats()
  const native = smsNativeAvailable()

  const [granted, setGranted] = useState<boolean | null>(null)
  const [denied, setDenied] = useState(false)
  const [permBusy, setPermBusy] = useState(false)
  const [senders, setSenders] = useState<SmsSender[] | null>(null)
  const [sendersBusy, setSendersBusy] = useState(false)
  const [manualSender, setManualSender] = useState('')
  const [syncing, setSyncing] = useState(false)
  const [paste, setPaste] = useState('')
  const [drafts, setDrafts] = useState<Record<number, Draft>>({})
  const [busyId, setBusyId] = useState<number | null>(null)
  const [showAll, setShowAll] = useState(false)
  const [editingSenders, setEditingSenders] = useState(false)

  const selected = settings.smsSenders
  const selectedSet = useMemo(() => new Set(selected), [selected])

  const pending = useLiveQuery(
    async () => {
      const rows = await db.smsMessages.where('status').anyOf('new', 'failed').toArray()
      return rows.sort((a, b) => b.receivedAt - a.receivedAt)
    },
    [],
    [] as SmsMessage[],
  )

  const purgeable = useLiveQuery(
    async () => {
      const rows = await db.smsMessages.toArray()
      return rows.filter((x) => (x.status === 'parsed' || x.status === 'ignored') && !x.bodyPurged && !!x.body)
        .length
    },
    [],
    0,
  )

  useEffect(() => {
    if (!native) {
      setGranted(false)
      return
    }
    let alive = true
    BankSms.checkPermission()
      .then((r) => {
        if (alive) setGranted(r.granted)
      })
      .catch(() => {
        if (alive) setGranted(false)
      })
    return () => {
      alive = false
    }
  }, [native])

  async function loadSenders() {
    if (!native || granted !== true) return
    setSendersBusy(true)
    try {
      const r = await BankSms.listSenders()
      setSenders(r.senders)
    } catch {
      setSenders([])
    } finally {
      setSendersBusy(false)
    }
  }

  useEffect(() => {
    if (granted === true) void loadSenders()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [granted])

  const merged = useMemo(() => {
    const base = senders ?? []
    const extra: SmsSender[] = selected
      .filter((a) => !base.some((s) => s.address === a))
      .map((address) => ({ address, count: 0, lastDate: 0 }))
    return [...base, ...extra]
  }, [senders, selected])

  function toggleSender(address: string) {
    if (selectedSet.has(address)) {
      settings.setSmsSenders(selected.filter((a) => a !== address))
    } else {
      settings.setSmsSenders([...selected, address])
      // پس از انتخاب، فهرست پنهان می‌شود و فقط گزینهٔ تغییر/حذف می‌ماند
      setEditingSenders(false)
    }
  }

  function addManualSender() {
    const a = manualSender.trim()
    if (!a) return
    if (!selectedSet.has(a)) settings.setSmsSenders([...selected, a])
    setManualSender('')
    setEditingSenders(false)
  }

  function removeSender(address: string) {
    settings.setSmsSenders(selected.filter((a) => a !== address))
    if (selected.length <= 1) setEditingSenders(true)
  }

  async function enable() {
    if (!native) return
    setPermBusy(true)
    try {
      const r = await BankSms.requestPermission()
      setGranted(r.granted)
      setDenied(!r.granted)
      if (r.granted) void loadSenders()
    } catch {
      setDenied(true)
    } finally {
      setPermBusy(false)
    }
  }

  async function sync() {
    if (!native) return
    if (selected.length === 0) {
      toast(t('sms.noSendersSelected'))
      return
    }
    setSyncing(true)
    try {
      const r = await BankSms.readMessages({
        senders: selected,
        since: Date.now() - 30 * 86400000,
        limit: 500,
      })
      let added = 0
      for (const m of r.messages) {
        const hash = hashSms(m.sender, m.body, m.date)
        const exists = await db.smsMessages.where('hash').equals(hash).first()
        if (exists) continue

        const p = parseBankSms(m.body, m.date, settings.smsUnit)
        const base = {
          deviceId: m.id,
          sender: m.sender,
          body: m.body,
          receivedAt: m.date,
          hash,
          direction: p.direction,
          amount: p.amount,
          date: p.date,
          bankName: p.bankName,
          createdAt: Date.now(),
        }

        if (p.ok && p.amount && settings.smsAutoPost) {
          try {
            const txId = await createTransaction(p, hash)
            await db.smsMessages.add({
              ...base,
              status: 'parsed',
              transactionId: txId,
              body: '',
              bodyPurged: true,
            })
          } catch {
            await db.smsMessages.add({ ...base, status: 'new' })
          }
        } else {
          await db.smsMessages.add({ ...base, status: p.ok ? 'new' : 'failed' })
        }
        added++
      }
      toast(added ? t('sms.syncDone', { n: faDigits(added) }) : t('sms.syncNone'))
    } catch {
      toast(t('sms.syncFail'))
    } finally {
      setSyncing(false)
    }
  }

  async function createTransaction(
    p: { direction: 'debit' | 'credit'; amount?: number; date: string; bankName?: string; card?: string },
    hash: string,
  ): Promise<number> {
    const type = p.direction === 'credit' ? 'income' : 'expense'
    const note = [
      p.direction === 'credit' ? t('sms.income') : t('sms.expense'),
      p.bankName,
      p.card ? `${t('sms.card')} ${faDigits(p.card)}` : undefined,
    ]
      .filter(Boolean)
      .join(' · ')
    return (await db.transactions.add({
      type,
      category: 'سایر',
      amount: p.amount ?? 0,
      date: p.date,
      fundId: await defaultFundId(),
      note,
      source: 'sms',
      smsId: hash,
      createdAt: Date.now(),
    })) as number
  }

  function draftOf(s: SmsMessage): Draft {
    const id = s.id!
    const existing = drafts[id]
    if (existing) return existing
    return {
      direction: s.direction ?? 'debit',
      amount: s.amount ? String(s.amount) : '',
      date: s.date ?? todayJalali(),
      category: s.direction === 'credit' ? 'دستمزد' : 'سایر',
    }
  }

  function patch(s: SmsMessage, p: Partial<Draft>) {
    if (!s.id) return
    setDrafts((prev) => ({ ...prev, [s.id!]: { ...draftOf(s), ...p } }))
  }

  async function approve(s: SmsMessage) {
    if (!s.id) return
    const d = draftOf(s)
    const amt = Number(d.amount)
    if (!amt || amt <= 0) {
      toast(t('sms.invalidAmount'))
      return
    }
    if (!isValidJalali(d.date)) {
      toast(t('sms.invalidDate'))
      return
    }
    if (!d.category) {
      toast(t('sms.noCategory'))
      return
    }
    setBusyId(s.id)
    try {
      const p = s.body ? parseBankSms(s.body, s.receivedAt, settings.smsUnit) : undefined
      const type = d.direction === 'credit' ? 'income' : 'expense'
      const note = [
        d.direction === 'credit' ? t('sms.income') : t('sms.expense'),
        s.bankName ?? s.sender,
        p?.card ? `${t('sms.card')} ${faDigits(p.card)}` : undefined,
      ]
        .filter(Boolean)
        .join(' · ')
      const txId = (await db.transactions.add({
        type,
        category: d.category,
        amount: Math.round(amt),
        date: d.date,
        fundId: await defaultFundId(),
        note,
        source: 'sms',
        smsId: s.hash,
        createdAt: Date.now(),
      })) as number
      await db.smsMessages.update(s.id, {
        status: 'parsed',
        direction: d.direction,
        amount: Math.round(amt),
        date: d.date,
        transactionId: txId,
        body: '',
        bodyPurged: true,
      })
      toast(t('sms.approved'))
    } finally {
      setBusyId(null)
    }
  }

  async function ignore(s: SmsMessage) {
    if (!s.id) return
    await db.smsMessages.update(s.id, { status: 'ignored', body: '', bodyPurged: true })
    toast(t('sms.ignored'))
  }

  async function remove(s: SmsMessage) {
    if (!s.id) return
    if (!window.confirm(t('sms.deleteConfirm'))) return
    await db.smsMessages.delete(s.id)
  }

  async function pasteAndParse() {
    const body = paste.trim()
    if (!body) return
    const sender = manualSender.trim() || 'manual'
    const p = parseBankSms(body, Date.now(), settings.smsUnit)
    const hash = hashSms(sender, body, 0)
    const exists = await db.smsMessages.where('hash').equals(hash).first()
    if (exists) {
      toast(t('sms.alreadyExists'))
      return
    }
    await db.smsMessages.add({
      sender,
      body,
      receivedAt: Date.now(),
      hash,
      status: p.ok ? 'new' : 'failed',
      direction: p.direction,
      amount: p.amount,
      date: p.date,
      bankName: p.bankName,
      createdAt: Date.now(),
    })
    setPaste('')
    toast(p.ok ? t('sms.parsed') : t('sms.parseFail'))
  }

  async function purgeBodies() {
    const rows = await db.smsMessages.toArray()
    const targets = rows.filter(
      (x) => (x.status === 'parsed' || x.status === 'ignored') && !x.bodyPurged && !!x.body,
    )
    await Promise.all(targets.map((x) => x.id && db.smsMessages.update(x.id, { body: '', bodyPurged: true })))
    toast(t('sms.purged'))
  }

  const visiblePending = showAll ? pending : pending.slice(0, 10)

  const privacyCard = (
    <div className="card p-3.5">
      <b className="text-[13.5px]">🔒 {t('sms.privacyTitle')}</b>
      <p className="mt-1 text-[12px] leading-relaxed text-muted">{t('sms.privacyText')}</p>
      {purgeable > 0 && (
        <button className="btn mt-2 min-h-[44px] w-full !text-[12px]" onClick={() => void purgeBodies()}>
          {t('sms.purge')} ({faDigits(purgeable)})
        </button>
      )}
    </div>
  )

  const pasteCard = (
    <details className="card overflow-hidden">
      <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 [&::-webkit-details-marker]:hidden">
        <b className="text-[13px]">📋 {t('sms.pasteTitle')}</b>
        <span className="text-[11px] text-faint">{t('sms.pasteOpen')}</span>
      </summary>
      <div className="space-y-2 border-t border-line px-3 py-3">
        <p className="text-[11.5px] leading-relaxed text-muted">{t('sms.pasteHint')}</p>
        <textarea
          className="field min-h-[110px] resize-y"
          value={paste}
          onChange={(e) => setPaste(e.target.value)}
          placeholder={t('sms.pastePlaceholder')}
          dir="rtl"
        />
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="flex-1">
            <TextInput
              value={manualSender}
              onChange={(e) => setManualSender(e.target.value)}
              placeholder={t('sms.senderPlaceholder')}
              dir="ltr"
            />
          </div>
          <button className="btn btn-primary min-h-[48px]" onClick={() => void pasteAndParse()}>
            {t('sms.parse')}
          </button>
        </div>
      </div>
    </details>
  )

  return (
    <SubPage title={t('sms.title')} hint={t('sms.subtitle')}>
      {privacyCard}

      {!native && <div className="card p-3.5 text-[12px] text-muted">{t('sms.nativeOnly')}</div>}

      {native && granted === false && (
        <div className="card p-3.5">
          <b className="text-[13.5px]">🔐 {t('sms.enableTitle')}</b>
          <p className="mt-1 text-[12px] leading-relaxed text-muted">{t('sms.enableHint')}</p>
          <button
            className="btn btn-primary mt-2 min-h-[48px] w-full"
            onClick={() => void enable()}
            disabled={permBusy}
          >
            {permBusy ? t('sms.enabling') : t('sms.enable')}
          </button>
          {denied && (
            <div className="mt-2.5 rounded-xl border border-line bg-surface-2 p-2.5">
              <b className="text-[12px]">⚠️ {t('sms.restrictedTitle')}</b>
              <p className="mt-1 text-[11.5px] leading-relaxed text-muted">{t('sms.restrictedHint')}</p>
              <button
                className="btn mt-2 min-h-[44px] w-full"
                onClick={() => void BankSms.openAppSettings()}
              >
                {t('sms.openSettings')}
              </button>
            </div>
          )}
        </div>
      )}

      {native && granted === true && (
        <>
          {selected.length > 0 && !editingSenders ? (
            <div className="card overflow-hidden">
              <div className="flex items-center justify-between border-b border-line px-4 py-3">
                <b className="text-[13.5px]">🏦 {t('sms.sendersTitle')}</b>
                <span className="chip chip-accent">{t('sms.senderConfirmed')}</span>
              </div>
              <div className="space-y-2 px-3 py-3">
                <p className="text-[11px] leading-relaxed text-faint">{t('sms.senderConfirmedHint')}</p>
                {selected.map((address) => (
                  <div
                    key={address}
                    className="flex min-h-[48px] items-center gap-2 rounded-lg border border-[color:var(--b-accent)] bg-[var(--b-accent-soft)] px-2.5"
                  >
                    <span className="min-w-0 flex-1 truncate text-[12.5px]" dir="ltr">
                      {address}
                    </span>
                    <button
                      type="button"
                      className="btn btn-danger min-h-[36px] !px-2.5 !py-1 text-[11.5px]"
                      onClick={() => removeSender(address)}
                      title={t('common.delete')}
                      aria-label={t('common.delete')}
                    >
                      ✕
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  className="btn mt-1 min-h-[44px] w-full text-[12px]"
                  onClick={() => {
                    setEditingSenders(true)
                    void loadSenders()
                  }}
                >
                  ✏️ {t('sms.changeSenders')}
                </button>
              </div>
            </div>
          ) : (
            <div className="card overflow-hidden">
              <div className="flex items-center justify-between border-b border-line px-4 py-3">
                <b className="text-[13.5px]">🏦 {t('sms.sendersTitle')}</b>
                <button
                  type="button"
                  className="btn min-h-[36px] !px-2.5 !py-1 text-[11.5px]"
                  onClick={() => void loadSenders()}
                  disabled={sendersBusy}
                >
                  {sendersBusy ? '…' : '↻'}
                </button>
              </div>
              <div className="space-y-2 px-3 py-3">
                <p className="text-[11px] leading-relaxed text-faint">{t('sms.sendersHint')}</p>
                {merged.length === 0 && !sendersBusy && (
                  <div className="text-[12px] text-faint">{t('sms.noSenders')}</div>
                )}
                {merged.length > 0 && (
                  <div className="flex max-h-[260px] flex-col gap-1 overflow-y-auto overscroll-contain">
                    {merged.map((s) => {
                      const on = selectedSet.has(s.address)
                      return (
                        <button
                          key={s.address}
                          type="button"
                          onClick={() => toggleSender(s.address)}
                          className={`flex min-h-[44px] items-center gap-2 rounded-lg border px-2.5 text-start ${
                            on
                              ? 'border-[color:var(--b-accent)] bg-[var(--b-accent-soft)]'
                              : 'border-line bg-surface-2'
                          }`}
                        >
                          <span
                            className={`grid h-4 w-4 shrink-0 place-items-center rounded border text-[10px] ${
                              on ? 'border-transparent bg-[var(--b-accent)] text-white' : 'border-line'
                            }`}
                          >
                            {on ? '✓' : ''}
                          </span>
                          <span className="min-w-0 flex-1 truncate text-[12px]" dir="ltr">
                            {s.address}
                          </span>
                          {s.count > 0 && (
                            <span className="shrink-0 text-[10px] text-faint">
                              {t('sms.messageCount', { n: faDigits(s.count) })}
                            </span>
                          )}
                        </button>
                      )
                    })}
                  </div>
                )}
                <div className="flex gap-1.5">
                  <div className="min-w-0 flex-1">
                    <TextInput
                      value={manualSender}
                      onChange={(e) => setManualSender(e.target.value)}
                      placeholder={t('sms.senderPlaceholder')}
                      dir="ltr"
                    />
                  </div>
                  <button className="btn min-h-[48px] shrink-0" onClick={addManualSender}>
                    {t('sms.addSender')}
                  </button>
                </div>
                {selected.length > 0 && (
                  <button
                    type="button"
                    className="btn min-h-[44px] w-full text-[12px]"
                    onClick={() => setEditingSenders(false)}
                  >
                    {t('sms.doneSenders')}
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="card p-3.5">
            <b className="text-[13.5px]">{t('sms.unitTitle')}</b>
            <p className="mt-1 text-[11.5px] leading-relaxed text-muted">{t('sms.unitHint')}</p>
            <div className="mt-2 flex gap-1.5">
              <button
                type="button"
                className={`btn min-h-[44px] flex-1 ${settings.smsUnit === 'rial' ? 'btn-primary' : ''}`}
                onClick={() => settings.setSmsUnit('rial')}
              >
                {t('sms.rial')}
              </button>
              <button
                type="button"
                className={`btn min-h-[44px] flex-1 ${settings.smsUnit === 'toman' ? 'btn-primary' : ''}`}
                onClick={() => settings.setSmsUnit('toman')}
              >
                {t('sms.toman')}
              </button>
            </div>
          </div>

          <div className="card p-3.5">
            <div className="flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <b className="text-[13.5px]">{t('sms.sync')}</b>
                <p className="mt-1 text-[11.5px] leading-relaxed text-muted">{t('sms.syncHint')}</p>
              </div>
              <button
                className="btn btn-primary min-h-[48px] shrink-0"
                onClick={() => void sync()}
                disabled={syncing || selected.length === 0}
              >
                {syncing ? t('sms.syncing') : t('sms.syncAction')}
              </button>
            </div>
          </div>

          <label className="card flex cursor-pointer items-start gap-3 p-3.5">
            <input
              type="checkbox"
              className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--b-accent)]"
              checked={settings.smsAutoPost}
              onChange={(e) => settings.setSmsAutoPost(e.target.checked)}
            />
            <span className="min-w-0 flex-1">
              <b className="block text-[13.5px]">{t('sms.autoTitle')}</b>
              <span className="mt-1 block text-[11.5px] leading-relaxed text-muted">{t('sms.autoHint')}</span>
            </span>
          </label>
        </>
      )}

      {pasteCard}

      <div>
        <div className="mb-2 flex items-center justify-between gap-2">
          <b className="text-[14px]">🧾 {t('sms.reviewTitle')}</b>
          <span className="chip">{faDigits(pending.length)}</span>
        </div>
        <p className="mb-2 text-[11.5px] text-muted">{t('sms.reviewHint')}</p>

        {pending.length === 0 ? (
          <div className="card p-6 text-center text-[12.5px] text-faint">{t('sms.reviewEmpty')}</div>
        ) : (
          <div className="space-y-2">
            {visiblePending.map((s) => {
              const d = draftOf(s)
              const group = d.direction === 'credit' ? cats.income : cats.expense
              const categoryOptions = group.includes(d.category) ? group : [d.category, ...group]
              return (
                <div key={s.id} className="card space-y-2.5 p-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="chip">{s.bankName ?? s.sender}</span>
                    <span className="text-[11px] text-faint tabular-nums" dir="ltr">
                      {s.date ?? '—'} · {timeOf(s.receivedAt)}
                    </span>
                    <span
                      className={`ms-auto rounded-full px-2 py-0.5 text-[10px] ${
                        s.status === 'failed'
                          ? 'bg-[color:var(--b-red)]/10 text-[color:var(--b-red)]'
                          : 'bg-surface-2 text-muted'
                      }`}
                    >
                      {s.status === 'failed' ? t('sms.failed') : t('sms.pending')}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div className="col-span-2 flex gap-1.5">
                      <button
                        type="button"
                        className={`btn min-h-[44px] flex-1 !py-1 text-[12px] ${
                          d.direction === 'debit' ? 'btn-primary' : ''
                        }`}
                        onClick={() =>
                          patch(s, {
                            direction: 'debit',
                            category: cats.expense.includes(d.category) ? d.category : 'سایر',
                          })
                        }
                      >
                        {t('sms.expense')}
                      </button>
                      <button
                        type="button"
                        className={`btn min-h-[44px] flex-1 !py-1 text-[12px] ${
                          d.direction === 'credit' ? 'btn-primary' : ''
                        }`}
                        onClick={() =>
                          patch(s, {
                            direction: 'credit',
                            category: cats.income.includes(d.category) ? d.category : 'دستمزد',
                          })
                        }
                      >
                        {t('sms.income')}
                      </button>
                    </div>

                    <Field label={t('sms.amount')}>
                      <NumberInput
                        value={d.amount}
                        onChange={(n) => patch(s, { amount: n === 0 ? '' : String(n) })}
                      />
                    </Field>
                    <Field label={t('sms.date')}>
                      <TextInput
                        value={d.date}
                        onChange={(e) => patch(s, { date: e.target.value })}
                        dir="ltr"
                      />
                    </Field>
                    <div className="col-span-2">
                      <Field label={t('sms.category')}>
                        <select
                          className="field"
                          value={d.category}
                          onChange={(e) => patch(s, { category: e.target.value })}
                        >
                          {categoryOptions.map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </select>
                      </Field>
                    </div>
                  </div>

                  {s.body && (
                    <details className="rounded-lg border border-line bg-surface-2 px-2.5 py-2">
                      <summary className="cursor-pointer text-[11px] text-faint">
                        {t('sms.rawText')}
                      </summary>
                      <div className="mt-1.5 whitespace-pre-wrap break-words text-[11.5px] leading-relaxed">
                        {s.body}
                      </div>
                    </details>
                  )}

                  <div className="flex items-center gap-1.5">
                    <button
                      className="btn btn-primary min-h-[44px] flex-1 text-[12px]"
                      onClick={() => void approve(s)}
                      disabled={busyId === s.id}
                    >
                      ✓ {t('sms.approve')}
                    </button>
                    <button
                      className="btn min-h-[44px] text-[12px]"
                      onClick={() => void ignore(s)}
                      disabled={busyId === s.id}
                    >
                      {t('sms.ignore')}
                    </button>
                    <button
                      className="btn btn-danger min-h-[44px] !px-3 text-[12px]"
                      onClick={() => void remove(s)}
                      title={t('common.delete')}
                      aria-label={t('common.delete')}
                      disabled={busyId === s.id}
                    >
                      🗑
                    </button>
                  </div>
                </div>
              )
            })}

            {pending.length > visiblePending.length && (
              <button
                type="button"
                className="btn min-h-[44px] w-full text-[12px]"
                onClick={() => setShowAll(true)}
              >
                {t('sms.more')} ({faDigits(pending.length - visiblePending.length)})
              </button>
            )}
          </div>
        )}
      </div>
    </SubPage>
  )
}
