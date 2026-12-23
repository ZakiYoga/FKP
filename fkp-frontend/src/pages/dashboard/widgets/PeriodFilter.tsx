import { useMemo, useState } from 'react'
import { CalendarRange, Check, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react'
import { Modal, Popover } from '@mantine/core'
import { useMediaQuery } from '@mantine/hooks'
import { DAY_SHORT, buildMonthGrid, cn, dayKey, fmtDayKeyLong, monthKeyOf, monthLabel, shiftMonth } from '../lib/format'
import {
  MAX_PERIOD_DAYS,
  PRESETS,
  daysInclusive,
  fmtShort,
  periodLabel,
  resolvePreset,
  type PeriodState,
} from '../lib/period'

/**
 * Filter periode: pilih preset, atau klik satu tanggal lalu tanggal berikutnya
 * di kalender. Perubahan baru diterapkan setelah rentang lengkap (preset atau
 * dua tanggal), jadi memilih tidak memicu request di tengah jalan.
 */
export function PeriodFilter({ value, onChange }: { value: PeriodState; onChange: (s: PeriodState) => void }) {
  const [open, setOpen] = useState(false)
  const mobile = useMediaQuery('(max-width: 640px)')
  const choiceLabel = value.choice === 'kustom' ? 'Rentang kustom' : (PRESETS.find((p) => p.key === value.choice)?.label ?? '')

  const apply = (s: PeriodState) => {
    onChange(s)
    setOpen(false)
  }
  const panel = <PeriodPanel value={value} onApply={apply} />

  const trigger = (
    <button
      type="button"
      onClick={() => setOpen((o) => !o)}
      aria-haspopup="dialog"
      aria-expanded={open}
      className="inline-flex items-center gap-2 rounded-lg border border-gray-600 bg-gray-800 px-3 py-1.5 text-sm text-gray-200 hover:bg-gray-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-400"
    >
      <CalendarRange className="h-4 w-4 text-gray-500" aria-hidden />
      <span className="font-medium">{choiceLabel}</span>
      <span className="hidden text-gray-400 sm:inline">{periodLabel(value.periode)}</span>
      <ChevronDown className="h-4 w-4 text-gray-500" aria-hidden />
    </button>
  )

  if (mobile) {
    return (
      <>
        {trigger}
        <Modal opened={open} onClose={() => setOpen(false)} fullScreen title="Pilih periode">
          {panel}
        </Modal>
      </>
    )
  }
  return (
    <Popover opened={open} onChange={setOpen} position="bottom-end" width={356} shadow="md" trapFocus>
      <Popover.Target>{trigger}</Popover.Target>
      <Popover.Dropdown aria-label="Pilih periode">{panel}</Popover.Dropdown>
    </Popover>
  )
}

function PeriodPanel({ value, onApply }: { value: PeriodState; onApply: (s: PeriodState) => void }) {
  const today = dayKey(Date.now())
  const [month, setMonth] = useState(monthKeyOf(`${value.periode.sampai}T12:00:00+07:00`))
  const [anchor, setAnchor] = useState<string | null>(null)
  const [hover, setHover] = useState<string | null>(null)
  const cells = useMemo(() => buildMonthGrid(month), [month])

  // Rentang yang disorot: pratinjau (anchor..hover) saat memilih, selain itu rentang aktif.
  const shown = anchor ? (hover ? sorted(anchor, hover) : { dari: anchor, sampai: anchor }) : value.periode

  const pick = (k: string) => {
    if (!anchor) {
      setAnchor(k)
      return
    }
    const r = sorted(anchor, k)
    setAnchor(null)
    setHover(null)
    onApply({ choice: 'kustom', periode: r })
  }
  const blocked = (k: string) => k > today || (!!anchor && daysInclusive(...(sortedArr(anchor, k))) > MAX_PERIOD_DAYS)

  return (
    <div className="space-y-4">
      <ul className="grid grid-cols-2 gap-1" aria-label="Periode cepat">
        {PRESETS.map((p) => {
          const on = value.choice === p.key
          return (
            <li key={p.key}>
              <button
                type="button"
                onClick={() => onApply({ choice: p.key, periode: resolvePreset(p.key) })}
                aria-pressed={on}
                className={cn(
                  'flex w-full items-center justify-between rounded-lg px-3 py-1.5 text-left text-sm focus-visible:outline-2 focus-visible:outline-teal-400',
                  on ? 'bg-gray-100 text-gray-900' : 'text-gray-300 hover:bg-gray-700',
                )}
              >
                {p.label}
                {on && <Check className="h-3.5 w-3.5" aria-hidden />}
              </button>
            </li>
          )
        })}
      </ul>

      <div>
        <p className="mb-1 text-sm font-medium text-gray-100">Atau pilih tanggal sendiri</p>
        <p className="mb-2 text-xs text-gray-400" aria-live="polite">
          {anchor ? `Mulai ${fmtShort(anchor, true)}. Sekarang pilih tanggal akhir (maksimal ${MAX_PERIOD_DAYS} hari).` : 'Klik tanggal awal, lalu klik tanggal akhir.'}
        </p>
        <div className="mb-1 flex items-center justify-between">
          <button type="button" onClick={() => setMonth(shiftMonth(month, -1))} aria-label="Bulan sebelumnya" className="rounded-md p-1.5 text-gray-400 hover:bg-gray-700 focus-visible:outline-2 focus-visible:outline-teal-400">
            <ChevronLeft className="h-4 w-4" aria-hidden />
          </button>
          <span className="text-sm font-medium text-gray-100">{monthLabel(month)}</span>
          <button type="button" disabled={month >= monthKeyOf(Date.now())} onClick={() => setMonth(shiftMonth(month, 1))} aria-label="Bulan berikutnya" className="rounded-md p-1.5 text-gray-400 hover:bg-gray-700 focus-visible:outline-2 focus-visible:outline-teal-400 disabled:opacity-30">
            <ChevronRight className="h-4 w-4" aria-hidden />
          </button>
        </div>
        <div className="grid grid-cols-7 text-center text-xs text-gray-400" aria-hidden>
          {DAY_SHORT.map((d) => (
            <span key={d} className="py-1">{d}</span>
          ))}
        </div>
        <div className="grid grid-cols-7" role="grid" aria-label={monthLabel(month)}>
          {cells.map((c) => {
            const inRange = c.key >= shown.dari && c.key <= shown.sampai
            const edge = c.key === shown.dari || c.key === shown.sampai
            const off = blocked(c.key)
            return (
              <button
                key={c.key}
                type="button"
                role="gridcell"
                disabled={off}
                aria-selected={inRange}
                aria-label={fmtDayKeyLong(c.key)}
                onClick={() => pick(c.key)}
                onMouseEnter={() => anchor && setHover(c.key)}
                onFocus={() => anchor && setHover(c.key)}
                className={cn(
                  'flex h-9 items-center justify-center text-sm tabular-nums focus-visible:relative focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-teal-400 disabled:cursor-not-allowed',
                  !c.inMonth && 'text-gray-600',
                  c.inMonth && !inRange && !off && 'text-gray-100 hover:bg-gray-700',
                  off && 'text-gray-600 line-through',
                  inRange && !edge && 'bg-teal-400/15 text-teal-100',
                  edge && 'rounded-lg bg-teal-400 font-medium text-gray-900',
                  c.key === today && !edge && 'font-semibold underline underline-offset-4',
                )}
              >
                {c.day}
              </button>
            )
          })}
        </div>
        {anchor && (
          <button type="button" onClick={() => { setAnchor(null); setHover(null) }} className="mt-2 text-xs font-medium text-gray-300 underline focus-visible:outline-2 focus-visible:outline-teal-400">
            Batal memilih tanggal
          </button>
        )}
      </div>
    </div>
  )
}

const sortedArr = (a: string, b: string): [string, string] => (a <= b ? [a, b] : [b, a])
const sorted = (a: string, b: string) => {
  const [dari, sampai] = sortedArr(a, b)
  return { dari, sampai }
}
