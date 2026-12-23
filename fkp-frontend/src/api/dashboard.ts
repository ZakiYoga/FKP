import type { CalendarFkp, DashboardAnalytics, DashboardRole, DashboardSummary } from '@/types/dashboard'
import { validatePeriod, type Periode } from '@/pages/dashboard/lib/period'
import { DashboardApiError, dashboardGet, normalizeAnalytics, normalizeCalendar, normalizeSummary } from './dashboardClient'

/**
 * Mode data contoh. Default AKTIF sampai VITE_DASHBOARD_MOCK=false.
 * Saat false, kode mock tidak ikut ter-bundle (dynamic import di bawah).
 */
export const USE_DASHBOARD_MOCK = import.meta.env.VITE_DASHBOARD_MOCK !== 'false'

const BULAN_RE = /^\d{4}-(0[1-9]|1[0-2])$/
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

export const dashboardApi = {
  /**
   * GET /dashboard/summary
   * KONDISI SAAT INI (antrian, tahap, umur, KPI snapshot); tidak ada parameter periode.
   * Role dan scope diturunkan backend dari token. Parameter `role` hanya
   * dipakai mode contoh (untuk pratinjau role lain) dan TIDAK dikirim ke server.
   */
  summary: async (role: DashboardRole, signal?: AbortSignal): Promise<DashboardSummary> => {
    if (USE_DASHBOARD_MOCK) {
      const { buildMockSummary } = await import('@/pages/dashboard/mock/buildSummary')
      await wait(450)
      return normalizeSummary(buildMockSummary(role))
    }
    return normalizeSummary(await dashboardGet<unknown>('/dashboard/summary', { signal }))
  },

  /**
   * GET /dashboard/analytics?dari=YYYY-MM-DD&sampai=YYYY-MM-DD
   * Data yang mengikuti filter periode (grafik, peringkat, KPI periodik).
   * Tidak di-polling; di-cache menurut (dari, sampai). Maksimal 92 hari.
   */
  analytics: async (role: DashboardRole, periode: Periode, signal?: AbortSignal): Promise<DashboardAnalytics> => {
    const err = validatePeriod(periode)
    if (err) throw new DashboardApiError('validation', err)
    if (USE_DASHBOARD_MOCK) {
      const { buildMockAnalytics } = await import('@/pages/dashboard/mock/buildSummary')
      await wait(350)
      return normalizeAnalytics(buildMockAnalytics(role, periode))
    }
    return normalizeAnalytics(await dashboardGet<unknown>('/dashboard/analytics', { params: { dari: periode.dari, sampai: periode.sampai }, signal }))
  },

  /**
   * GET /dashboard/calendar?bulan=YYYY-MM
   * FKP yang masuk (tanggal_pengajuan, hari WIB) pada bulan itu, tanpa draft.
   */
  calendar: async (role: DashboardRole, bulan: string, signal?: AbortSignal): Promise<CalendarFkp[]> => {
    if (!BULAN_RE.test(bulan)) {
      throw new DashboardApiError('validation', `Format bulan harus YYYY-MM, diterima "${bulan}".`)
    }
    if (USE_DASHBOARD_MOCK) {
      const { buildMockCalendar } = await import('@/pages/dashboard/mock/buildSummary')
      await wait(250)
      return normalizeCalendar(buildMockCalendar(role, bulan))
    }
    return normalizeCalendar(await dashboardGet<unknown>('/dashboard/calendar', { params: { bulan }, signal }))
  },
}
