import { useRef, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useLiveQuery } from 'dexie-react-hooks'
import { useNavigate } from 'react-router-dom'
import { db, type Project, type ProjectStatus, type FinanceEntry, type ProjectPhoto } from '../db/schema'
import { groupDigits, tomanShort, faDigits } from '../lib/format'
import { compressImage } from '../lib/photos'
import { deleteProjectCascade } from '../lib/projectDelete'
import { todayJalali } from '../lib/jalali'
import { Chip, EmptyState, Bar, Field, TextInput, NumberInput } from '../ui/components'
import { BottomSheet } from '../ui/sheet'
import { ProjectExportSheet } from './project/ProjectExportSheet'

export function statusTone(status: ProjectStatus) {
  return status === 'done'
    ? 'success'
    : status === 'active'
      ? 'warn'
      : status === 'waiting'
        ? 'info'
        : 'default'
}

type FilterKey = 'all' | 'running' | 'done'

export default function ProjectsPage() {
  const { t } = useTranslation()
  const nav = useNavigate()
  const projects = useLiveQuery(() => db.projects.orderBy('createdAt').reverse().toArray(), [], [] as Project[])
  const allFinance = useLiveQuery(() => db.financeEntries.toArray(), [], [] as FinanceEntry[])
  const allPhotos = useLiveQuery(() => db.projectPhotos.toArray(), [], [] as ProjectPhoto[])
  const [filter, setFilter] = useState<FilterKey>('all')
  const [newOpen, setNewOpen] = useState(false)
  const [menuProject, setMenuProject] = useState<Project | null>(null)
  const [exportProject, setExportProject] = useState<Project | null>(null)

  async function removeProject(id?: number) {
    if (!id) return
    if (!window.confirm(t('projects.deleteProjectConfirm'))) return
    setMenuProject(null)
    await deleteProjectCascade(id)
  }

  const list =
    filter === 'all'
      ? projects
      : filter === 'running'
        ? projects.filter((p) => p.status === 'active' || p.status === 'waiting')
        : projects.filter((p) => p.status === 'done')

  const active = projects.filter((p) => p.status === 'active' || p.status === 'waiting')
  const done = projects.filter((p) => p.status === 'done')
  const finOf = (pid?: number) => allFinance.filter((f) => f.projectId === pid)
  const profit = projects.reduce((s, p) => {
    const f = finOf(p.id)
    const inc = f.filter((x) => x.type === 'income').reduce((a, x) => a + x.amount, 0)
    const exp = f.filter((x) => x.type === 'expense').reduce((a, x) => a + x.amount, 0)
    // اگه دفتر مالی خالیه از تخمین قبلی استفاده کن
    if (f.length === 0) return s + p.received - estimatedCost(p)
    return s + inc - exp
  }, 0)

  const chips: { key: FilterKey; label: string; count: number }[] = [
    { key: 'all', label: t('projects.filterAll'), count: projects.length },
    { key: 'running', label: t('projects.filterRunning'), count: active.length },
    { key: 'done', label: t('projects.filterDone'), count: done.length },
  ]

  return (
    <div className="b-view mx-auto max-w-3xl">
      <div className="mb-4">
        <h1 className="text-[21px] font-bold tracking-tight">{t('projects.title')}</h1>
        <p
          className="mt-1 text-[13px] leading-relaxed text-muted"
          dangerouslySetInnerHTML={{
            __html: t('projects.subtitle', {
              active: faDigits(active.length),
              done: faDigits(done.length),
              profit: tomanShort(profit),
            }),
          }}
        />
      </div>

      <button className="btn btn-primary mb-4 w-full" onClick={() => setNewOpen(true)}>
        + {t('projects.new')}
      </button>

      <div className="no-scrollbar mb-4 flex gap-2 overflow-x-auto pb-0.5">
        {chips.map((c) => (
          <button
            key={c.key}
            type="button"
            className="filter-chip shrink-0"
            data-active={filter === c.key}
            onClick={() => setFilter(c.key)}
          >
            {c.label}
            <span className="text-[11.5px] opacity-70"> {faDigits(c.count)}</span>
          </button>
        ))}
      </div>

      {projects.length === 0 ? (
        <EmptyState
          icon="🏗️"
          title={t('projects.empty')}
          action={
            <button className="btn btn-primary" onClick={() => setNewOpen(true)}>
              + {t('projects.new')}
            </button>
          }
        />
      ) : list.length === 0 ? (
        <p className="py-8 text-center text-[13px] text-faint">{t('common.empty')}</p>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {list.map((p) => {
            const f = finOf(p.id)
            const inc = f.filter((x) => x.type === 'income').reduce((a, x) => a + x.amount, 0)
            const exp = f.filter((x) => x.type === 'expense').reduce((a, x) => a + x.amount, 0)
            const hasFin = f.length > 0
            const showReceived = hasFin ? inc : p.received
            const cost = hasFin ? exp : estimatedCost(p)
            const net = showReceived - cost
            const remaining = Math.max(0, p.contractAmount - showReceived)
            const photoCount = allPhotos.filter((x) => x.projectId === p.id).length
            return (
              <div
                key={p.id}
                onClick={() => nav(`/projects/${p.id}`)}
                className="card cursor-pointer p-4 text-start transition-all hover:-translate-y-0.5 hover:shadow-float"
              >
                <div className="flex items-start gap-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[16px] font-semibold leading-snug">{p.name}</div>
                    <div className="mt-0.5 truncate text-[13px] text-muted">{p.client || '—'}</div>
                  </div>
                  <Chip tone={statusTone(p.status) as never}>{t(`projectStatus.${p.status}`)}</Chip>
                  <button
                    type="button"
                    aria-label={t('projects.more')}
                    className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-line bg-surface text-[18px] leading-none text-muted"
                    onClick={(e) => {
                      e.stopPropagation()
                      e.preventDefault()
                      setMenuProject(p)
                    }}
                  >
                    ⋯
                  </button>
                </div>

                <div className="mt-3.5 grid grid-cols-2 gap-2">
                  <Tile label={t('projects.contract')} value={tomanShort(p.contractAmount)} />
                  <Tile label={t('projects.received')} value={tomanShort(showReceived)} color="var(--b-green)" />
                  <Tile label={t('projects.remaining')} value={tomanShort(remaining)} color="var(--b-orange)" />
                  <Tile
                    label={t('projects.profit')}
                    value={tomanShort(net)}
                    color={net >= 0 ? 'var(--b-green)' : 'var(--b-red)'}
                  />
                </div>

                <div className="mt-3.5 flex items-center gap-2.5">
                  <Bar value={p.progress} className="flex-1" />
                  <span className="text-[12.5px] font-semibold tabular-nums">{faDigits(p.progress)}٪</span>
                </div>

                {(p.endDate || photoCount > 0) && (
                  <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-faint">
                    {p.endDate && (
                      <span>
                        📅 {t('projects.endDate')}: {faDigits(p.endDate)}
                      </span>
                    )}
                    {photoCount > 0 && <span>🖼️ {t('projects.photos', { n: faDigits(photoCount) })}</span>}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      {/* منوی هر پروژه */}
      <BottomSheet
        open={!!menuProject}
        onClose={() => setMenuProject(null)}
        title={menuProject?.name}
        subtitle={menuProject?.client}
      >
        <div className="flex flex-col gap-2 pb-2">
          <button
            type="button"
            className="btn w-full"
            onClick={() => {
              const id = menuProject?.id
              setMenuProject(null)
              if (id) nav(`/projects/${id}`)
            }}
          >
            {t('projects.open')}
          </button>
          <button
            type="button"
            className="btn w-full"
            onClick={() => {
              const p = menuProject
              setMenuProject(null)
              if (p) setExportProject(p)
            }}
          >
            📤 {t('projects.exportTitle')}
          </button>
          <button
            type="button"
            className="btn btn-danger w-full"
            onClick={() => removeProject(menuProject?.id)}
          >
            🗑 {t('projects.deleteProject')}
          </button>
        </div>
      </BottomSheet>

      <ProjectExportSheet
        project={exportProject}
        open={!!exportProject}
        onClose={() => setExportProject(null)}
      />

      <NewProjectSheet open={newOpen} onClose={() => setNewOpen(false)} />
    </div>
  )
}

function Tile({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div className="rounded-xl border border-line bg-surface-2 px-2.5 py-2">
      <div className="text-[11.5px] text-faint">{label}</div>
      <div className="mt-0.5 text-[14px] font-semibold tabular-nums" style={color ? { color } : undefined}>
        {value}
      </div>
    </div>
  )
}

/** هزینه تخمینی پروژه = دریافتی − سود فرضی ۳۵٪  (تا فاز ۲ که دفتر مالی پروژه میاد) */
function estimatedCost(p: Project): number {
  return Math.round(((p.contractAmount * p.progress) / 100) * 0.72)
}

function NewProjectSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation()
  const [name, setName] = useState('')
  const [client, setClient] = useState('')
  const [amount, setAmount] = useState('')
  const [contractFiles, setContractFiles] = useState<File[]>([])
  const [busy, setBusy] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  function reset() {
    setName('')
    setClient('')
    setAmount('')
    setContractFiles([])
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!name.trim() || busy) return
    setBusy(true)
    try {
      const spaces = await db.spaces.toArray()
      const spaceId = spaces[0]?.id ?? 1
      const pid = await db.projects.add({
        spaceId,
        name: name.trim(),
        client: client.trim() || undefined,
        status: 'active',
        contractAmount: Number(amount) || 0,
        received: 0,
        progress: 0,
        createdAt: Date.now(),
      })
      for (const f of contractFiles) {
        if (!f.type.startsWith('image/')) continue
        try {
          const dataUrl = await compressImage(f)
          await db.projectPhotos.add({
            projectId: Number(pid),
            category: 'contract',
            dataUrl,
            caption: 'تصویر قرارداد',
            date: todayJalali(),
            createdAt: Date.now(),
          })
        } catch {
          /* یک عکس خراب، بقیه را خراب نمی‌کند */
        }
      }
      reset()
      onClose()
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
      title={t('projects.newTitle')}
      foot={
        <button
          type="submit"
          form="project-new-form"
          className="btn btn-primary w-full"
          disabled={busy || !name.trim()}
        >
          {busy ? '…' : t('projects.new')}
        </button>
      }
    >
      <form id="project-new-form" onSubmit={submit} className="flex flex-col gap-3 pb-2">
        <Field label={t('projects.name')}>
          <TextInput
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t('projects.namePh')}
            required
          />
        </Field>
        <Field label={t('projects.client')}>
          <TextInput
            value={client}
            onChange={(e) => setClient(e.target.value)}
            placeholder={t('projects.clientPh')}
          />
        </Field>
        <Field label={t('projects.contract')} hint={t('common.unitToman')}>
          <NumberInput
            value={amount}
            onChange={(n) => setAmount(n === 0 ? '' : String(n))}
            placeholder="4850000000"
          />
        </Field>
        <Field label={t('projects.contractUpload')}>
          <button type="button" className="btn w-full" onClick={() => fileRef.current?.click()}>
            {contractFiles.length > 0
              ? t('projects.photosChosen', { n: faDigits(contractFiles.length) })
              : t('projects.choosePhotos')}
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => {
              setContractFiles(e.target.files ? Array.from(e.target.files) : [])
              e.target.value = ''
            }}
          />
        </Field>
      </form>
    </BottomSheet>
  )
}

export { estimatedCost, groupDigits }
