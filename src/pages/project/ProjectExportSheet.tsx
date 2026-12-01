import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  db,
  type Project,
  type FinanceEntry,
  type Stage,
  type Worker,
  type Attendance,
  type Payment,
  type ProjectPhoto,
  type RateItem,
  type Measurement,
} from '../../db/schema'
import {
  ALL_SECTIONS,
  downloadProjectReport,
  type ExportOptions,
  type ProjectExportFormat,
  type ProjectReportData,
} from '../../lib/projectPdf'
import { faDigits } from '../../lib/format'
import { BottomSheet } from '../../ui/sheet'
import { toast } from '../../ui/toast'

const FORMATS: { k: ProjectExportFormat; label: string }[] = [
  { k: 'pdf', label: 'PDF' },
  { k: 'jpg', label: 'JPG' },
  { k: 'word', label: 'Word' },
  { k: 'excel', label: 'Excel' },
  { k: 'json', label: 'JSON' },
  { k: 'visio', label: 'Visio' },
]

async function loadReport(project: Project): Promise<ProjectReportData> {
  const id = project.id!
  const [finance, stages, photos, rates, measurements, allWorkers, attendances, payments] = await Promise.all([
    db.financeEntries.where('projectId').equals(id).toArray(),
    db.stages.where('projectId').equals(id).toArray(),
    db.projectPhotos.where('projectId').equals(id).toArray(),
    db.rateItems.where('projectId').equals(id).toArray(),
    db.measurements.where('projectId').equals(id).toArray(),
    db.workers.toArray(),
    db.attendances.toArray(),
    db.payments.toArray(),
  ])
  const workers = allWorkers.filter((w) => w.projectId === id)
  const ids = new Set(workers.map((w) => w.id))
  return {
    project,
    finance: finance as FinanceEntry[],
    stages: stages as Stage[],
    photos: photos as ProjectPhoto[],
    rates: rates as RateItem[],
    measurements: measurements as Measurement[],
    workers: workers as Worker[],
    attendances: attendances.filter((a) => ids.has(a.workerId)) as Attendance[],
    payments: payments.filter((p) => ids.has(p.workerId)) as Payment[],
    appName: 'سازورا',
  }
}

export function ProjectExportSheet({
  project,
  open,
  onClose,
}: {
  project: Project | null
  open: boolean
  onClose: () => void
}) {
  const { t } = useTranslation()
  const [format, setFormat] = useState<ProjectExportFormat>('pdf')
  const [opt, setOpt] = useState<ExportOptions>({ ...ALL_SECTIONS })
  const [busy, setBusy] = useState(false)

  const toggle = (k: keyof ExportOptions) => setOpt((prev) => ({ ...prev, [k]: !prev[k] }))

  const sections: { k: keyof ExportOptions; label: string }[] = [
    { k: 'finance', label: t('projects.secFinance') },
    { k: 'stages', label: t('projects.secStages') },
    { k: 'rates', label: t('projects.secRates') },
    { k: 'workers', label: t('projects.secWorkers') },
    { k: 'photos', label: t('projects.secPhotos') },
    { k: 'contract', label: t('projects.secContract') },
  ]

  async function run() {
    if (!project?.id || busy) return
    setBusy(true)
    try {
      const data = await loadReport(project)
      await downloadProjectReport(data, opt, format)
      toast(t('projects.exportDone'))
      onClose()
    } catch {
      toast(t('projects.exportFailed'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <BottomSheet
      open={open}
      tall
      onClose={() => {
        if (!busy) onClose()
      }}
      title={t('projects.exportTitle')}
      subtitle={project?.name}
      foot={
        <button type="button" className="btn btn-primary w-full" disabled={busy} onClick={() => void run()}>
          {busy ? t('projects.exportGenerating') : `📤 ${t('projects.exportNow')}`}
        </button>
      }
    >
      <div className="flex flex-col gap-4 pb-2">
        <div>
          <div className="mb-1.5 text-[11.5px] font-semibold text-faint">{t('projects.exportFormat')}</div>
          <div className="grid grid-cols-3 gap-1.5">
            {FORMATS.map((f) => (
              <button
                key={f.k}
                type="button"
                className={`btn min-h-[44px] !py-1.5 text-[12.5px] ${format === f.k ? 'btn-primary' : ''}`}
                onClick={() => setFormat(f.k)}
              >
                {f.label}
              </button>
            ))}
          </div>
          <p className="mt-1.5 text-[11px] leading-relaxed text-faint">{t('projects.exportFormatHint')}</p>
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="text-[11.5px] font-semibold text-faint">{t('projects.exportSections')}</span>
            <span className="text-[11px] text-faint">
              {faDigits(Object.values(opt).filter(Boolean).length)} / {faDigits(sections.length + 1)}
            </span>
          </div>
          <div className="divide-y divide-line overflow-hidden rounded-xl border border-line">
            {sections.map((s) => (
              <label key={s.k} className="flex min-h-[48px] items-center justify-between gap-3 bg-surface-2 px-3">
                <span className="text-[13px]">{s.label}</span>
                <input
                  type="checkbox"
                  className="h-5 w-5 accent-[var(--b-accent)]"
                  checked={!!opt[s.k]}
                  onChange={() => toggle(s.k)}
                />
              </label>
            ))}
            <label className="flex min-h-[48px] items-center justify-between gap-3 bg-surface px-3">
              <span className="min-w-0 text-[12.5px] text-muted">{t('projects.ratesQuantitiesOnly')}</span>
              <input
                type="checkbox"
                className="h-5 w-5 shrink-0 accent-[var(--b-accent)]"
                checked={opt.ratesQuantitiesOnly}
                disabled={!opt.rates}
                onChange={() => toggle('ratesQuantitiesOnly')}
              />
            </label>
          </div>
        </div>

        <p className="text-[11px] leading-relaxed text-faint">{t('projects.exportPhotosHint')}</p>
      </div>
    </BottomSheet>
  )
}
