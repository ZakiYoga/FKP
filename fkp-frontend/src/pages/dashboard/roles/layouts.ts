import type { DashboardRole, WidgetConfig, WidgetSize, WidgetType } from '@/types/dashboard'

/**
 * KONFIGURASI WIDGET PER ROLE
 * --------------------------------------------------------------------------
 * Menambah widget = menambah satu baris di sini + (bila datasetnya baru)
 * mengisi dataset itu di backend. Urutan array = urutan bawaan di grid.
 * Pengguna dapat menggeser/mengubah ukuran/menyembunyikan di mode edit;
 * hasilnya disimpan per role di localStorage.
 */

// ── Pembuat widget ──────────────────────────────────────────────────────────
const w = (
  id: string,
  type: WidgetType,
  title: string,
  size: WidgetSize,
  source?: string | string[],
  props?: Record<string, unknown>,
): WidgetConfig => ({ id, type, title, size, source, props })

const stat = (kpi: string) => w(`stat-${kpi}`, 'stat', kpi, 'xs', kpi)

const welcome = (actions: { label: string; to: string; primary?: boolean }[] = []) =>
  w('welcome', 'welcome', 'Ringkasan', 'lg', undefined, { actions })
const clock = () => w('clock', 'clock', 'Waktu', 'sm')
const calendar = () => w('calendar', 'calendar', 'Kalender FKP masuk', 'sm')
/** Antrian bertab. `withRecent` menambah tab "FKP terbaru" dari dataset `recent` (tanpa request tambahan). */
const queue = (keys: string[], size: WidgetSize = 'lg') =>
  w('queue', 'queue', 'Menunggu tindakan Anda', size, keys, { withRecent: true })
const trendHarian = (size: WidgetSize = 'md') =>
  w('trend-harian', 'trend', 'FKP masuk dan selesai', size, 'trend_harian', { variant: 'area' })
const trendBulanan = (size: WidgetSize = 'full') =>
  w('trend-bulanan', 'trend', 'Tren 6 bulan', size, 'trend_bulanan', { variant: 'bar' })
const donut = (id: string, title: string, source: string, size: WidgetSize = 'sm', center?: string) =>
  w(id, 'donut', title, size, source, { center })
const bar = (id: string, title: string, source: string, size: WidgetSize = 'sm', horizontal = true) =>
  w(id, 'bar', title, size, source, { horizontal })
const stages = (id: string, title: string, source: string, size: WidgetSize = 'md') =>
  w(id, 'stages', title, size, source)
const ranking = (id: string, title: string, source: string, size: WidgetSize = 'sm') =>
  w(id, 'ranking', title, size, source)
const aging = (id: string, title: string, source: string, size: WidgetSize = 'sm') =>
  w(id, 'aging', title, size, source)
const rating = () => w('rating', 'rating', 'Kepuasan pelanggan', 'sm')

const BUAT_FKP = [
  { label: 'Buat FKP', to: '/fkp/baru', primary: true },
  { label: 'Daftar FKP', to: '/fkp' },
]

