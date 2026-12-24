import { useEffect } from 'react'
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { dashboardApi } from '@/api/dashboard'
import { toDashboardError, type DashboardApiError } from '@/api/dashboardClient'
import type { CalendarFkp, DashboardAnalytics, DashboardRole, DashboardSummary } from '@/types/dashboard'
import { shiftMonth } from '@/pages/dashboard/lib/format'
import type { Periode } from '@/pages/dashboard/lib/period'
import { useDashboardMock } from '@/pages/dashboard/source'

/** `mock` ikut di key agar cache data contoh dan data asli tidak tercampur. */
export const dashboardKeys = {
  all: ['dashboard'] as const,
  summary: (role: DashboardRole | null, mock = false) => [...dashboardKeys.all, 'summary', mock, role] as const,
  /** Hanya nilai primitif di key (tanggal sebagai string), bukan objek, agar key stabil antar-render. */
  analytics: (role: DashboardRole | null, dari: string, sampai: string, mock = false) =>
    [...dashboardKeys.all, 'analytics', mock, role, dari, sampai] as const,
  calendar: (role: DashboardRole | null, bulan: string, mock = false) => [...dashboardKeys.all, 'calendar', mock, role, bulan] as const,
}

/** Interval pembaruan otomatis ringkasan (hanya saat tab terlihat, bawaan TanStack). */
export const DASHBOARD_POLL_MS = 60_000

/** Coba ulang hanya gangguan sementara (jaringan, timeout, 5xx), maksimal 2 kali. */
export function shouldRetry(failureCount: number, error: unknown): boolean {
  return toDashboardError(error).retryable && failureCount < 2
}
export const retryDelay = (attempt: number) => Math.min(1000 * 2 ** attempt, 8000)

/**
 * Ringkasan dashboard untuk role aktif.
 * - dibatalkan otomatis bila komponen unmount / key berganti (AbortSignal)
 * - polling berhenti sendiri bila errornya permanen (401/403/422)
 */
export function useDashboardSummary(role: DashboardRole | null) {
  const mock = useDashboardMock()
  return useQuery<DashboardSummary, DashboardApiError>({
    queryKey: dashboardKeys.summary(role, mock),
    queryFn: ({ signal }) => dashboardApi.summary(role as DashboardRole, mock, signal),
    enabled: !!role,
    staleTime: 30_000,
    refetchInterval: (query) => (query.state.error && !toDashboardError(query.state.error).retryable ? false : DASHBOARD_POLL_MS),
    refetchOnWindowFocus: true,
    retry: shouldRetry,
    retryDelay,
  })
}

/**
 * Data yang mengikuti filter periode. Berbeda dari summary: TIDAK di-polling dan
 * tidak refetch saat jendela fokus; di-cache 5 menit per (dari, sampai).
 * `enabled=false` bila tidak ada widget periodik yang tampil (hemat satu request).
 */
export function useDashboardAnalytics(role: DashboardRole | null, periode: Periode, enabled = true) {
  const mock = useDashboardMock()
  return useQuery<DashboardAnalytics, DashboardApiError>({
    queryKey: dashboardKeys.analytics(role, periode.dari, periode.sampai, mock),
    queryFn: ({ signal }) => dashboardApi.analytics(role as DashboardRole, periode, mock, signal),
    enabled: !!role && enabled,
    staleTime: 5 * 60_000,
    gcTime: 10 * 60_000,
    placeholderData: keepPreviousData,
    refetchInterval: false,
    refetchOnWindowFocus: false,
    retry: shouldRetry,
    retryDelay,
  })
}

/** FKP yang masuk pada satu bulan ('YYYY-MM', hari WIB) untuk widget kalender. */
export function useDashboardCalendar(role: DashboardRole | null, bulan: string) {
  const mock = useDashboardMock()
  const qc = useQueryClient()
  const query = useQuery<CalendarFkp[], DashboardApiError>({
    queryKey: dashboardKeys.calendar(role, bulan, mock),
    queryFn: ({ signal }) => dashboardApi.calendar(role as DashboardRole, bulan, mock, signal),
    enabled: !!role,
    staleTime: 60_000,
    placeholderData: keepPreviousData,
    retry: shouldRetry,
    retryDelay,
  })

  // Setelah bulan ini tampil, siapkan bulan sebelum dan sesudahnya agar navigasi terasa instan.
  const ready = query.isSuccess && !query.isPlaceholderData
  useEffect(() => {
    if (!role || !ready) return
    const id = setTimeout(() => {
      for (const b of [shiftMonth(bulan, -1), shiftMonth(bulan, 1)]) {
        void qc.prefetchQuery({
          queryKey: dashboardKeys.calendar(role, b, mock),
          queryFn: ({ signal }) => dashboardApi.calendar(role, b, mock, signal),
          staleTime: 60_000,
        })
      }
    }, 400)
    return () => clearTimeout(id)
  }, [qc, role, bulan, ready, mock])

  return query
}

/** Tandai seluruh data dashboard basi dan muat ulang yang sedang tampil. */
export function useRefreshDashboard() {
  const qc = useQueryClient()
  return () => qc.invalidateQueries({ queryKey: dashboardKeys.all })
}