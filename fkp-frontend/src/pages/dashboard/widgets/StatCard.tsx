import type { LucideIcon } from 'lucide-react'
import { ArrowDownRight, ArrowUpRight, FileText } from 'lucide-react'
import type { KpiItem } from '@/types/dashboard'
import { TONE_CLASS } from '../constants'
import { cn, fmtKpi } from '../lib/format'
import { EmptyState } from './shared'

/** Satu angka KPI. Dipakai semua role; isi ditentukan oleh KpiItem. */
export function StatCard({
  item,
  icon: Icon = FileText,
  loading,
  onClick,
}: {
  item?: KpiItem
  icon?: LucideIcon
  loading?: boolean
  onClick?: () => void
}) {
  const tone = TONE_CLASS[item?.tone ?? 'slate']
  const clickable = !!onClick && !!item
  const Tag = clickable ? 'button' : 'div'
  const delta = item?.delta_pct
  const good = delta == null ? null : (item?.better ?? 'up') === 'up' ? delta >= 0 : delta <= 0

  return (
    <Tag
      type={clickable ? 'button' : undefined}
      onClick={clickable ? onClick : undefined}
      className={cn(
        'flex h-full w-full min-w-0 flex-col justify-between rounded-xl border border-line bg-surface p-4 text-left text-content',
        clickable && 'cursor-pointer hover:border-line focus-visible:outline-2 focus-visible:outline-teal-400',
      )}
    >
      {loading ? (
        <div className="space-y-3" aria-busy="true">
          <div className="h-3 w-24 animate-pulse rounded bg-subtle motion-reduce:animate-none" />
          <div className="h-8 w-16 animate-pulse rounded bg-subtle motion-reduce:animate-none" />
        </div>
      ) : !item ? (
        <EmptyState text="Data belum tersedia" />
      ) : (
        <>
          <div className="flex items-start justify-between gap-3">
            <p className="text-sm text-muted">{item.label}</p>
            <span className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-lg', tone.soft)}>
              <Icon className={cn('h-4 w-4', tone.text)} aria-hidden />
            </span>
          </div>
          <div className="mt-3">
            <p className="text-3xl font-semibold tabular-nums text-content">{fmtKpi(item.value, item.unit)}</p>
            <p className="mt-1 flex min-h-4 flex-wrap items-center gap-x-2 text-xs text-muted">
              {delta != null && (
                <span className={cn('inline-flex items-center gap-0.5 font-medium', good ? 'text-emerald-800 dark:text-emerald-300' : 'text-rose-800 dark:text-rose-300')}>
                  {delta >= 0 ? <ArrowUpRight className="h-3 w-3" aria-hidden /> : <ArrowDownRight className="h-3 w-3" aria-hidden />}
                  {Math.abs(delta)}%
                </span>
              )}
              {item.hint}
            </p>
          </div>
        </>
      )}
    </Tag>
  )
}
