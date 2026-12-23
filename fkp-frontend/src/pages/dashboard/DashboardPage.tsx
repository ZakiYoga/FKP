import { useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { NativeSelect } from '@mantine/core'
import { AlertCircle, Check, LayoutGrid, Plus, RotateCcw } from 'lucide-react'
import { USE_DASHBOARD_MOCK } from '@/api/dashboard'
import { useDashboardAnalytics, useDashboardSummary } from '@/hooks/useDashboard'
import { useKodeRole } from '@/store/authStore'
import { DASHBOARD_ROLES, type DashboardRole } from '@/types/dashboard'
import { ROLE_META, resolveDashboardRole } from './constants'
import { cn } from './lib/format'
import { WidgetGrid } from './layout/WidgetGrid'
import { useDashboardLayout } from './layout/useDashboardLayout'
import { ROLE_LAYOUTS, needsAnalytics } from './roles/layouts'
import { mergeDashboard } from './lib/view'
import { loadPeriod, periodLabel, savePeriod, type PeriodState } from './lib/period'
import { PeriodFilter } from './widgets/PeriodFilter'
import { WidgetRenderer, type RenderContext } from './widgets/WidgetRenderer'
import { InlineAlert } from './widgets/shared'
import { EmailVerificationBanner } from '@/components/layout/EmailVerificationBanner'

const EMPTY: never[] = []

/**
 * Halaman dashboard. Role diambil dari login; pada mode data contoh tersedia
 * pemilih "Lihat sebagai" (juga lewat ?role=finance) untuk meninjau semua role.
 */
export function DashboardPage() {
  const navigate = useNavigate()
  const kodeRole = useKodeRole()
  const [params, setParams] = useSearchParams()
  const [editing, setEditing] = useState(false)
  const [period, setPeriodState] = useState<PeriodState>(() => loadPeriod())
  const setPeriod = (p: PeriodState) => {
    setPeriodState(p)
    savePeriod(p)
  }

  const ownRole = resolveDashboardRole(kodeRole)
  const preview = USE_DASHBOARD_MOCK ? (params.get('role') as DashboardRole | null) : null
  const role: DashboardRole | null = preview && DASHBOARD_ROLES.includes(preview) ? preview : (ownRole ?? (USE_DASHBOARD_MOCK ? 'admin_ho' : null))

  const defaults = useMemo(() => (role ? ROLE_LAYOUTS[role] : EMPTY), [role])
  const layout = useDashboardLayout(role, defaults)
  const q = useDashboardSummary(role)
  // /analytics hanya dipanggil bila ada widget periodik yang tampil (hemat request).
  const visibleCfgs = useMemo(
    () => layout.items.filter((i) => !i.hidden).flatMap((i) => (layout.cfgById.get(i.id) ? [layout.cfgById.get(i.id)!] : [])),
    [layout.items, layout.cfgById],
  )
  const analyticsOn = needsAnalytics(visibleCfgs)
  const qa = useDashboardAnalytics(role, period.periode, analyticsOn)
  const view = useMemo(() => mergeDashboard(q.data, qa.data), [q.data, qa.data])

  if (!role) {
    return (
      <InlineAlert tone="amber" icon={AlertCircle} title="Dashboard belum tersedia untuk role Anda">
        Role &quot;{kodeRole || '-'}&quot; belum memiliki konfigurasi dashboard. Hubungi admin.
      </InlineAlert>
    )
  }

  const ctx: RenderContext = {
    role,
    view,
    loadingSummary: q.isLoading,
    loadingAnalytics: qa.isLoading,
    fetching: q.isFetching || qa.isFetching,
    updatedAt: q.dataUpdatedAt || undefined,
    onNavigate: (to) => navigate(to),
    onRefresh: () => void q.refetch(),
  }
  const hidden = layout.items.filter((i) => i.hidden)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className={cn('text-lg font-semibold', '')}>Dashboard</h1>
          {USE_DASHBOARD_MOCK && <p className="text-xs text-amber-300">Memakai data contoh, bukan data sebenarnya.</p>}
        </div>
        <div className="flex flex-wrap items-end gap-2">
          {USE_DASHBOARD_MOCK && (
            <NativeSelect
              size="xs"
              label="Lihat sebagai"
              value={role}
              onChange={(e) => {
                const next = new URLSearchParams(params)
                next.set('role', e.currentTarget.value)
                setParams(next, { replace: true })
              }}
              data={DASHBOARD_ROLES.map((r) => ({ value: r, label: ROLE_META[r].label }))}
            />
          )}
          {analyticsOn && <PeriodFilter value={period} onChange={setPeriod} />}
          <button
            type="button"
            onClick={() => setEditing((v) => !v)}
            aria-pressed={editing}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-400',
              editing ? 'bg-gray-100 text-gray-900' : 'border border-gray-600 text-gray-200 hover:bg-gray-700',
            )}
          >
            {editing ? <Check className="h-4 w-4" aria-hidden /> : <LayoutGrid className="h-4 w-4" aria-hidden />}
            {editing ? 'Selesai mengatur' : 'Atur tampilan'}
          </button>
        </div>
      </div>

      {q.isError && (
        <InlineAlert tone="rose" icon={AlertCircle} title={q.error?.code === 'forbidden' ? 'Akses dashboard ditolak' : 'Data dashboard gagal dimuat'}>
          <span className="mr-2">{q.error?.message ?? 'Periksa koneksi, lalu coba lagi.'}</span>
          {q.error?.retryable !== false && (
            <button type="button" className="font-medium text-gray-50 underline" onClick={() => void q.refetch()}>
              Muat ulang
            </button>
          )}
        </InlineAlert>
      )}

      {qa.isError && analyticsOn && (
        <InlineAlert tone="amber" icon={AlertCircle} title="Grafik dan angka periode gagal dimuat">
          <span className="mr-2">{qa.error?.message}</span>
          {qa.error?.retryable !== false && (
            <button type="button" className="font-medium text-gray-50 underline" onClick={() => void qa.refetch()}>
              Coba lagi
            </button>
          )}
        </InlineAlert>
      )}

      {analyticsOn && (
        <p className={cn('text-xs', '')}>
          Periode <span className={cn('font-medium', '')}>{periodLabel(period.periode)}</span> berlaku untuk grafik, peringkat, dan angka periodik. Antrian dan umur selalu menunjukkan kondisi terkini.
        </p>
      )}

      {editing && (
        <div className="rounded-xl border border-dashed border-gray-600 bg-gray-800 p-3 text-sm">
          <p className="text-gray-300">Seret kartu untuk memindahkan. Di layar sentuh, pakai tombol panah. Pengaturan tersimpan di perangkat ini untuk role {ROLE_META[role].label}.</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {hidden.length === 0 ? (
              <span className="text-gray-400">Tidak ada kartu tersembunyi.</span>
            ) : (
              hidden.map((h) => (
                <button
                  key={h.id}
                  type="button"
                  onClick={() => layout.setHidden(h.id, false)}
                  className="inline-flex items-center gap-1 rounded-lg border border-gray-700 px-2.5 py-1 text-gray-300 hover:bg-gray-700/50 focus-visible:outline-2 focus-visible:outline-teal-400"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden />
                  {layout.cfgById.get(h.id)?.type === 'stat' ? `Angka: ${ctx.view?.kpis[String(layout.cfgById.get(h.id)?.source)]?.label ?? h.id}` : layout.cfgById.get(h.id)?.title}
                </button>
              ))
            )}
            <button type="button" onClick={layout.reset} className="ml-auto inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-gray-300 hover:bg-gray-700 focus-visible:outline-2 focus-visible:outline-teal-400">
              <RotateCcw className="h-3.5 w-3.5" aria-hidden />
              Kembalikan ke bawaan
            </button>
          </div>
        </div>
      )}

      <WidgetGrid
        items={layout.items}
        cfgById={layout.cfgById}
        editing={editing}
        renderWidget={(cfg) => <WidgetRenderer cfg={cfg} ctx={ctx} />}
        onMove={layout.move}
        onNudge={layout.nudge}
        onCycleSize={layout.cycleSize}
        onHide={(id) => layout.setHidden(id, true)}
      />
    </div>
  )
}
