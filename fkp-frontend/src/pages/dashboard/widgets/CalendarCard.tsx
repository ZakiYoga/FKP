import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Info } from 'lucide-react'
import { Modal, HoverCard, ActionIcon, Text } from '@mantine/core'
import { useMediaQuery } from '@mantine/hooks'
import type { CalendarFkp, DashboardRole } from '@/types/dashboard'
import { useDashboardCalendar } from '@/hooks/useDashboard'
import { JALUR_META, ROUTES } from '../constants'
import { DAY_SHORT, buildMonthGrid, cn, dayKey, fmtClock, fmtDayKeyLong, monthKeyOf, monthLabel, shiftMonth } from '../lib/format'
import { EmptyState, StatusBadge, WidgetShell } from './shared'

// Kelas literal agar terdeteksi Tailwind. Semakin banyak FKP, semakin pekat.
function heat(n: number): string {
  if (n === 0) return 'text-gray-500'
  if (n <= 1) return 'bg-teal-400/15 text-teal-100 hover:bg-teal-400/25'
  if (n <= 3) return 'bg-teal-400/30 text-teal-50 hover:bg-teal-400/40'
  if (n <= 6) return 'bg-teal-400/60 text-gray-900 hover:bg-teal-400/70'
  return 'bg-teal-400 text-gray-900 hover:bg-teal-300'
}

/**
 * Kalender FKP masuk. Klik tanggal yang ada FKP-nya untuk membuka popup
 * berisi daftar FKP dan jam masuknya (WIB), diurutkan dari yang paling awal.
 */
