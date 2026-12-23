import type { AgingBucket } from '@/types/dashboard'
import { TONE_CLASS } from '../constants'
import { fmtNumber } from '../lib/format'
import { EmptyState, WidgetShell } from './shared'

/** Sebaran umur item di tahap sekarang (4 kelompok). */
export function AgingCard({ title, data, note, loading }: { title: string; data?: AgingBucket[]; note?: string; loading?: boolean }) {
  const total = (data ?? []).reduce((s, d) => s + d.value, 0)
  return (
    <WidgetShell title={title} subtitle={data ? `${fmtNumber(total)} item${note ? `. ${note}` : ''}` : undefined} loading={loading}>
      {!data || total === 0 ? (
        <EmptyState text="Tidak ada item" />
      ) : (
        <ul className="space-y-3">
          {data.map((d) => (
            <li key={d.key}>
              <div className="flex items-baseline justify-between text-sm">
                <span className="text-gray-300">{d.label}</span>
                <span className="font-medium tabular-nums text-gray-50">{fmtNumber(d.value)}</span>
              </div>
              <div className="mt-1 h-2 rounded-full bg-gray-700" aria-hidden>
                <div className={`h-full rounded-full ${TONE_CLASS[d.tone].dot}`} style={{ width: `${(d.value / total) * 100}%` }} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </WidgetShell>
  )
}
