import { useEffect, useState } from 'react'
import { CheckCircle2, ChevronRight } from 'lucide-react'
import type { Queue, QueueItem } from '@/types/dashboard'
import { ROUTES } from '../constants'
import { cn, ageHours, fmtAgo } from '../lib/format'
import { useNow } from '../lib/useNow'
import { AgeChip, EmptyState, StatusBadge, WidgetShell } from './shared'

export interface NamedQueue extends Queue {
  key: string
  /** 'recent' = daftar terbaru: tampilkan "x lalu" (bukan umur/SLA) dan sembunyikan jumlah di tab. */
  variant?: 'recent'
}

export function itemHref(item: QueueItem): string | undefined {
  return item.href ?? (item.ref === 'fkp' ? ROUTES.fkpDetail(item.id) : undefined)
}

/** Antrian kerja bertab: apa yang sedang menunggu tindakan role ini. */
export function QueueCard({
  title,
  queues,
  loading,
  onOpen,
}: {
  title: string
  queues?: NamedQueue[]
  loading?: boolean
  onOpen?: (href: string) => void
}) {
  const now = useNow()
  const list = queues ?? []
  const [active, setActive] = useState<string | null>(null)
  const firstBusy = (list.find((q) => q.variant !== 'recent' && q.total > 0) ?? list.find((q) => q.variant !== 'recent') ?? list[0])?.key ?? null
  useEffect(() => {
    if (active && !list.some((q) => q.key === active)) setActive(null)
  }, [list, active])
  const current = list.find((q) => q.key === (active ?? firstBusy)) ?? list[0]

  return (
    <WidgetShell title={title} loading={loading} bodyClassName="flex flex-col">
      {!list.length ? (
        <EmptyState text="Data belum tersedia" />
      ) : (
        <>
          <div role="tablist" aria-label={title} className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-2">
            {list.map((q) => {
              const on = q.key === current?.key
              return (
                <button
                  key={q.key}
                  role="tab"
                  type="button"
                  aria-selected={on}
                  onClick={() => setActive(q.key)}
                  className={cn(
                    'flex shrink-0 items-center gap-2 rounded-lg border px-3 py-1.5 text-sm focus-visible:outline-2 focus-visible:outline-teal-400',
                    on ? 'bg-content text-page' : 'text-muted hover:bg-subtle',
                  )}
                >
                  {q.label}
                  {q.variant !== 'recent' && (
                    <span className={cn('rounded-md px-1.5 text-xs tabular-nums', on ? 'bg-page/20' : q.total ? 'bg-subtle text-muted' : 'text-muted')}>{q.total}</span>
                  )}
                </button>
              )
            })}
          </div>
          {current?.hint && <p className="mb-2 text-xs text-muted">{current.hint}</p>}
          {!current || current.items.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-1 py-8 text-center">
              <CheckCircle2 className="h-6 w-6 text-emerald-400" aria-hidden />
              <p className="text-sm text-muted">{current?.variant === 'recent' ? 'Belum ada FKP' : 'Tidak ada yang menunggu di sini'}</p>
            </div>
          ) : (
            <div className="relative h-80 xl:h-auto xl:min-h-40 xl:flex-1">
              <ul className="absolute inset-y-0 -inset-x-2 divide-y divide-line overflow-y-auto" role="tabpanel">
                {current.items.map((item) => {
                  const href = itemHref(item)
                  const hours = ageHours(item.since, now)

                  return (
                    <li key={`${item.ref}-${item.id}`}>
                      <button
                        type="button"
                        disabled={!href}
                        onClick={() => href && onOpen?.(href)}
                        className="flex w-full items-center gap-3 rounded-lg px-2 py-2.5 text-left hover:bg-subtle focus-visible:outline-2 focus-visible:outline-teal-400 disabled:cursor-default"
                      >
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <span className="text-sm font-medium text-content">
                              {item.nomor}
                            </span>

                            {item.status && <StatusBadge status={item.status} />}

                            {item.badge && (
                              <span
                                className={cn(
                                  'text-xs',
                                  item.badge === 'Siap ditutup'
                                    ? 'font-medium text-emerald-800 dark:text-emerald-300'
                                    : 'text-muted',
                                )}
                              >
                                {item.badge}
                              </span>
                            )}
                          </span>

                          <span className="block truncate text-sm text-muted">
                            {item.judul}
                          </span>

                          {item.subjudul && (
                            <span className="block truncate text-xs text-muted">
                              {item.subjudul}
                            </span>
                          )}

                          {item.blocker && (
                            <span className="block text-xs text-amber-800 dark:text-amber-300">
                              Tertahan: {item.blocker}
                            </span>
                          )}
                        </span>

                        {current.variant === 'recent' ? (
                          <span className="shrink-0 text-xs tabular-nums text-muted">
                            {fmtAgo(item.since, now)}
                          </span>
                        ) : (
                          <AgeChip hours={hours} slaJam={item.sla_jam} />
                        )}

                        {href && (
                          <ChevronRight
                            className="h-4 w-4 shrink-0 text-muted"
                            aria-hidden
                          />
                        )}
                      </button>
                    </li>
                  )
                })}
              </ul>
            </div>
          )}
          {current && current.variant !== 'recent' && current.total > current.items.length && (
            <button type="button" onClick={() => onOpen?.(ROUTES.fkpList)} className="mt-2 self-start text-xs font-medium text-teal-800 dark:text-teal-300 hover:underline focus-visible:outline-2 focus-visible:outline-teal-400">
              Menampilkan {current.items.length} terlama dari {current.total}. Lihat semua
            </button>
          )}
        </>
      )}
    </WidgetShell>
  )
}
