import { Star } from 'lucide-react'
import type { RatingSummary } from '@/types/dashboard'
import { fmtNumber } from '../lib/format'
import { EmptyState, WidgetShell } from './shared'

const ASPEK: [keyof RatingSummary, string][] = [
  ['rata_rata_kecepatan', 'Kecepatan penanganan'],
  ['rata_rata_komunikasi', 'Komunikasi tim'],
  ['rata_rata_solusi', 'Solusi yang diberikan'],
  ['rata_rata_aplikasi', 'Aplikasi FKP'],
]

/** Ringkasan testimoni (rating 1-5) dari FKP yang sudah ditutup. */
export function RatingCard({ title, data, loading }: { title: string; data?: RatingSummary | null; loading?: boolean }) {
  const max = Math.max(1, ...Object.values(data?.distribusi ?? { 1: 0 }))
  return (
    <WidgetShell title={title} subtitle={data ? `${fmtNumber(data.total)} testimoni` : undefined} loading={loading}>
      {!data || data.rata_rata_keseluruhan == null ? (
        <EmptyState text="Belum ada testimoni" />
      ) : (
        <div className="space-y-4">
          <div className="flex items-center gap-3">
            <p className="text-4xl font-semibold tabular-nums text-gray-50">{data.rata_rata_keseluruhan.toFixed(1)}</p>
            <div>
              <div className="flex" role="img" aria-label={`Rating ${data.rata_rata_keseluruhan.toFixed(1)} dari 5`}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <Star key={n} className={`h-4 w-4 ${n <= Math.round(data.rata_rata_keseluruhan ?? 0) ? 'fill-amber-400 text-amber-400' : 'text-gray-500'}`} aria-hidden />
                ))}
              </div>
              <p className="text-xs text-gray-400">Rata-rata keseluruhan</p>
            </div>
          </div>
          <ul className="space-y-1.5">
            {ASPEK.map(([k, label]) => (
              <li key={k} className="flex items-center justify-between text-sm">
                <span className="text-gray-300">{label}</span>
                <span className="font-medium tabular-nums text-gray-50">{(data[k] as number | null)?.toFixed(1) ?? '-'}</span>
              </li>
            ))}
          </ul>
          <div className="space-y-1" aria-label="Sebaran rating">
            {(['5', '4', '3', '2', '1'] as const).map((n) => (
              <div key={n} className="flex items-center gap-2 text-xs text-gray-400">
                <span className="w-3 tabular-nums">{n}</span>
                <div className="h-1.5 flex-1 rounded-full bg-gray-700">
                  <div className="h-full rounded-full bg-amber-400" style={{ width: `${(data.distribusi[n] / max) * 100}%` }} />
                </div>
                <span className="w-6 text-right tabular-nums">{data.distribusi[n]}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </WidgetShell>
  )
}
