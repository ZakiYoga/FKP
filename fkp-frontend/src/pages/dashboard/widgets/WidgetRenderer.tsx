import type { DashboardRole, DashboardView, QueueItem, WidgetConfig } from '@/types/dashboard'
import { isPeriodWidget } from '../lib/view'
import { AgingCard } from './AgingCard'
import { BarCard } from './BarCard'
import { CalendarCard } from './CalendarCard'
import { ClockCard } from './ClockCard'
import { DonutCard } from './DonutCard'
import { QueueCard, type NamedQueue } from './QueueCard'
import { RankingCard } from './RankingCard'
import { RatingCard } from './RatingCard'
import { RecentFkpCard } from './RecentFkpCard'
import { StageFlowCard } from './StageFlowCard'
import { StatCard } from './StatCard'
import { TrendCard } from './TrendCard'
import { WelcomeCard, type WelcomeAction } from './WelcomeCard'
import { KPI_ICON } from './kpiIcons'

export interface RenderContext {
  role: DashboardRole
  /** Gabungan /summary (kondisi sekarang) dan /analytics (periode terpilih). */
  view?: DashboardView
  /** Widget kondisi-sekarang menunggu /summary; widget periodik menunggu /analytics. */
  loadingSummary: boolean
  loadingAnalytics: boolean
  fetching: boolean
  updatedAt?: number
  onNavigate: (to: string) => void
  onRefresh: () => void
}

/**
 * Jembatan config -> komponen. Setiap widget murni presentasional (menerima
 * data lewat props); di sinilah `source` di config diikat ke dataset summary.
 */
export function WidgetRenderer({ cfg, ctx }: { cfg: WidgetConfig; ctx: RenderContext }) {
  const summary = ctx.view
  const loading = isPeriodWidget(cfg) ? ctx.loadingAnalytics : ctx.loadingSummary
  const key = Array.isArray(cfg.source) ? cfg.source[0] : cfg.source
  const props = cfg.props ?? {}

  switch (cfg.type) {
    case 'welcome':
      return (
        <WelcomeCard
          role={ctx.role}
          view={summary}
          loading={ctx.loadingSummary}
          fetching={ctx.fetching}
          updatedAt={ctx.updatedAt}
          actions={props.actions as WelcomeAction[] | undefined}
          onRefresh={ctx.onRefresh}
          onNavigate={ctx.onNavigate}
        />
      )
    case 'stat': {
      const item = key ? summary?.kpis[key] : undefined
      return <StatCard item={item} icon={key ? KPI_ICON[key] : undefined} loading={loading} onClick={item?.href ? () => ctx.onNavigate(item.href!) : undefined} />
    }
    case 'donut':
      return <DonutCard title={cfg.title} data={key ? summary?.categories[key] : undefined} center={props.center as string | undefined} loading={loading} />
    case 'bar':
      return <BarCard title={cfg.title} data={key ? summary?.categories[key] : undefined} horizontal={props.horizontal !== false} loading={loading} />
    case 'trend':
      return (
        <TrendCard
          title={cfg.title}
          data={key ? summary?.series[key] : undefined}
          variant={props.variant === 'bar' ? 'bar' : 'area'}
          unit={props.unit === 'rupiah' ? 'rupiah' : 'angka'}
          loading={loading}
        />
      )
    case 'stages':
      return <StageFlowCard title={cfg.title} data={key ? summary?.stages[key] : undefined} loading={loading} />
    case 'queue': {
      const keys = Array.isArray(cfg.source) ? cfg.source : []
      const queues: NamedQueue[] = keys.flatMap((k) => {
        const q = summary?.queues[k]
        return q ? [{ key: k, ...q }] : []
      })
      // Tab "FKP terbaru": memakai dataset `recent` yang sama (tanpa request tambahan).
      if (props.withRecent && summary?.recent.length) {
        const items: QueueItem[] = summary.recent.map((f) => ({
          id: f.id,
          ref: 'fkp',
          nomor: f.nomor_fkp,
          judul: f.judul,
          subjudul: [f.distributor, f.outlet].filter(Boolean).join(', '),
          status: f.status,
          since: f.tanggal,
        }))
        queues.push({ key: '__terbaru', variant: 'recent', label: 'FKP terbaru', hint: 'Pengajuan terbaru di cakupan Anda', total: items.length, items })
      }
      return <QueueCard title={cfg.title} queues={queues} loading={loading} onOpen={ctx.onNavigate} />
    }
    case 'ranking':
      return <RankingCard title={cfg.title} data={key ? summary?.rankings[key] : undefined} loading={loading} />
    case 'aging':
      return (
        <AgingCard
          title={cfg.title}
          data={key ? summary?.aging[key] : undefined}
          note={key === 'umur_fkp_aktif' ? 'Dihitung sejak masuk ke status sekarang' : 'Dihitung sejak masuk antrian Anda'}
          loading={loading}
        />
      )
    case 'recent':
      return <RecentFkpCard title={cfg.title} data={summary?.recent} loading={loading} onOpen={ctx.onNavigate} />
    case 'rating':
      return <RatingCard title={cfg.title} data={summary?.rating} loading={loading} />
    case 'clock':
      return <ClockCard />
    case 'calendar':
      return <CalendarCard role={ctx.role} title={cfg.title} onOpen={ctx.onNavigate} />
    default:
      return null
  }
}
