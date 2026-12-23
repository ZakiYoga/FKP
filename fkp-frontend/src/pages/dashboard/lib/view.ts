import type { DashboardAnalytics, DashboardSummary, DashboardView, WidgetConfig } from '@/types/dashboard'
import { needsAnalytics } from '../roles/layouts'

/** Gabungkan dua respons menjadi satu pandangan yang dibaca widget. */
export function mergeDashboard(s?: DashboardSummary, a?: DashboardAnalytics): DashboardView | undefined {
  if (!s && !a) return undefined
  return {
    scope_label: s?.scope_label ?? '',
    generated_at: s?.generated_at ?? a?.generated_at ?? new Date().toISOString(),
    kpis: { ...s?.kpis, ...a?.kpis },
    categories: { ...s?.categories, ...a?.categories },
    series: { ...s?.series, ...a?.series },
    queues: s?.queues ?? {},
    rankings: { ...s?.rankings, ...a?.rankings },
    stages: s?.stages ?? {},
    aging: s?.aging ?? {},
    recent: s?.recent ?? [],
    rating: a?.rating ?? s?.rating ?? null,
  }
}

/** Widget ini membaca dari /analytics (mengikuti periode)? */
export const isPeriodWidget = (cfg: WidgetConfig) => needsAnalytics([cfg])
