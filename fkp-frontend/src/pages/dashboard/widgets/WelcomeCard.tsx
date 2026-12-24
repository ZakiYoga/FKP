import { Plus, RefreshCw } from 'lucide-react'
import { useCurrentUser } from '@/store/authStore'
import type { DashboardRole, DashboardView } from '@/types/dashboard'
import { ROLE_META, TONE_CLASS, TONE_HEX } from '../constants'
import { cn, fmtClock, greeting } from '../lib/format'

export interface WelcomeAction {
  label: string
  to: string
  primary?: boolean
}

/** Sapaan + kalimat ringkas "apa yang perlu Anda kerjakan sekarang". */
export function WelcomeCard({
  role,
  view,
  loading,
  fetching,
  updatedAt,
  actions = [],
  onRefresh,
  onNavigate,
}: {
  role: DashboardRole
  view?: DashboardView
  loading?: boolean
  fetching?: boolean
  updatedAt?: number
  actions?: WelcomeAction[]
  onRefresh?: () => void
  onNavigate?: (to: string) => void
}) {
  const user = useCurrentUser()
  const meta = ROLE_META[role]
  const tone = TONE_CLASS[meta.tone]
  const first = (user?.full_name ?? '').split(' ')[0]
  const todo = view?.kpis.perlu_tindakan?.value
  const late = view?.kpis.sla_terlambat?.value ?? 0

  let sentence = meta.tagline
  if (todo != null) {
    sentence =
      todo === 0
        ? 'Tidak ada yang menunggu tindakan Anda saat ini.'
        : `${todo} item menunggu tindakan Anda${late ? `, ${late} sudah melewati SLA` : ''}.`
  }

  return (
    <section style={{ borderLeftColor: TONE_HEX[meta.tone] }} className={cn('flex h-full flex-col justify-between gap-4 rounded-xl border border-line border-l-4 bg-surface p-4 text-content')}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm text-muted">
            {greeting(Date.now())}
            {first && `, ${first}`}
          </p>
          <h1 className="mt-0.5 text-xl font-semibold text-content">{loading ? 'Memuat dashboard' : sentence}</h1>
          <p className="mt-1 text-sm text-muted">
            <span className={cn('rounded-md px-1.5 py-0.5 text-xs font-medium', tone.soft, tone.text)}>{meta.label}</span>
            {view && <span className="ml-2">{view.scope_label}</span>}
          </p>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          aria-label="Muat ulang data"
          title={updatedAt ? `Diperbarui ${fmtClock(updatedAt)} WIB` : 'Muat ulang'}
          className="rounded-md p-1.5 text-muted hover:bg-subtle hover:text-content focus-visible:outline-2 focus-visible:outline-teal-400"
        >
          <RefreshCw className={cn('h-4 w-4', fetching && 'animate-spin motion-reduce:animate-none')} aria-hidden />
        </button>
      </div>
      {actions.length > 0 && (
        <div className="flex flex-wrap gap-2 bg-red-500">
          {actions.map((a) => (
            <button
              key={a.to}
              type="button"
              onClick={() => onNavigate?.(a.to)}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-400',
                a.primary ? 'bg-content text-page hover:opacity-90' : 'border border-line text-content hover:bg-subtle',
              )}
            >
              {a.primary && <Plus className="h-4 w-4" aria-hidden />}
              {a.label}
            </button>
          ))}
        </div>
      )}
    </section>
  )
}
