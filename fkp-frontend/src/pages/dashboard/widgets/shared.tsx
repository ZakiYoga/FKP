import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { Inbox } from 'lucide-react'
import type { FkpStatusCode, Tone } from '@/types/dashboard'
import { STATUS_META, TONE_CLASS } from '../constants'
import { cn, fmtAge, slaState, type SlaState } from '../lib/format'

/** Kerangka kartu semua widget. Tinggi mengikuti baris grid (h-full). */
export function WidgetShell({
  title,
  subtitle,
  icon: Icon,
  action,
  loading,
  className,
  bodyClassName,
  children,
}: {
  title?: string
  subtitle?: string
  icon?: LucideIcon
  action?: ReactNode
  loading?: boolean
  className?: string
  bodyClassName?: string
  children?: ReactNode
}) {
  return (
    <section className={cn('flex h-full min-w-0 flex-col rounded-xl border border-line bg-surface text-content', className)}>
      {(title || action) && (
        <header className="flex items-start justify-between gap-3 px-4 pt-4">
          <div className="flex min-w-0 items-center gap-2">
            {Icon && <Icon className="h-4 w-4 shrink-0 text-muted" aria-hidden />}
            <div className="min-w-0">
              <h2 className="truncate text-sm font-semibold text-content">{title}</h2>
              {subtitle && <p className="truncate text-xs text-muted">{subtitle}</p>}
            </div>
          </div>
          {action && <div className="shrink-0">{action}</div>}
        </header>
      )}
      <div className={cn('min-h-0 flex-1 px-4 pb-4 pt-3', bodyClassName)}>
        {loading ? <BodySkeleton /> : children}
      </div>
    </section>
  )
}

export function BodySkeleton() {
  return (
    <div className="space-y-3" aria-busy="true" aria-label="Memuat">
      {[72, 100, 56].map((w, i) => (
        <div key={i} className="h-4 animate-pulse rounded bg-subtle motion-reduce:animate-none" style={{ width: `${w}%` }} />
      ))}
    </div>
  )
}

export function EmptyState({ text = 'Belum ada data', hint }: { text?: string; hint?: string }) {
  return (
    <div className="flex h-full min-h-28 flex-col items-center justify-center gap-1 text-center text-muted">
      <Inbox className="h-5 w-5" aria-hidden />
      <p className="text-sm text-muted">{text}</p>
      {hint && <p className="max-w-64 text-xs text-muted">{hint}</p>}
    </div>
  )
}

export function StatusBadge({ status, className }: { status: FkpStatusCode; className?: string }) {
  const m = STATUS_META[status]
  const t = TONE_CLASS[m.tone]
  return (
    <span
      title={m.label}
      className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-medium', t.soft, t.text, className)}
    >
      <span className={cn('h-1.5 w-1.5 rounded-full', t.dot)} aria-hidden />
      {m.short}
    </span>
  )
}

const SLA_STYLE: Record<SlaState, string> = {
  ok: 'text-muted',
  none: 'text-muted',
  warn: 'text-amber-800 dark:text-amber-300 bg-amber-500/15',
  late: 'text-rose-800 dark:text-rose-300 bg-rose-500/15',
}
const SLA_NOTE: Record<SlaState, string> = { ok: '', none: '', warn: 'Mendekati SLA', late: 'Melewati SLA' }

export function AgeChip({ hours, slaJam }: { hours: number; slaJam?: number | null }) {
  const s = slaState(hours, slaJam)
  return (
    <span
      title={s === 'late' || s === 'warn' ? `${SLA_NOTE[s]} (${slaJam} jam)` : undefined}
      className={cn('inline-flex shrink-0 rounded-md px-1.5 py-0.5 text-xs tabular-nums', SLA_STYLE[s])}
    >
      {fmtAge(hours)}
      {s === 'late' && <span className="sr-only">, melewati SLA</span>}
    </span>
  )
}

export function Dot({ tone, className }: { tone: Tone; className?: string }) {
  return <span className={cn('inline-block h-2 w-2 shrink-0 rounded-full', TONE_CLASS[tone].dot, className)} aria-hidden />
}

/** Peringatan satu baris (menggantikan Alert Mantine agar sesuai tema gelap). */
export function InlineAlert({
  tone = 'rose',
  title,
  icon: Icon,
  children,
}: {
  tone?: Tone
  title: string
  icon?: LucideIcon
  children?: ReactNode
}) {
  const t = TONE_CLASS[tone]
  return (
    <div role="alert" className={cn('flex gap-3 rounded-xl border p-3 text-sm', t.soft, t.border)}>
      {Icon && <Icon className={cn('mt-0.5 h-4 w-4 shrink-0', t.text)} aria-hidden />}
      <div className="min-w-0">
        <p className={cn('font-medium', '')}>{title}</p>
        {children && <div className={cn('mt-0.5', '')}>{children}</div>}
      </div>
    </div>
  )
}