export const ROLE_LAYOUTS: Record<DashboardRole, WidgetConfig[]> = {
  outlet: [
    welcome(BUAT_FKP),
    clock(),
    stat('perlu_revisi'),
    stat('fkp_aktif'),
    stat('draft'),
    stat('selesai_periode'),
    queue(['perlu_revisi', 'draft_belum_submit', 'testimoni_menunggu']),
    calendar(),
    stages('alur', 'Perjalanan FKP Anda', 'alur_ringkas', 'md'),
    stages('sample', 'Sample yang Anda kirim', 'sample_status', 'md'),
    donut('status', 'Status FKP', 'status_ringkas', 'sm', 'FKP'),
    trendBulanan(),
  ],
  distributor: [
    welcome([...BUAT_FKP, { label: 'Registrasi outlet', to: '/outlet-registrations' }]),
    clock(),
    stat('perlu_revisi'),
    stat('fkp_aktif'),
    stat('outlet_pending'),
    stat('cashback_dibayar_periode'),
    queue(['perlu_revisi', 'draft_belum_submit', 'outlet_menunggu', 'testimoni_menunggu']),
    calendar(),
    ranking('top-outlet', 'FKP per outlet', 'top_outlet'),
    bar('keluhan', 'Jenis keluhan', 'by_jenis_keluhan', 'sm'),
    donut('status', 'Status FKP', 'status_ringkas', 'sm', 'FKP'),
    stages('sj', 'Barang pengganti dalam pengiriman', 'sj_status', 'md'),
    trendHarian(),
  ],
  sc_spv: [
    welcome([...BUAT_FKP, { label: 'Registrasi outlet', to: '/outlet-registrations' }]),
    clock(),
    stat('perlu_revisi'),
    stat('fkp_aktif'),
    stat('outlet_pending'),
    stat('selesai_periode'),
    queue(['perlu_revisi', 'outlet_menunggu']),
    calendar(),
    ranking('top-distributor', 'FKP per distributor binaan', 'top_distributor'),
    donut('status', 'Status FKP', 'status_ringkas', 'sm', 'FKP'),
    bar('keluhan', 'Jenis keluhan', 'by_jenis_keluhan', 'sm'),
    aging('umur', 'Lama FKP di tahap saat ini', 'umur_fkp_aktif', 'md'),
    stages('sample', 'Sample dalam perjalanan', 'sample_status', 'md'),
    trendHarian('full'),
  ],
  apsm: [
    welcome([...BUAT_FKP, { label: 'Registrasi outlet', to: '/outlet-registrations' }]),
    clock(),
    stat('perlu_tindakan'),
    stat('pcs_aktif'),
    stat('sla_terlambat'),
    stat('avg_durasi_pcs'),
    queue(['antrian_review', 'antrian_pcs', 'outlet_menunggu']),
    calendar(),
    stages('pcs', 'Tahap penanganan pcs', 'pcs_tahap', 'md'),
    aging('umur', 'Lama antrian Anda menunggu', 'umur_antrian', 'md'),
    donut('jalur', 'Jalur FKP di area', 'by_jalur', 'sm', 'FKP'),
    ranking('top-distributor', 'FKP per distributor', 'top_distributor'),
    bar('keluhan', 'Jenis keluhan', 'by_jenis_keluhan', 'sm'),
    trendHarian('full'),
  ],
  admin_ho: [
    welcome(),
    clock(),
    stat('perlu_tindakan'),
    stat('sla_terlambat'),
    stat('fkp_aktif'),
    stat('avg_durasi'),
    queue(['antrian_jalur', 'antrian_resolusi', 'antrian_warehouse', 'antrian_tutup']),
    calendar(),
    donut('penghambat', 'Penghambat penutupan FKP', 'penghambat_tutup', 'sm', 'diproses'),
    donut('jalur', 'Jalur FKP', 'by_jalur', 'sm', 'FKP'),
    donut('resolusi', 'Tipe resolusi', 'by_tipe_resolusi', 'sm', 'resolusi'),
    stages('rsm', 'Alur jalur RSM (qty 10 atau kurang)', 'alur_approval_rsm', 'md'),
    stages('direktur', 'Alur jalur Direktur (qty lebih dari 10)', 'alur_approval_direktur', 'md'),
    aging('umur', 'Lama FKP di tahap saat ini', 'umur_fkp_aktif', 'sm'),
    bar('keluhan', 'Jenis keluhan', 'by_jenis_keluhan', 'sm'),
    bar('kemasan', 'Kemasan', 'by_kemasan', 'sm', false),
    ranking('top-distributor', 'Distributor dengan FKP terbanyak', 'top_distributor'),
    ranking('top-produk', 'Produk paling sering dikeluhkan', 'top_produk'),
    rating(),
    trendBulanan('full'),
  ],
  rsm: [
    welcome(),
    clock(),
    stat('perlu_tindakan'),
    stat('sla_terlambat'),
    stat('qty_menunggu'),
    stat('reject_rate'),
    queue(['antrian_rsm_investigasi', 'antrian_rsm_final', 'antrian_rsm_resolusi']),
    calendar(),
    donut('jalur', 'Jalur FKP', 'by_jalur', 'sm', 'FKP'),
    bar('area', 'FKP per area', 'by_area', 'sm'),
    aging('umur', 'Lama antrian Anda menunggu', 'umur_antrian', 'sm'),
    ranking('top-distributor', 'Distributor dengan FKP terbanyak', 'top_distributor'),
    trendBulanan('full'),
    rating(),
  ],
  qc: [
    welcome(),
    clock(),
    stat('perlu_tindakan'),
    stat('sample_menunggu_periksa'),
    stat('catatan_paralel_menunggu'),
    stat('bapkp_belum'),
    queue(['antrian_investigasi', 'antrian_paralel', 'antrian_sample']),
    calendar(),
    stages('sample', 'Perjalanan sample ke QC', 'sample_status', 'lg'),
    donut('sumber', 'Sumber ketidaksesuaian', 'sumber_ketidaksesuaian', 'sm', 'temuan'),
    bar('keluhan', 'Jenis keluhan', 'by_jenis_keluhan', 'sm'),
    ranking('top-produk', 'Produk paling sering dikeluhkan', 'top_produk'),
    aging('umur', 'Lama antrian Anda menunggu', 'umur_antrian', 'sm'),
    trendHarian(),
  ],
  warehouse: [
    welcome(),
    clock(),
    stat('sample_menunggu_terima'),
    stat('sj_siap_dibuat'),
    stat('sj_perjalanan'),
    stat('sj_selesai_periode'),
    queue(['antrian_sample_masuk', 'antrian_sample_serahkan', 'antrian_sj_buat', 'antrian_sj_kirim']),
    calendar(),
    stages('sample', 'Sample masuk (inbound)', 'sample_status', 'md'),
    stages('sj', 'Surat jalan (outbound)', 'sj_status', 'md'),
    bar('ekspedisi', 'Surat jalan per ekspedisi', 'by_ekspedisi', 'sm'),
    ranking('tujuan', 'Tujuan pengiriman terbanyak', 'top_tujuan_sj'),
    aging('umur', 'Lama antrian Anda menunggu', 'umur_antrian', 'sm'),
    w('trend-sj', 'trend', 'Surat jalan dibuat dan diterima', 'full', 'trend_sj_harian', { variant: 'bar' }),
  ],
  direktur: [
    welcome(),
    clock(),
    stat('menunggu_direktur'),
    stat('avg_durasi'),
    stat('reject_rate'),
    stat('rating_rata'),
    queue(['antrian_direktur']),
    calendar(),
    donut('jalur', 'Porsi jalur approval', 'by_jalur', 'sm', 'FKP'),
    bar('area', 'FKP per area', 'by_area', 'sm'),
    bar('keluhan', 'Jenis keluhan', 'by_jenis_keluhan', 'sm'),
    stages('direktur', 'Alur jalur Direktur', 'alur_approval_direktur', 'full'),
    trendBulanan('full'),
    rating(),
    ranking('top-distributor', 'Distributor dengan FKP terbanyak', 'top_distributor'),
    aging('umur', 'Lama FKP di tahap saat ini', 'umur_fkp_aktif', 'sm'),
  ],
  finance: [
    welcome(),
    clock(),
    stat('invoice_menunggu'),
    stat('transfer_menunggu'),
    stat('cashback_outstanding'),
    stat('cashback_dibayar_periode'),
    queue(['antrian_invoice', 'antrian_transfer']),
    calendar(),
    w('trend-cashback', 'trend', 'Cashback 6 bulan', 'lg', 'trend_cashback', { variant: 'bar', unit: 'rupiah' }),
    stages('finance', 'Alur potong tagihan', 'alur_finance', 'md'),
    ranking('cashback', 'Cashback per distributor', 'cashback_per_distributor'),
    aging('umur', 'Lama antrian Anda menunggu', 'umur_antrian', 'sm'),
  ],
}

