import type { StageDatum } from '@/types/dashboard'
import { TONE_CLASS, TONE_HEX } from '../constants'
import { fmtNumber } from '../lib/format'
import { EmptyState, WidgetShell } from './shared'

/**
 * Tahapan berurutan (pcs, sample, surat jalan, alur approval, alur finance).
 * Bilah proporsional di atas, kartu tahap di bawah.
 */
export function StageFlowCard({ title, data, loading }: { title: string; data?: StageDatum[]; loading?: boolean }) {
  const total = (data ?? []).reduce((s, d) => s + d.value, 0)
  return (
    <WidgetShell title={title} subtitle={data ? `${fmtNumber(total)} item` : undefined} loading={loading}>
      {!data?.length ? (
        <EmptyState />
      ) : (
        <div className="space-y-4">
          <div className="flex h-2 overflow-hidden rounded-full bg-gray-700" aria-hidden>
            {data.map((d) =>
              d.value ? <div key={d.key} style={{ width: `${(d.value / total) * 100}%`, background: TONE_HEX[d.tone ?? 'slate'] }} /> : null,
            )}
          </div>
          <ol className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-[repeat(auto-fit,minmax(7.5rem,1fr))]">
            {data.map((d, i) => {
              const t = TONE_CLASS[d.tone ?? 'slate']
              return (
                <li key={d.key} className={`rounded-lg border px-3 py-2 ${d.value ? t.border : 'border-gray-700'} ${d.value ? t.soft : 'bg-gray-800'}`}>
                  <p className={`text-xl font-semibold tabular-nums ${d.value ? t.text : 'text-gray-500'}`}>{fmtNumber(d.value)}</p>
                  <p className="text-xs text-gray-300">
                    <span className="sr-only">Tahap {i + 1}: </span>
                    {d.label}
                  </p>
                  {d.hint && <p className="text-xs text-gray-400">{d.hint}</p>}
                </li>
              )
            })}
          </ol>
        </div>
      )}
    </WidgetShell>
  )
}
