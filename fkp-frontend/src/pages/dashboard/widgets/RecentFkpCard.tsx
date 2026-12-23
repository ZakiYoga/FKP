import { ChevronRight } from 'lucide-react'
import type { RecentFkp } from '@/types/dashboard'
import { JALUR_META, ROUTES } from '../constants'
import { fmtAgo } from '../lib/format'
import { useNow } from '../lib/useNow'
import { EmptyState, StatusBadge, WidgetShell } from './shared'

/** FKP terbaru: baris bertumpuk di ponsel, kolom rapi di layar lebar. */
export function RecentFkpCard({
  title,
  data,
  loading,
  onOpen,
}: {
  title: string
  data?: RecentFkp[]
  loading?: boolean
  onOpen?: (href: string) => void
}) {
  const now = useNow()
  return (
    <WidgetShell
      title={title}
      loading={loading}
      action={
        <button type="button" onClick={() => onOpen?.(ROUTES.fkpList)} className="text-xs font-medium text-teal-300 hover:underline focus-visible:outline-2 focus-visible:outline-teal-400">
          Lihat semua
        </button>
      }
    >
      {!data?.length ? (
        <EmptyState />
      ) : (
        <ul className="-mx-2 divide-y divide-gray-700">
          {data.map((f) => (
            <li key={f.id}>
              <button
                type="button"
                onClick={() => onOpen?.(ROUTES.fkpDetail(f.id))}
                className="grid w-full grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 rounded-lg px-2 py-2.5 text-left hover:bg-gray-700/50 focus-visible:outline-2 focus-visible:outline-teal-400 md:grid-cols-[8.5rem_1fr_14rem_9.5rem_6rem_1rem]"
              >
                <span className="text-sm font-medium text-gray-50">{f.nomor_fkp}</span>
                <span className="order-3 col-span-2 truncate text-sm text-gray-300 md:order-none md:col-span-1">{f.judul}</span>
                <span className="order-4 col-span-2 truncate text-xs text-gray-400 md:order-none md:col-span-1 md:text-sm">
                  {[f.distributor, f.outlet].filter(Boolean).join(', ')}
                </span>
                <span className="justify-self-end md:justify-self-start">
                  <StatusBadge status={f.status} />
                  {f.jalur && <span className="sr-only">, jalur {JALUR_META[f.jalur].label}</span>}
                </span>
                <span className="order-5 hidden text-right text-xs tabular-nums text-gray-400 md:order-none md:block">{fmtAgo(f.tanggal, now)}</span>
                <ChevronRight className="hidden h-4 w-4 text-gray-500 md:block" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
    </WidgetShell>
  )
}