// ── Dataset yang dibutuhkan sebuah role (kontrak untuk backend) ─────────────
export interface RequiredDatasets {
  kpis: Set<string>
  categories: Set<string>
  series: Set<string>
  queues: Set<string>
  rankings: Set<string>
  stages: Set<string>
  aging: Set<string>
  recent: boolean
  rating: boolean
}

export function requiredDatasets(role: DashboardRole): RequiredDatasets {
  const out: RequiredDatasets = {
    kpis: new Set(),
    categories: new Set(),
    series: new Set(),
    queues: new Set(),
    rankings: new Set(),
    stages: new Set(),
    aging: new Set(),
    recent: false,
    rating: false,
  }
  for (const cfg of ROLE_LAYOUTS[role]) {
    const keys = Array.isArray(cfg.source) ? cfg.source : cfg.source ? [cfg.source] : []
    switch (cfg.type) {
      case 'stat':
        keys.forEach((k) => out.kpis.add(k))
        break
      case 'donut':
      case 'bar':
        keys.forEach((k) => out.categories.add(k))
        break
      case 'trend':
        keys.forEach((k) => out.series.add(k))
        break
      case 'queue':
        keys.forEach((k) => out.queues.add(k))
        if (cfg.props?.withRecent) out.recent = true
        break
      case 'ranking':
        keys.forEach((k) => out.rankings.add(k))
        break
      case 'stages':
        keys.forEach((k) => out.stages.add(k))
        break
      case 'aging':
        keys.forEach((k) => out.aging.add(k))
        break
      case 'recent':
        out.recent = true
        break
      case 'rating':
        out.rating = true
        break
      case 'welcome':
        out.kpis.add('perlu_tindakan')
        out.kpis.add('sla_terlambat')
        break
      default:
        break
    }
  }
  return out
}

