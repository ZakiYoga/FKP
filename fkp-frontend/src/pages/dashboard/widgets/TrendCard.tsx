import { Area, AreaChart, Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { useReducedMotion } from '@mantine/hooks'
import type { KpiUnit, TimeSeries } from '@/types/dashboard'
import { TONE_HEX } from '../constants'
import { fmtKpi } from '../lib/format'
import { EmptyState, WidgetShell } from './shared'

/** Deret waktu multi-seri. Rentangnya ditentukan data (mengikuti filter periode halaman). */
export function TrendCard({
  title,
  data,
  variant = 'area',
  unit = 'angka',
  loading,
}: {
  title: string
  data?: TimeSeries
  variant?: 'area' | 'bar'
  unit?: KpiUnit
  loading?: boolean
}) {
  const reduce = useReducedMotion()
  const points = data?.points ?? []
  const fmt = (v: unknown) => fmtKpi(Number(v), unit)
  const axis = { fontSize: 11, fill: 'var(--mantine-color-dimmed)' } as const
  const common = { data: points, margin: { top: 8, right: 8, left: unit === 'rupiah' ? 8 : -20, bottom: 0 } }

  return (
    <WidgetShell title={title} loading={loading}>
      {!data || !points.length ? (
        <EmptyState />
      ) : (
        <div className="h-60" role="img" aria-label={`${title}, ${points.length} titik data`}>
          <ResponsiveContainer width="100%" height="100%">
            {variant === 'area' ? (
              <AreaChart {...common}>
                <CartesianGrid vertical={false} stroke="var(--mantine-color-default-border)" />
                <XAxis dataKey="label" tick={axis} axisLine={false} tickLine={false} interval="preserveStartEnd" minTickGap={18} />
                <YAxis allowDecimals={false} tick={axis} axisLine={false} tickLine={false} tickFormatter={(v) => (unit === 'rupiah' ? fmtKpi(Number(v), 'rupiah') : String(v))} />
                <Tooltip formatter={fmt} />
                <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} />
                {data.series.map((s) => (
                  <Area key={s.key} type="monotone" dataKey={s.key} name={s.label} stroke={TONE_HEX[s.tone]} fill={TONE_HEX[s.tone]} fillOpacity={0.1} strokeWidth={2} dot={false} isAnimationActive={!reduce} />
                ))}
              </AreaChart>
            ) : (
              <BarChart {...common}>
                <CartesianGrid vertical={false} stroke="var(--mantine-color-default-border)" />
                <XAxis dataKey="label" tick={axis} axisLine={false} tickLine={false} interval="preserveStartEnd" minTickGap={18} />
                <YAxis allowDecimals={false} tick={axis} axisLine={false} tickLine={false} tickFormatter={(v) => (unit === 'rupiah' ? fmtKpi(Number(v), 'rupiah') : String(v))} />
                <Tooltip cursor={{ fill: 'var(--mantine-color-default-hover)' }} formatter={fmt} />
                <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} />
                {data.series.map((s) => (
                  <Bar key={s.key} dataKey={s.key} name={s.label} fill={TONE_HEX[s.tone]} radius={[3, 3, 0, 0]} maxBarSize={28} isAnimationActive={!reduce} />
                ))}
              </BarChart>
            )}
          </ResponsiveContainer>
        </div>
      )}
    </WidgetShell>
  )
}