export function CalendarCard({
  role,
  title = 'Kalender FKP masuk',
  onOpen,
}: {
  role: DashboardRole | null
  title?: string
  onOpen?: (href: string) => void
}) {
  const todayKey = dayKey(Date.now())
  const [month, setMonth] = useState(monthKeyOf(Date.now()))
  const [selected, setSelected] = useState<string | null>(null)
  const { data, isLoading, isError, refetch } = useDashboardCalendar(role, month)
  const mobile = useMediaQuery('(max-width: 640px)')

  const byDay = useMemo(() => {
    const m = new Map<string, CalendarFkp[]>()
    for (const f of data ?? []) {
      const k = dayKey(f.submitted_at)
      m.set(k, [...(m.get(k) ?? []), f])
    }
    for (const list of m.values()) list.sort((a, b) => a.submitted_at.localeCompare(b.submitted_at))
    return m
  }, [data])
  const cells = useMemo(() => buildMonthGrid(month), [month])
  const total = data?.length ?? 0
  const selectedList = selected ? (byDay.get(selected) ?? []) : []

  return (
    <>
      <WidgetShell
        title={title}
        subtitle={isLoading ? 'Memuat' : `${total} FKP pada ${monthLabel(month)}`}
        action={
          <div className="flex items-center gap-1">
            <button type="button" onClick={() => setMonth(shiftMonth(month, -1))} aria-label="Bulan sebelumnya" className="rounded-md p-1.5 text-gray-400 hover:bg-gray-700 focus-visible:outline-2 focus-visible:outline-teal-400">
              <ChevronLeft className="h-4 w-4" aria-hidden />
            </button>
            <button type="button" onClick={() => setMonth(monthKeyOf(Date.now()))} className="rounded-md px-2 py-1 text-xs font-medium text-gray-300 hover:bg-gray-700 focus-visible:outline-2 focus-visible:outline-teal-400">
              Hari ini
            </button>
            <button type="button" onClick={() => setMonth(shiftMonth(month, 1))} aria-label="Bulan berikutnya" className="rounded-md p-1.5 text-gray-400 hover:bg-gray-700 focus-visible:outline-2 focus-visible:outline-teal-400">
              <ChevronRight className="h-4 w-4" aria-hidden />
            </button>
          </div>
        }
      >
        {isError ? (
          <div className="flex flex-col items-center gap-2 py-8 text-center">
            <p className="text-sm text-gray-300">Kalender gagal dimuat. Periksa koneksi, lalu coba lagi.</p>
            <button type="button" onClick={() => refetch()} className="rounded-md bg-gray-100 px-3 py-1.5 text-sm font-medium text-gray-900 hover:bg-white focus-visible:outline-2 focus-visible:outline-teal-400">
              Muat ulang
            </button>
          </div>
        ) : (
          <div aria-busy={isLoading}>
            <div className="flex items-center justify-between">
              <p className="mb-2 text-sm font-medium text-gray-100">{monthLabel(month)}</p>
              <HoverCard width={300} position="bottom-end" withArrow shadow="md" openDelay={100} closeDelay={100}>
                <HoverCard.Target>
                  <ActionIcon variant="subtle" color="gray" size="sm" aria-label="Penjelasan kalender">
                    <Info className="h-4 w-4" />
                  </ActionIcon>
                </HoverCard.Target>
                <HoverCard.Dropdown>
                  <Text size="xs">
                    Angka kecil di tiap tanggal = jumlah FKP masuk.
                  </Text>
                </HoverCard.Dropdown>
              </HoverCard>
            </div>
            <div className="grid grid-cols-7 gap-1" role="grid" aria-label={monthLabel(month)}>
              {cells.map((c) => {
                const n = c.inMonth ? (byDay.get(c.key)?.length ?? 0) : 0
                const isToday = c.key === todayKey
                return (
                  <button
                    key={c.key}
                    type="button"
                    role="gridcell"
                    disabled={n === 0}
                    onClick={() => setSelected(c.key)}
                    aria-label={`${fmtDayKeyLong(c.key)}, ${n} FKP masuk`}
                    className={cn(
                      'relative flex aspect-square min-h-9 flex-col items-center justify-center rounded-lg text-sm tabular-nums focus-visible:outline-2 focus-visible:outline-teal-400 disabled:cursor-default',
                      c.inMonth ? heat(n) : 'text-gray-600',
                      isToday && 'ring-2 ring-gray-100 ring-offset-1 ring-offset-gray-800',
                    )}
                  >
                    {c.day}
                    {n > 0 && <span className="text-[10px] leading-none opacity-80">{n > 9 ? '9+' : n}</span>}
                  </button>
                )
              })}
            </div>
          </div>
        )}
      </WidgetShell>

      <Modal
        opened={!!selected}
        onClose={() => setSelected(null)}
        fullScreen={!!mobile}
        size="lg"
        title={
          <span className="block">
            <span className="block text-base font-semibold text-gray-50">{selected ? fmtDayKeyLong(selected) : ''}</span>
            <span className="text-sm text-gray-400">{selectedList.length} FKP masuk</span>
          </span>
        }
      >
        {selectedList.length === 0 ? (
          <EmptyState text="Tidak ada FKP masuk pada tanggal ini" />
        ) : (
          <ul className="divide-y divide-gray-700">
            {selectedList.map((f) => (
              <li key={f.id}>
                <button
                  type="button"
                  onClick={() => {
                    setSelected(null)
                    onOpen?.(ROUTES.fkpDetail(f.id))
                  }}
                  className="flex w-full items-start gap-4 px-1 py-3 text-left hover:bg-gray-700/50 focus-visible:outline-2 focus-visible:outline-teal-400"
                >
                  <span className="w-14 shrink-0 text-right">
                    <span className="block text-base font-semibold tabular-nums text-gray-50">{fmtClock(f.submitted_at)}</span>
                    <span className="text-xs text-gray-400">WIB</span>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium text-gray-50">{f.nomor_fkp}</span>
                      <StatusBadge status={f.status} />
                      {f.jalur && <span className="text-xs text-gray-400">{JALUR_META[f.jalur].label}</span>}
                    </span>
                    {f.judul && <span className="block truncate text-sm text-gray-300">{f.judul}</span>}
                    <span className="block truncate text-xs text-gray-400">{[f.distributor, f.outlet].filter(Boolean).join(', ')}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Modal>
    </>
  )
}
