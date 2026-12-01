import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../../db/schema'
import { Field, Panel, SectionHead } from '../../ui/components'
import { DatePicker } from '../../ui/datepicker'
import { toast } from '../../ui/toast'
import { SubPage } from './parts'
import type { DatasetKey, ExportFormat, RangeKey } from '../../lib/exportCenter'

const DATASETS: { key: DatasetKey; labelKey: string }[] = [
  { key: 'tasks', labelKey: 'dsTasks' },
  { key: 'tx', labelKey: 'dsTx' },
  { key: 'att', labelKey: 'dsAtt' },
  { key: 'logs', labelKey: 'dsLogs' },
  { key: 'projects', labelKey: 'dsProjects' },
  { key: 'finance', labelKey: 'dsFinance' },
  { key: 'payments', labelKey: 'dsPayments' },
  { key: 'rates', labelKey: 'dsRates' },
  { key: 'stages', labelKey: 'dsStages' },
  { key: 'assets', labelKey: 'dsAssets' },
]

const RANGES: { key: RangeKey; labelKey: string }[] = [
  { key: 'all', labelKey: 'rangeAll' },
  { key: 'month', labelKey: 'rangeMonth' },
  { key: 'lastMonth', labelKey: 'rangeLastMonth' },
  { key: 'year', labelKey: 'rangeYear' },
  { key: 'custom', labelKey: 'rangeCustom' },
]

const FORMATS: { key: ExportFormat; label: string }[] = [
  { key: 'xlsx', label: 'Excel (.xlsx)' },
  { key: 'csv', label: 'CSV' },
  { key: 'pdf', label: 'PDF' },
  { key: 'json', label: 'JSON' },
]

export default function ExportCenterPage() {
  const { t } = useTranslation()
  const projects = useLiveQuery(() => db.projects.toArray(), [], [])

  const [selected, setSelected] = useState<DatasetKey[]>([])
  const [projectId, setProjectId] = useState(0)
  const [range, setRange] = useState<RangeKey>('all')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [format, setFormat] = useState<ExportFormat>('xlsx')
  const [busy, setBusy] = useState(false)

  const toggle = (key: DatasetKey) =>
    setSelected((cur) => (cur.includes(key) ? cur.filter((k) => k !== key) : [...cur, key]))

  async function build() {
    if (selected.length === 0) {
      toast(t('settings.pickOne'))
      return
    }
    setBusy(true)
    try {
      const { runExport } = await import('../../lib/exportCenter')
      const res = await runExport({ datasets: selected, format, projectId, range, from, to })
      toast(t('settings.exportBuilt', { name: res.files.join('، ') }))
    } catch (e) {
      const msg = e instanceof Error && e.message === 'no-data' ? t('settings.exportNoData') : t('settings.exportFailed')
      toast(msg)
    } finally {
      setBusy(false)
    }
  }

  return (
    <SubPage title={t('settings.exportRow')} hint={t('settings.exportIntro')}>
      {/* ۱ · چه چیزی؟ */}
      <Panel>
        <SectionHead title={t('settings.stepWhat')} />
        <div className="grid grid-cols-2 gap-2">
          {DATASETS.map((d) => {
            const on = selected.includes(d.key)
            return (
              <button
                key={d.key}
                type="button"
                onClick={() => toggle(d.key)}
                aria-pressed={on}
                className={`flex min-h-[48px] items-center gap-2 rounded-xl border px-3 text-[13px] transition-colors ${
                  on
                    ? 'border-accent bg-accent-soft font-semibold text-accent'
                    : 'border-line bg-surface'
                }`}
              >
                <span
                  className={`grid h-[18px] w-[18px] shrink-0 place-items-center rounded-[5px] border text-[11px] ${
                    on ? 'border-accent bg-accent text-white' : 'border-line'
                  }`}
                  aria-hidden
                >
                  {on ? '✓' : ''}
                </span>
                <span className="truncate">{t(`settings.${d.labelKey}`)}</span>
              </button>
            )
          })}
        </div>
      </Panel>

      {/* ۲ · فیلتر */}
      <Panel>
        <SectionHead title={t('settings.stepFilter')} />
        <div className="flex flex-col gap-4">
          <Field label={t('settings.projectFilter')} hint={t('settings.projectFilterHint')}>
            <select
              className="field"
              value={projectId}
              onChange={(e) => setProjectId(Number(e.target.value))}
            >
              <option value={0}>{t('settings.allProjects')}</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </Field>

          <div>
            <span className="mb-1.5 block text-xs font-medium text-muted">{t('settings.dateFilter')}</span>
            <div className="flex flex-wrap gap-1.5">
              {RANGES.map((r) => (
                <button
                  key={r.key}
                  type="button"
                  className="filter-chip"
                  data-active={range === r.key}
                  onClick={() => setRange(r.key)}
                >
                  {t(`settings.${r.labelKey}`)}
                </button>
              ))}
            </div>
            {range === 'custom' && (
              <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                <Field label={t('settings.fromDate')}>
                  <DatePicker value={from} onChange={setFrom} placeholder={t('settings.fromDate')} />
                </Field>
                <Field label={t('settings.toDate')}>
                  <DatePicker value={to} onChange={setTo} placeholder={t('settings.toDate')} />
                </Field>
              </div>
            )}
          </div>
        </div>
      </Panel>

      {/* ۳ · قالب */}
      <Panel>
        <SectionHead title={t('settings.stepFormat')} />
        <div className="flex flex-wrap gap-1.5">
          {FORMATS.map((f) => (
            <button
              key={f.key}
              type="button"
              className="filter-chip"
              data-active={format === f.key}
              onClick={() => setFormat(f.key)}
            >
              {f.label}
            </button>
          ))}
        </div>
        <p className="mt-2.5 text-[11.5px] leading-relaxed text-faint">{t('settings.formatHint')}</p>
        {format === 'pdf' && (
          <p className="mt-1 text-[11.5px] leading-relaxed text-faint">{t('settings.pdfNote')}</p>
        )}
        {format === 'json' && (
          <p className="mt-1 text-[11.5px] leading-relaxed text-faint">{t('settings.jsonNote')}</p>
        )}
      </Panel>

      <button
        type="button"
        className="btn btn-primary min-h-[50px] w-full text-[14px]"
        disabled={busy}
        onClick={() => void build()}
      >
        {busy ? t('settings.buildingExport') : t('settings.buildExport')}
      </button>
    </SubPage>
  )
}