// ── Pemisahan respons: kondisi sekarang vs analitik periode ─────────────────
/**
 * Dataset yang MENGIKUTI filter periode dan dikirim lewat /dashboard/analytics.
 * Semua dataset lain adalah kondisi saat ini (snapshot) dan dikirim lewat
 * /dashboard/summary, yang di-polling tiap 60 detik.
 */
export const ANALYTICS_KEYS = {
  kpis: ['selesai_periode', 'cashback_dibayar_periode', 'sj_selesai_periode', 'avg_durasi', 'avg_durasi_pcs', 'reject_rate', 'rating_rata'],
  categories: ['status_ringkas', 'by_jalur', 'by_jenis_keluhan', 'by_kemasan', 'by_area', 'by_tipe_resolusi', 'sumber_ketidaksesuaian', 'by_ekspedisi'],
  series: ['trend_harian', 'trend_bulanan', 'trend_cashback', 'trend_sj_harian'],
  rankings: ['top_distributor', 'top_outlet', 'top_produk', 'cashback_per_distributor', 'top_tujuan_sj'],
} as const

const A = {
  kpis: new Set<string>(ANALYTICS_KEYS.kpis),
  categories: new Set<string>(ANALYTICS_KEYS.categories),
  series: new Set<string>(ANALYTICS_KEYS.series),
  rankings: new Set<string>(ANALYTICS_KEYS.rankings),
}
const sub = (src: Set<string>, keep: (k: string) => boolean) => new Set([...src].filter(keep))

/** Bagi kebutuhan sebuah role menjadi bagian summary dan bagian analytics. */
export function splitDatasets(role: DashboardRole): { summary: RequiredDatasets; analytics: RequiredDatasets } {
  const n = requiredDatasets(role)
  const summary: RequiredDatasets = {
    kpis: sub(n.kpis, (k) => !A.kpis.has(k)),
    categories: sub(n.categories, (k) => !A.categories.has(k)),
    series: new Set(),
    queues: n.queues,
    rankings: new Set(),
    stages: n.stages,
    aging: n.aging,
    recent: n.recent,
    rating: false,
  }
  const analytics: RequiredDatasets = {
    kpis: sub(n.kpis, (k) => A.kpis.has(k)),
    categories: sub(n.categories, (k) => A.categories.has(k)),
    series: n.series,
    queues: new Set(),
    rankings: n.rankings,
    stages: new Set(),
    aging: new Set(),
    recent: false,
    rating: n.rating,
  }
  return { summary, analytics }
}

/** Apakah salah satu widget memerlukan data periode? Bila tidak, /analytics tidak perlu dipanggil. */
export function needsAnalytics(configs: WidgetConfig[]): boolean {
  return configs.some((c) => {
    const keys = Array.isArray(c.source) ? c.source : c.source ? [c.source] : []
    switch (c.type) {
      case 'stat':
        return keys.some((k) => A.kpis.has(k))
      case 'donut':
      case 'bar':
        return keys.some((k) => A.categories.has(k))
      case 'trend':
        return true
      case 'ranking':
        return true
      case 'rating':
        return true
      default:
        return false
    }
  })
}
