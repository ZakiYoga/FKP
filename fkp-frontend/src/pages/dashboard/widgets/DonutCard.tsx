import { useMemo, useState } from 'react'
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts'
import { useReducedMotion } from '@mantine/hooks'
import type { CategoryDatum } from '@/types/dashboard'
import { CHART_PALETTE } from '../constants'
import { cn, fmtNumber } from '../lib/format'
import { EmptyState, WidgetShell } from './shared'

/** Donut generik. Klik item legenda untuk menyembunyikan/menampilkan segmen. */
export function DonutCard({
  title,
  data,
  center = 'total',
  loading,
}: {
  title: string
  data?: CategoryDatum[]
  center?: string
  loading?: boolean
}) {
  const reduce = useReducedMotion()
  const [hidden, setHidden] = useState<Set<string>>(new Set())
  const items = useMemo(
    () => (data ?? []).map((d, i) => ({ ...d, color: d.color ?? CHART_PALETTE[i % CHART_PALETTE.length] })),
    [data],
  )
  const visible = items.filter((d) => !hidden.has(d.key))
  const total = visible.reduce((s, d) => s + d.value, 0)
  const grand = items.reduce((s, d) => s + d.value, 0)
  const toggle = (k: string) =>
    setHidden((p) => {
      const n = new Set(p)
      if (n.has(k)) n.delete(k)
      else n.add(k)
      return n
    })

  return (
    <WidgetShell title={title} loading={loading}>
      {!items.length ? (
        <EmptyState />
      ) : (
        <div className="flex flex-col items-center gap-4 sm:flex-row xl:flex-col 2xl:flex-row">
          <div className="relative h-40 w-40 shrink-0">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={visible} dataKey="value" nameKey="label" innerRadius={50} outerRadius={72} paddingAngle={visible.length > 1 ? 2 : 0} stroke="none" isAnimationActive={!reduce}>
                  {visible.map((d) => (
                    <Cell key={d.key} fill={d.color} />
                  ))}
                </Pie>
                <Tooltip formatter={(v: unknown) => fmtNumber(Number(v))} />
              </PieChart>
            </ResponsiveContainer>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-2xl font-semibold tabular-nums text-gray-50">{fmtNumber(total)}</span>
              <span className="text-xs text-gray-400">{center}</span>
            </div>
          </div>
          <ul className="w-full min-w-0 flex-1 space-y-1">
            {items.map((d) => {
              const off = hidden.has(d.key)
              return (
                <li key={d.key}>
                  <button
                    type="button"
                    onClick={() => toggle(d.key)}
                    aria-pressed={!off}
                    className="flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left text-sm hover:bg-gray-700/50 focus-visible:outline-2 focus-visible:outline-teal-400"
                  >
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: d.color, opacity: off ? 0.25 : 1 }} aria-hidden />
                    <span className={cn('min-w-0 flex-1 truncate', off ? 'text-gray-500 line-through' : 'text-gray-300')}>{d.label}</span>
                    <span className="tabular-nums text-gray-50">{fmtNumber(d.value)}</span>
                    <span className="w-10 text-right text-xs tabular-nums text-gray-400">{grand ? Math.round((d.value / grand) * 100) : 0}%</span>
                  </button>
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </WidgetShell>
  )
}
