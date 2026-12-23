import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { useReducedMotion } from '@mantine/hooks'
import type { CategoryDatum } from '@/types/dashboard'
import { TONE_HEX } from '../constants'
import { fmtNumber } from '../lib/format'
import { EmptyState, WidgetShell } from './shared'

/** Bar generik (horizontal untuk label panjang, vertikal untuk kategori pendek). */
export function BarCard({
  title,
  data,
  horizontal = true,
  loading,
}: {
  title: string
  data?: CategoryDatum[]
  horizontal?: boolean
  loading?: boolean
}) {
  const reduce = useReducedMotion()
  const rows = data ?? []
  const height = horizontal ? Math.max(150, rows.length * 34 + 16) : 200

  return (
    <WidgetShell title={title} loading={loading}>
      {!rows.length ? (
        <EmptyState />
      ) : (
        <div style={{ height }} role="img" aria-label={`${title}: ${rows.map((r) => `${r.label} ${r.value}`).join(', ')}`}>
          <ResponsiveContainer width="100%" height="100%">
            {horizontal ? (
              <BarChart data={rows} layout="vertical" margin={{ top: 0, right: 16, left: 0, bottom: 0 }}>
                <CartesianGrid horizontal={false} stroke="var(--mantine-color-default-border)" />
                <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: 'var(--mantine-color-dimmed)' }} axisLine={false} tickLine={false} />
                <YAxis type="category" dataKey="label" width={118} tick={{ fontSize: 12, fill: 'var(--mantine-color-dimmed)' }} axisLine={false} tickLine={false} />
                <Tooltip cursor={{ fill: 'var(--mantine-color-default-hover)' }} formatter={(v: unknown) => fmtNumber(Number(v))} />
                <Bar dataKey="value" name="Jumlah" radius={[0, 4, 4, 0]} barSize={16} isAnimationActive={!reduce}>
                  {rows.map((r) => (
                    <Cell key={r.key} fill={r.color ?? TONE_HEX.teal} />
                  ))}
                </Bar>
              </BarChart>
            ) : (
              <BarChart data={rows} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="var(--mantine-color-default-border)" />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'var(--mantine-color-dimmed)' }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: 'var(--mantine-color-dimmed)' }} axisLine={false} tickLine={false} />
                <Tooltip cursor={{ fill: 'var(--mantine-color-default-hover)' }} formatter={(v: unknown) => fmtNumber(Number(v))} />
                <Bar dataKey="value" name="Jumlah" radius={[4, 4, 0, 0]} maxBarSize={44} isAnimationActive={!reduce}>
                  {rows.map((r) => (
                    <Cell key={r.key} fill={r.color ?? TONE_HEX.indigo} />
                  ))}
                </Bar>
              </BarChart>
            )}
          </ResponsiveContainer>
        </div>
      )}
    </WidgetShell>
  )
}
