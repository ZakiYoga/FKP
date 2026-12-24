import type { CalendarFkp, DashboardAnalytics, DashboardRole, DashboardSummary } from '@/types/dashboard'
import { validatePeriod, type Periode } from '@/pages/dashboard/lib/period'
import { DashboardApiError, dashboardGet, normalizeAnalytics, normalizeCalendar, normalizeSummary } from './dashboardClient'

/**
 * Halaman referensi (data contoh) hanya ada bila VITE_DASHBOARD_MOCK=true.
 * Selain itu kode mock tidak ikut ter-bundle. Halaman utama selalu memakai API.
 */
export const DASHBOARD_PREVIEW_ENABLED = import.meta.env.VITE_DASHBOARD_MOCK === 'true'

const BULAN_RE = /^\d{4}-(0[1-9]|1[0-2])$/
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

export const dashboardApi = {
  /** GET /dashboard/summary. `role` hanya dipakai data contoh, tidak dikirim ke server. */
  summary: async (role: DashboardRole, mock: boolean, signal?: AbortSignal): Promise<DashboardSummary> => {
    if (DASHBOARD_PREVIEW_ENABLED && mock) {
      const { buildMockSummary } = await import('@/pages/dashboard/mock/buildSummary')
      await wait(450)
      return normalizeSummary(buildMockSummary(role))
    }
    return normalizeSummary(await dashboardGet<unknown>('/dashboard/summary', { signal }))
  },

  /** GET /dashboard/analytics?dari=&sampai= (maksimal 92 hari) */
  analytics: async (role: DashboardRole, periode: Periode, mock: boolean, signal?: AbortSignal): Promise<DashboardAnalytics> => {
    const err = validatePeriod(periode)
    if (err) throw new DashboardApiError('validation', err)
    if (DASHBOARD_PREVIEW_ENABLED && mock) {
      const { buildMockAnalytics } = await import('@/pages/dashboard/mock/buildSummary')
      await wait(350)
      return normalizeAnalytics(buildMockAnalytics(role, periode))
    }
    return normalizeAnalytics(await dashboardGet<unknown>('/dashboard/analytics', { params: { dari: periode.dari, sampai: periode.sampai }, signal }))
  },

  /** GET /dashboard/calendar?bulan=YYYY-MM */
  calendar: async (role: DashboardRole, bulan: string, mock: boolean, signal?: AbortSignal): Promise<CalendarFkp[]> => {
    if (!BULAN_RE.test(bulan)) {
      throw new DashboardApiError('validation', `Format bulan harus YYYY-MM, diterima "${bulan}".`)
    }
    if (DASHBOARD_PREVIEW_ENABLED && mock) {
      const { buildMockCalendar } = await import('@/pages/dashboard/mock/buildSummary')
      await wait(250)
      return normalizeCalendar(buildMockCalendar(role, bulan))
    }
    return normalizeCalendar(await dashboardGet<unknown>('/dashboard/calendar', { params: { bulan }, signal }))
  },
}