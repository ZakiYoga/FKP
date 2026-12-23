import type { RankItem } from '@/types/dashboard'
import { fmtKpi } from '../lib/format'
import { EmptyState, WidgetShell } from './shared'

/** Peringkat dengan bilah relatif. Nilai mengikuti `unit` tiap item. */
export function RankingCard({ title, data, loading }: { title: string; data?: RankItem[]; loading?: boolean }) {
  const max = Math.max(1, ...(data ?? []).map((d) => d.value))
  return (
    <WidgetShell title={title} loading={loading}>
      {!data?.length ? (
        <EmptyState />
      ) : (
        <ol className="space-y-3">
          {data.map((d, i) => (
            <li key={d.key}>
              <div className="flex items-baseline justify-between gap-3">
                <p className="min-w-0 truncate text-sm text-content">
                  <span className="mr-2 tabular-nums text-muted">{i + 1}</span>
                  {d.label}
                </p>
                <p className="shrink-0 text-sm font-medium tabular-nums text-content">{fmtKpi(d.value, d.unit ?? 'angka')}</p>
              </div>
              <div className="mt-1 h-1.5 rounded-full bg-subtle" aria-hidden>
                <div className="h-full rounded-full bg-teal-400" style={{ width: `${(d.value / max) * 100}%` }} />
              </div>
              {(d.sublabel || d.secondary) && <p className="mt-0.5 text-xs text-muted">{[d.sublabel, d.secondary].filter(Boolean).join(', ')}</p>}
            </li>
          ))}
        </ol>
      )}
    </WidgetShell>
  )
}
