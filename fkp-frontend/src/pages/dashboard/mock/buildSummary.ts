import type {
  AgingBucket,
  DashboardAnalytics,
  CalendarFkp,
  CategoryDatum,
  DashboardRole,
  DashboardSummary,
  KpiItem,
  KpiUnit,
  Queue,
  QueueItem,
  RankItem,
  SampleStatusCode,
  StageDatum,
  TimeSeries,
} from '@/types/dashboard'
import {
  JALUR_META,
  ROUTES,
  STATUS_GROUPS,
  STATUS_META,
  STATUS_ORDER,
  TERMINAL_STATUS,
  TONE_HEX,
} from '../constants'
import {
  MONTH_SHORT,
  ageHours,
  dayKey,
  monthKeyOf,
  parseMonthKey,
  shiftMonth,
} from '../lib/format'
import { splitDatasets, type RequiredDatasets } from '../roles/layouts'
import { daysInclusive, inRange, listDays, previousPeriod, resolvePreset, type Periode } from '../lib/period'
import {
  JENIS_KELUHAN,
  KEMASAN_LABEL,
  PERSONA,
  getMockDataset,
  type MockDataset,
  type MockFkp,
  type MockSample,
} from './data'

const H = 3_600_000
const D = 24 * H
const CREATORS: DashboardRole[] = ['outlet', 'distributor', 'sc_spv', 'apsm']
const SAMPLE_SLA: Record<SampleStatusCode, number | null> = {
  shipped: 72,
  delivered: 24,
  received_by_warehouse: 24,
  forwarded_to_qc: 24,
  under_qc_review: 120,
  examined: null,
  cancelled: null,
}

function distributorArea(ds: MockDataset, distributorId: string) {
  return ds.distributors.find((d) => d.id === distributorId)?.area_id
}

function inScope(role: DashboardRole, f: MockFkp): boolean {
  switch (role) {
    case 'outlet':
      return f.outlet_id !== null && PERSONA.outletIds.includes(f.outlet_id)
    case 'distributor':
      return f.distributor_id === PERSONA.distributorId
    case 'sc_spv':
      return PERSONA.scDistributorIds.includes(f.distributor_id)
    case 'apsm':
      return f.area_id === PERSONA.areaId
    case 'finance':
      return f.tipe_resolusi === 'potong_tagihan' && ['accepted', 'in_process', 'closed'].includes(f.status)
    default:
      return true
  }
}

function scopeLabel(role: DashboardRole, ds: MockDataset): string {
  switch (role) {
    case 'outlet':
      return `${PERSONA.outletIds.length} outlet Anda`
    case 'distributor':
      return ds.distributors.find((d) => d.id === PERSONA.distributorId)?.nama ?? 'Distributor'
    case 'sc_spv':
      return `${PERSONA.scDistributorIds.length} distributor binaan`
    case 'apsm':
      return `Area ${ds.areas.find((a) => a.id === PERSONA.areaId)?.nama}`
    case 'finance':
      return 'FKP potong tagihan'
    default:
      return 'Seluruh area'
  }
}

/** Daftar penghambat penutupan FKP in_process (meniru close_fkp() di backend). */
function tutupBlockers(f: MockFkp): string[] {
  const out: string[] = []
  if (!f.qc_noted) out.push('Menunggu catatan QC')
  if (f.tipe_resolusi === 'potong_tagihan' && !f.diproses_finance) out.push('Menunggu transfer Finance')
  if (f.tipe_resolusi === 'tukar_barang' && f.sj?.status !== 'delivered') out.push('Menunggu surat jalan diterima')
  if (f.metode_fisik === 'dimusnahkan' && !f.ba_ok) out.push('Menunggu BA pemusnahan')
  return out
}

const sinceAsc = (a: QueueItem, b: QueueItem) => new Date(a.since).getTime() - new Date(b.since).getTime()

function computeAll(role: DashboardRole, period: Periode, need: RequiredDatasets): DashboardSummary {
  const ds = getMockDataset()
  const now = Date.now()
  const distName = (id: string) => ds.distributors.find((d) => d.id === id)?.nama ?? '-'
  const outletName = (id: string | null) => (id ? ds.outlets.find((o) => o.id === id)?.nama ?? null : null)

  const mine = ds.fkps.filter((f) => inScope(role, f) && (CREATORS.includes(role) || f.status !== 'draft'))
  const nonDraft = mine.filter((f) => f.status !== 'draft')
  const active = nonDraft.filter((f) => !TERMINAL_STATUS.includes(f.status))
  const mineIds = new Set(mine.map((f) => f.id))
  const globalRole = !CREATORS.includes(role)
  const mySamples = ds.samples.filter((s) => globalRole || mineIds.has(s.fkp_id))
  const mySj = mine.filter((f) => f.sj).map((f) => ({ f, sj: f.sj! }))
  const myRegs = ds.registrations.filter((r) => {
    if (role === 'outlet') return false
    if (role === 'distributor') return r.distributor_id === PERSONA.distributorId
    if (role === 'sc_spv') return PERSONA.scDistributorIds.includes(r.distributor_id)
    if (role === 'apsm') return distributorArea(ds, r.distributor_id) === PERSONA.areaId
    return true
  })

  // Periode terpilih + pembanding sepanjang sama; kohort = FKP yang diajukan dalam periode.
  const prev = previousPeriod(period)
  const anchorMonth = period.sampai.slice(0, 7)
  const cohort = nonDraft.filter((f) => inRange(f.tanggal_pengajuan, period))

  // ── ANTRIAN ───────────────────────────────────────────────────────────────
  const fkpItem = (f: MockFkp, extra: Partial<QueueItem> = {}): QueueItem => ({
    id: f.id,
    ref: 'fkp',
    nomor: f.nomor_fkp,
    judul: f.produk.nama,
    subjudul: [distName(f.distributor_id), outletName(f.outlet_id)].filter(Boolean).join(', '),
    status: f.status,
    since: f.status_since,
    sla_jam: STATUS_META[f.status].slaJam,
    qty: f.total_qty,
    ...extra,
  })
  const sampleItem = (s: MockSample): QueueItem => ({
    id: s.id,
    ref: 'sample',
    nomor: s.nomor_fkp,
    judul: s.produk,
    subjudul: `${distName(s.distributor_id)}, resi ${s.resi} (${s.ekspedisi})`,
    since: s.since,
    sla_jam: SAMPLE_SLA[s.status],
    href: ROUTES.fkpDetail(s.fkp_id),
  })
  const sampleStatuses = (...st: SampleStatusCode[]) => mySamples.filter((s) => st.includes(s.status))

  const full: Record<string, { label: string; hint?: string; items: QueueItem[] }> = {
    perlu_revisi: {
      label: 'Perlu revisi',
      hint: 'Dikembalikan untuk diperbaiki, lalu submit ulang',
      items: mine.filter((f) => f.status === 'need_revision').map((f) => fkpItem(f)),
    },
    draft_belum_submit: {
      label: 'Draft',
      hint: 'Belum disubmit',
      items: mine.filter((f) => f.status === 'draft').map((f) => fkpItem(f, { since: f.created_at })),
    },
    testimoni_menunggu: {
      label: 'Testimoni',
      hint: 'FKP selesai yang belum Anda beri penilaian',
      items: mine
        .filter((f) => f.status === 'closed' && !f.testimoni && ageHours(f.tanggal_selesai!, now) < 45 * 24)
        .map((f) => fkpItem(f, { since: f.tanggal_selesai!, sla_jam: null })),
    },
    outlet_menunggu: {
      label: 'Registrasi outlet',
      hint: 'Outlet baru menunggu persetujuan',
      items: myRegs.map((r) => ({
        id: r.id,
        ref: 'outlet' as const,
        nomor: r.kode,
        judul: r.nama,
        subjudul: distName(r.distributor_id),
        since: r.since,
        sla_jam: 48,
        href: ROUTES.registrasiOutlet,
      })),
    },
    antrian_review: {
      label: 'Review APSM',
      hint: 'Periksa, rekomendasikan, atau minta revisi',
      items: mine.filter((f) => f.status === 'submitted').map((f) => fkpItem(f)),
    },
    antrian_pcs: {
      label: 'Penanganan pcs',
      hint: 'Majukan tahap hingga selesai',
      items: mine
        .filter((f) => f.status === 'pcs_ditangani_apsm')
        .map((f) =>
          fkpItem(f, {
            badge: !f.pcs_tahap ? 'Belum disentuh' : f.pcs_tahap === 'dalam_pengajuan' ? 'Dalam pengajuan' : 'Dalam proses',
          }),
        ),
    },
    antrian_jalur: {
      label: 'Tetapkan jalur',
      hint: 'Jalur ditentukan dari total qty klaim (batas 10)',
      items: mine
        .filter((f) => f.status === 'apsm_reviewed')
        .map((f) => fkpItem(f, { badge: f.total_qty > 10 ? 'Jalur Direktur' : 'Jalur RSM' })),
    },
    antrian_resolusi: {
      label: 'Resolusi',
      hint: 'Buat resolusi atau ajukan approval resolusi',
      items: mine
        .filter((f) => (f.status === 'rsm_approval_final' && !f.resolusi_ada) || f.status === 'investigated')
        .map((f) => fkpItem(f, { badge: f.status === 'investigated' ? 'Ajukan approval resolusi' : 'Resolusi belum dibuat' })),
    },
    antrian_warehouse: {
      label: 'Teruskan ke Warehouse',
      hint: 'Tukar barang yang belum diteruskan',
      items: mine
        .filter((f) => ['accepted', 'in_process'].includes(f.status) && f.tipe_resolusi === 'tukar_barang' && !f.diteruskan_warehouse)
        .map((f) => fkpItem(f)),
    },
    antrian_tutup: {
      label: 'Penutupan',
      hint: 'Siap ditutup atau masih tertahan',
      items: mine
        .filter((f) => f.status === 'in_process')
        .map((f) => {
          const b = tutupBlockers(f)
          return fkpItem(f, { blocker: b[0] ?? null, badge: b.length === 0 ? 'Siap ditutup' : b.length > 1 ? `+${b.length - 1} lainnya` : undefined })
        })
        .sort((a, b) => Number(!!a.blocker) - Number(!!b.blocker)),
    },
    antrian_rsm_investigasi: {
      label: 'Approval investigasi',
      items: mine.filter((f) => f.status === 'rsm_approval_investigasi').map((f) => fkpItem(f)),
    },
    antrian_rsm_final: {
      label: 'Approval akhir',
      hint: 'Jalur RSM: RSM adalah approval terakhir',
      items: mine
        .filter((f) => f.status === 'rsm_approval_final')
        .map((f) => fkpItem(f, { blocker: f.resolusi_ada ? null : 'Menunggu resolusi dari Admin HO' })),
    },
    antrian_rsm_resolusi: {
      label: 'Approval resolusi',
      items: mine.filter((f) => f.status === 'rsm_approval_resolusi').map((f) => fkpItem(f)),
    },
    antrian_investigasi: {
      label: 'Investigasi',
      hint: 'Wajib setelah semua sample selesai diperiksa',
      items: mine
        .filter((f) => f.status === 'in_investigation')
        .map((f) => {
          const open = mySamples.filter((s) => s.fkp_id === f.id && !['examined', 'cancelled'].includes(s.status)).length
          return fkpItem(f, { badge: open ? `${open} sample belum diperiksa` : undefined })
        }),
    },
    antrian_paralel: {
      label: 'Catatan paralel',
      hint: 'Jalur RSM: wajib terisi sebelum FKP bisa ditutup',
      items: mine
        .filter((f) => f.jalur === 'approval_rsm' && ['rsm_approval_final', 'accepted', 'in_process'].includes(f.status) && !f.qc_noted)
        .map((f) => fkpItem(f, { badge: f.status === 'in_process' ? 'Menahan penutupan' : undefined })),
    },
    antrian_sample: {
      label: 'Sample diperiksa',
      items: sampleStatuses('forwarded_to_qc', 'under_qc_review').map(sampleItem),
    },
    antrian_sample_masuk: {
      label: 'Sample masuk',
      hint: 'Terima dan catat tanda terima',
      items: sampleStatuses('delivered').map(sampleItem),
    },
    antrian_sample_serahkan: {
      label: 'Serahkan ke QC',
      items: sampleStatuses('received_by_warehouse').map(sampleItem),
    },
    antrian_sj_buat: {
      label: 'Buat surat jalan',
      hint: 'Sudah diteruskan Admin HO',
      items: mine
        .filter((f) => f.status === 'accepted' && f.tipe_resolusi === 'tukar_barang' && f.diteruskan_warehouse)
        .map((f) => fkpItem(f)),
    },
    antrian_sj_kirim: {
      label: 'Kirim barang',
      hint: 'Surat jalan terbit, belum diserahkan ke ekspedisi',
      items: mySj
        .filter(({ sj }) => sj.status === 'issued')
        .map(({ f, sj }) => fkpItem(f, { since: sj.since, sla_jam: 48, badge: sj.ekspedisi })),
    },
    antrian_direktur: {
      label: 'Menunggu keputusan',
      items: mine.filter((f) => f.status === 'direktur_approval').map((f) => fkpItem(f, { badge: `${f.total_qty} ${f.kemasan}` })),
    },
    antrian_invoice: {
      label: 'Terbitkan invoice',
      items: mine
        .filter((f) => f.status === 'accepted' && f.tipe_resolusi === 'potong_tagihan')
        .map((f) => fkpItem(f, { badge: f.persentase ? `Kompensasi ${f.persentase}%` : undefined })),
    },
    antrian_transfer: {
      label: 'Konfirmasi transfer',
      items: mine
        .filter((f) => f.status === 'in_process' && f.tipe_resolusi === 'potong_tagihan' && !f.diproses_finance)
        .map((f) => fkpItem(f, { nilai: f.nilai_cashback ?? undefined })),
    },
  }
  for (const q of Object.values(full)) q.items.sort(sinceAsc)

  const ACTION: Record<DashboardRole, string[]> = {
    outlet: ['perlu_revisi', 'draft_belum_submit'],
    distributor: ['perlu_revisi', 'draft_belum_submit', 'outlet_menunggu'],
    sc_spv: ['perlu_revisi', 'outlet_menunggu'],
    apsm: ['antrian_review', 'antrian_pcs', 'outlet_menunggu'],
    admin_ho: ['antrian_jalur', 'antrian_resolusi', 'antrian_warehouse', 'antrian_tutup'],
    rsm: ['antrian_rsm_investigasi', 'antrian_rsm_final', 'antrian_rsm_resolusi'],
    qc: ['antrian_investigasi', 'antrian_paralel', 'antrian_sample'],
    warehouse: ['antrian_sample_masuk', 'antrian_sample_serahkan', 'antrian_sj_buat', 'antrian_sj_kirim'],
    direktur: ['antrian_direktur'],
    finance: ['antrian_invoice', 'antrian_transfer'],
  }
  const actionable = ACTION[role].flatMap((k) => full[k].items.filter((i) => !i.blocker))
  const lateCount = actionable.filter((i) => i.sla_jam && ageHours(i.since, now) > i.sla_jam).length

  const queues: Record<string, Queue> = {}
  for (const [k, q] of Object.entries(full)) {
    queues[k] = { label: q.label, hint: q.hint, total: q.items.length, items: q.items.slice(0, 8) }
  }

  // ── KPI ───────────────────────────────────────────────────────────────────
  const kpis: Record<string, KpiItem> = {}
  const k = (key: string, label: string, value: number, unit: KpiUnit = 'angka', extra: Partial<KpiItem> = {}) => {
    kpis[key] = { label, value, unit, ...extra }
  }
  const delta = (cur: number, prev: number) => (prev === 0 ? null : Math.round(((cur - prev) / prev) * 100))
  const closedIn = (p: Periode) => mine.filter((f) => f.status === 'closed' && inRange(f.tanggal_selesai, p))
  const inPer = (f: MockFkp) => inRange(f.tanggal_selesai, period)
  const meanDays = (list: MockFkp[]) =>
    list.length
      ? list.reduce((s, f) => s + (new Date(f.tanggal_selesai!).getTime() - new Date(f.tanggal_pengajuan!).getTime()) / D, 0) / list.length
      : 0
  const lst = ROUTES.fkpList

  k('fkp_aktif', 'FKP aktif', active.length, 'angka', { tone: 'indigo', hint: 'Belum selesai atau ditolak', href: lst })
  k('perlu_revisi', 'Perlu revisi', full.perlu_revisi.items.length, 'angka', { tone: 'amber', hint: 'Menunggu perbaikan Anda', href: `${lst}?status=need_revision` })
  k('draft', 'Draft', full.draft_belum_submit.items.length, 'angka', { tone: 'slate', hint: 'Belum disubmit', href: `${lst}?status=draft` })
  const selNow = closedIn(period).length
  const selPrev = closedIn(prev).length
  k('selesai_periode', 'FKP selesai', selNow, 'angka', { tone: 'emerald', delta_pct: delta(selNow, selPrev), hint: `Periode sebelumnya ${selPrev}` })
  k('outlet_pending', 'Registrasi outlet', full.outlet_menunggu.items.length, 'angka', { tone: 'sky', hint: 'Menunggu persetujuan', href: ROUTES.registrasiOutlet })
  const payNow = mine.filter((f) => inRange(f.finance_at, period)).reduce((s, f) => s + (f.nilai_cashback ?? 0), 0)
  const payPrev = mine.filter((f) => inRange(f.finance_at, prev)).reduce((s, f) => s + (f.nilai_cashback ?? 0), 0)
  k('cashback_dibayar_periode', role === 'finance' ? 'Cashback dibayar' : 'Cashback diterima', payNow, 'rupiah', { tone: 'emerald', delta_pct: delta(payNow, payPrev) })
  k('perlu_tindakan', 'Perlu tindakan', actionable.length, 'angka', { tone: 'amber', hint: 'Menunggu Anda sekarang', href: lst })
  k('sla_terlambat', 'Melewati SLA', lateCount, 'angka', { tone: 'rose', better: 'down', hint: 'Dari antrian Anda' })
  k('pcs_aktif', 'FKP pcs aktif', mine.filter((f) => f.status === 'pcs_ditangani_apsm').length, 'angka', { tone: 'amber', href: `${lst}?jalur=pcs` })
  k('avg_durasi_pcs', 'Rata-rata selesai pcs', meanDays(mine.filter((f) => f.status === 'closed' && f.jalur === 'pcs' && inPer(f))), 'hari', { tone: 'slate', better: 'down', hint: 'Periode terpilih' })
  k('avg_durasi', 'Rata-rata penyelesaian', meanDays(mine.filter((f) => f.status === 'closed' && inPer(f))), 'hari', { tone: 'slate', better: 'down', hint: 'Periode terpilih' })
  const rsmQ = ['antrian_rsm_investigasi', 'antrian_rsm_final', 'antrian_rsm_resolusi'].flatMap((x) => full[x].items)
  k('qty_menunggu', 'Qty klaim menunggu', rsmQ.reduce((s, i) => s + (i.qty ?? 0), 0), 'angka', { tone: 'violet', hint: 'Zak, ball, karton di antrian RSM' })
  const decided = mine.filter((f) => ['closed', 'rejected'].includes(f.status) && inPer(f))
  k('reject_rate', 'Tingkat penolakan', decided.length ? (decided.filter((f) => f.status === 'rejected').length / decided.length) * 100 : 0, 'persen', { tone: 'rose', better: 'down', hint: 'Periode terpilih' })
  k('sample_menunggu_periksa', 'Sample menunggu periksa', full.antrian_sample.items.length, 'angka', { tone: 'sky' })
  k('catatan_paralel_menunggu', 'Catatan paralel belum diisi', full.antrian_paralel.items.length, 'angka', { tone: 'amber', hint: 'Menahan penutupan FKP' })
  k('bapkp_belum', 'BAPKP belum dibuat', mine.filter((f) => f.qc_noted && !f.bapkp_ada).length, 'angka', { tone: 'slate' })
  k('sample_menunggu_terima', 'Sample menunggu diterima', full.antrian_sample_masuk.items.length, 'angka', { tone: 'sky' })
  k('sj_siap_dibuat', 'Surat jalan siap dibuat', full.antrian_sj_buat.items.length, 'angka', { tone: 'teal' })
  k('sj_perjalanan', 'Surat jalan dalam perjalanan', mySj.filter((x) => x.sj.status === 'shipped').length, 'angka', { tone: 'indigo' })
  k('sj_selesai_periode', 'Pengiriman diterima', mySj.filter((x) => inRange(x.sj.delivered_at, period)).length, 'angka', { tone: 'emerald' })
  k('menunggu_direktur', 'Menunggu keputusan', full.antrian_direktur.items.length, 'angka', { tone: 'violet', hint: 'FKP qty lebih dari 10', href: `${lst}?status=direktur_approval` })
  const rated = mine.filter((f) => f.testimoni && inRange(f.tanggal_selesai, period)) // proxy: waktu testimoni = tanggal selesai
  const avg = (fn: (t: NonNullable<MockFkp['testimoni']>) => number) =>
    rated.length ? Math.round((rated.reduce((s, f) => s + fn(f.testimoni!), 0) / rated.length) * 100) / 100 : null
  k('rating_rata', 'Kepuasan pelanggan', avg((t) => t.keseluruhan) ?? 0, 'rating', { tone: 'emerald', hint: `${rated.length} testimoni` })
  k('invoice_menunggu', 'Invoice menunggu terbit', full.antrian_invoice.items.length, 'angka', { tone: 'amber', href: `${lst}?status=accepted` })
  k('transfer_menunggu', 'Transfer menunggu konfirmasi', full.antrian_transfer.items.length, 'angka', { tone: 'indigo', href: `${lst}?status=in_process` })
  k('cashback_outstanding', 'Cashback belum ditransfer', mine.filter((f) => f.status === 'in_process' && f.tipe_resolusi === 'potong_tagihan' && !f.diproses_finance).reduce((s, f) => s + (f.nilai_cashback ?? 0), 0), 'rupiah', { tone: 'rose', hint: 'Invoice sudah terbit' })

  // ── KATEGORI ──────────────────────────────────────────────────────────────
  const countBy = <T,>(list: T[], key: (x: T) => string) => {
    const m = new Map<string, number>()
    list.forEach((x) => m.set(key(x), (m.get(key(x)) ?? 0) + 1))
    return m
  }
  const categories: Record<string, CategoryDatum[]> = {}
  const stCount = countBy(mine, (f) => f.status) // snapshot: dipakai tahapan
  const cStCount = countBy(cohort, (f) => f.status) // kohort periode
  categories.by_status = STATUS_ORDER.filter((s) => stCount.get(s)).map((s) => ({
    key: s,
    label: STATUS_META[s].short,
    value: stCount.get(s)!,
    color: TONE_HEX[STATUS_META[s].tone],
  }))
  categories.status_ringkas = STATUS_GROUPS.map((g) => ({
    key: g.key,
    label: g.label,
    value: g.statuses.reduce((s, st) => s + (cStCount.get(st) ?? 0), 0),
    color: TONE_HEX[g.tone],
  })).filter((c) => c.value > 0)
  const jalurCount = countBy(cohort, (f) => f.jalur ?? 'belum')
  categories.by_jalur = (['approval_rsm', 'approval_direktur', 'pcs', 'belum'] as const)
    .filter((j) => jalurCount.get(j))
    .map((j) => ({ key: j, label: JALUR_META[j].label, value: jalurCount.get(j)!, color: TONE_HEX[JALUR_META[j].tone] }))
  categories.by_jenis_keluhan = [...countBy(cohort, (f) => f.jenis_keluhan)]
    .sort((a, b) => b[1] - a[1])
    .map(([key, value]) => ({ key, label: JENIS_KELUHAN[key] ?? key, value }))
  const kem = countBy(cohort, (f) => f.kemasan)
  categories.by_kemasan = (['zak', 'ball', 'karton', 'pcs'] as const)
    .filter((x) => kem.get(x))
    .map((x) => ({ key: x, label: KEMASAN_LABEL[x], value: kem.get(x)! }))
  const areaCount = countBy(cohort, (f) => f.area_id)
  categories.by_area = ds.areas
    .map((a) => ({ key: a.id, label: a.nama, value: areaCount.get(a.id) ?? 0 }))
    .sort((a, b) => b.value - a.value)
  const tipe = countBy(cohort.filter((f) => f.tipe_resolusi), (f) => f.tipe_resolusi!)
  categories.by_tipe_resolusi = [
    { key: 'tukar_barang', label: 'Tukar barang', value: tipe.get('tukar_barang') ?? 0, color: TONE_HEX.indigo },
    { key: 'potong_tagihan', label: 'Potong tagihan', value: tipe.get('potong_tagihan') ?? 0, color: TONE_HEX.teal },
  ].filter((c) => c.value > 0)
  const sumber = countBy(cohort.filter((f) => f.sumber), (f) => f.sumber!)
  categories.sumber_ketidaksesuaian = [
    { key: 'pelanggan', label: 'Dari pelanggan', value: sumber.get('pelanggan') ?? 0, color: TONE_HEX.amber },
    { key: 'internal', label: 'Internal produksi', value: sumber.get('internal') ?? 0, color: TONE_HEX.rose },
  ].filter((c) => c.value > 0)
  const blockerCount = new Map<string, number>()
  mine.filter((f) => f.status === 'in_process').forEach((f) => {
    const b = tutupBlockers(f)[0] ?? 'Siap ditutup'
    blockerCount.set(b, (blockerCount.get(b) ?? 0) + 1)
  })
  const BLOCKER_COLOR: Record<string, string> = {
    'Siap ditutup': TONE_HEX.emerald,
    'Menunggu catatan QC': TONE_HEX.sky,
    'Menunggu transfer Finance': TONE_HEX.amber,
    'Menunggu surat jalan diterima': TONE_HEX.indigo,
    'Menunggu BA pemusnahan': TONE_HEX.violet,
  }
  categories.penghambat_tutup = [...blockerCount].map(([label, value]) => ({ key: label, label, value, color: BLOCKER_COLOR[label] }))
  const eks = countBy(mySj.filter((x) => inRange(x.sj.created_at, period)), (x) => x.sj.ekspedisi)
  categories.by_ekspedisi = [...eks].sort((a, b) => b[1] - a[1]).map(([label, value]) => ({ key: label, label, value }))

  // ── DERET WAKTU ───────────────────────────────────────────────────────────
  const series: Record<string, TimeSeries> = {}
  const days = listDays(period.dari, period.sampai)
  const masukDay = countBy(nonDraft, (f) => dayKey(f.tanggal_pengajuan!))
  const selDay = countBy(mine.filter((f) => f.status === 'closed'), (f) => dayKey(f.tanggal_selesai!))
  series.trend_harian = {
    series: [
      { key: 'masuk', label: 'FKP masuk', tone: 'teal' },
      { key: 'selesai', label: 'FKP selesai', tone: 'indigo' },
    ],
    points: days.map((d) => ({ label: `${Number(d.slice(8))} ${MONTH_SHORT[Number(d.slice(5, 7)) - 1]}`, masuk: masukDay.get(d) ?? 0, selesai: selDay.get(d) ?? 0 })),
  }
  const months = Array.from({ length: 6 }, (_, i) => shiftMonth(anchorMonth, i - 5))
  const mMasuk = countBy(nonDraft, (f) => monthKeyOf(f.tanggal_pengajuan!))
  const mSel = countBy(mine.filter((f) => f.status === 'closed'), (f) => monthKeyOf(f.tanggal_selesai!))
  const mTolak = countBy(mine.filter((f) => f.status === 'rejected'), (f) => monthKeyOf(f.tanggal_selesai!))
  series.trend_bulanan = {
    series: [
      { key: 'masuk', label: 'Masuk', tone: 'teal' },
      { key: 'selesai', label: 'Selesai', tone: 'indigo' },
      { key: 'ditolak', label: 'Ditolak', tone: 'rose' },
    ],
    points: months.map((m) => ({ label: MONTH_SHORT[parseMonthKey(m).month - 1], masuk: mMasuk.get(m) ?? 0, selesai: mSel.get(m) ?? 0, ditolak: mTolak.get(m) ?? 0 })),
  }
  const sumBy = (field: 'invoice_at' | 'finance_at', m: string) =>
    mine.filter((f) => f[field] && monthKeyOf(f[field]!) === m).reduce((s, f) => s + (f.nilai_cashback ?? 0), 0)
  series.trend_cashback = {
    series: [
      { key: 'ditagihkan', label: 'Invoice terbit', tone: 'amber' },
      { key: 'dibayar', label: 'Transfer dikonfirmasi', tone: 'emerald' },
    ],
    points: months.map((m) => ({ label: MONTH_SHORT[parseMonthKey(m).month - 1], ditagihkan: sumBy('invoice_at', m), dibayar: sumBy('finance_at', m) })),
  }
  const sjMade = countBy(mySj, (x) => dayKey(x.sj.created_at))
  const sjDone = countBy(mySj.filter((x) => x.sj.delivered_at), (x) => dayKey(x.sj.delivered_at!))
  series.trend_sj_harian = {
    series: [
      { key: 'dibuat', label: 'Surat jalan dibuat', tone: 'teal' },
      { key: 'diterima', label: 'Barang diterima', tone: 'emerald' },
    ],
    points: days.map((d) => ({ label: `${Number(d.slice(8))} ${MONTH_SHORT[Number(d.slice(5, 7)) - 1]}`, dibuat: sjMade.get(d) ?? 0, diterima: sjDone.get(d) ?? 0 })),
  }

  // ── PERINGKAT ─────────────────────────────────────────────────────────────
  const rank = (m: Map<string, number>, label: (k: string) => string, sub?: (k: string) => string | undefined, unit?: KpiUnit): RankItem[] =>
    [...m].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([key, value]) => ({ key, label: label(key), sublabel: sub?.(key), value, unit }))
  const rankings: Record<string, RankItem[]> = {}
  rankings.top_distributor = rank(countBy(cohort, (f) => f.distributor_id), distName, (id) => ds.areas.find((a) => a.id === distributorArea(ds, id))?.nama)
  rankings.top_outlet = rank(countBy(cohort.filter((f) => f.outlet_id), (f) => f.outlet_id!), (id) => outletName(id) ?? id)
  rankings.top_produk = rank(countBy(cohort, (f) => f.produk.id), (id) => ds.products.find((p) => p.id === id)!.nama, (id) => KEMASAN_LABEL[ds.products.find((p) => p.id === id)!.kemasan])
  const cb = new Map<string, number>()
  cohort.forEach((f) => f.nilai_cashback && cb.set(f.distributor_id, (cb.get(f.distributor_id) ?? 0) + f.nilai_cashback))
  rankings.cashback_per_distributor = rank(cb, distName, undefined, 'rupiah')
  rankings.top_tujuan_sj = rank(countBy(mySj.filter((x) => inRange(x.sj.created_at, period)), (x) => x.f.distributor_id), distName)

  // ── TAHAPAN ───────────────────────────────────────────────────────────────
  const stages: Record<string, StageDatum[]> = {}
  const st = (key: string, label: string, value: number, tone: StageDatum['tone'], hint?: string): StageDatum => ({ key, label, value, tone, hint })
  stages.alur_ringkas = STATUS_GROUPS.filter((g) => g.key !== 'ditolak').map((g) =>
    st(g.key, g.label, g.statuses.reduce((s, x) => s + (stCount.get(x) ?? 0), 0), g.tone),
  )
  const pcs = mine.filter((f) => f.jalur === 'pcs' || (f.status === 'pcs_ditangani_apsm'))
  stages.pcs_tahap = [
    st('menunggu', 'Menunggu APSM', pcs.filter((f) => f.status === 'pcs_ditangani_apsm' && !f.pcs_tahap).length, 'amber', 'Belum disentuh'),
    st('dalam_pengajuan', 'Dalam pengajuan', pcs.filter((f) => f.pcs_tahap === 'dalam_pengajuan').length, 'sky'),
    st('dalam_proses', 'Dalam proses', pcs.filter((f) => f.pcs_tahap === 'dalam_proses').length, 'indigo'),
    st('selesai', 'Selesai', pcs.filter((f) => f.status === 'closed').length, 'emerald', 'Otomatis menutup FKP'),
  ]
  const smp = (s: SampleStatusCode) => mySamples.filter((x) => x.status === s).length
  stages.sample_status = [
    st('shipped', 'Dikirim', smp('shipped'), 'slate'),
    st('delivered', 'Terkirim', smp('delivered'), 'sky'),
    st('received', 'Diterima gudang', smp('received_by_warehouse'), 'indigo'),
    st('forwarded', 'Diserahkan ke QC', smp('forwarded_to_qc'), 'violet'),
    st('review', 'Diperiksa QC', smp('under_qc_review'), 'amber'),
    st('examined', 'Selesai periksa', smp('examined'), 'emerald'),
  ]
  const sjc = (s: string) => mySj.filter((x) => x.sj.status === s).length
  stages.sj_status = [
    st('draft', 'Draft', sjc('draft'), 'slate'),
    st('issued', 'Diterbitkan', sjc('issued'), 'sky'),
    st('shipped', 'Dikirim', sjc('shipped'), 'indigo'),
    st('delivered', 'Diterima', sjc('delivered'), 'emerald'),
  ]
  const c = (s: string, jalur?: string) => mine.filter((f) => f.status === s && (!jalur || f.jalur === jalur)).length
  stages.alur_approval_rsm = [
    st('apsm_reviewed', 'Menunggu Admin HO', c('apsm_reviewed'), 'indigo', 'Jalur belum ditetapkan'),
    st('rsm_final', 'Approval akhir RSM', c('rsm_approval_final'), 'violet'),
    st('accepted', 'Disetujui', c('accepted', 'approval_rsm'), 'teal'),
    st('in_process', 'Diproses', c('in_process', 'approval_rsm'), 'teal'),
    st('closed', 'Selesai', c('closed', 'approval_rsm'), 'emerald'),
  ]
  stages.alur_approval_direktur = [
    st('rsm_inv', 'Approval investigasi', c('rsm_approval_investigasi'), 'violet'),
    st('inv', 'Investigasi QC', c('in_investigation'), 'sky'),
    st('investigated', 'Investigasi selesai', c('investigated'), 'sky'),
    st('rsm_res', 'Approval resolusi', c('rsm_approval_resolusi'), 'violet'),
    st('direktur', 'Approval Direktur', c('direktur_approval'), 'violet'),
    st('accepted', 'Disetujui', c('accepted', 'approval_direktur'), 'teal'),
    st('in_process', 'Diproses', c('in_process', 'approval_direktur'), 'teal'),
    st('closed', 'Selesai', c('closed', 'approval_direktur'), 'emerald'),
  ]
  const pot = mine.filter((f) => f.tipe_resolusi === 'potong_tagihan')
  stages.alur_finance = [
    st('accepted', 'Menunggu invoice', pot.filter((f) => f.status === 'accepted').length, 'amber'),
    st('transfer', 'Menunggu transfer', pot.filter((f) => f.status === 'in_process' && !f.diproses_finance).length, 'indigo'),
    st('paid', 'Transfer dikonfirmasi', pot.filter((f) => f.status === 'in_process' && f.diproses_finance).length, 'teal', 'Menunggu ditutup Admin HO'),
    st('closed', 'Selesai', pot.filter((f) => f.status === 'closed').length, 'emerald'),
  ]

  // ── UMUR ──────────────────────────────────────────────────────────────────
  const aging = (hours: number[]): AgingBucket[] => [
    { key: 'a', label: 'Kurang dari 1 hari', value: hours.filter((h) => h < 24).length, tone: 'emerald' },
    { key: 'b', label: '1 sampai 2 hari', value: hours.filter((h) => h >= 24 && h < 72).length, tone: 'sky' },
    { key: 'c', label: '3 sampai 7 hari', value: hours.filter((h) => h >= 72 && h < 168).length, tone: 'amber' },
    { key: 'd', label: 'Lebih dari 7 hari', value: hours.filter((h) => h >= 168).length, tone: 'rose' },
  ]
  const agingMap = {
    umur_antrian: aging(actionable.map((i) => ageHours(i.since, now))),
    umur_fkp_aktif: aging(active.map((f) => ageHours(f.status_since, now))),
  }

  // ── TERBARU & RATING ──────────────────────────────────────────────────────
  const recent = [...mine]
    .sort((a, b) => new Date(b.tanggal_pengajuan ?? b.created_at).getTime() - new Date(a.tanggal_pengajuan ?? a.created_at).getTime())
    .slice(0, 8)
    .map((f) => ({
      id: f.id,
      nomor_fkp: f.nomor_fkp,
      judul: f.produk.nama,
      distributor: distName(f.distributor_id),
      outlet: outletName(f.outlet_id),
      status: f.status,
      jalur: f.jalur,
      tanggal: f.tanggal_pengajuan ?? f.created_at,
    }))
  const dist: Record<'1' | '2' | '3' | '4' | '5', number> = { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 }
  rated.forEach((f) => (dist[String(f.testimoni!.keseluruhan) as '1'] += 1))
  const rating = rated.length
    ? {
        total: rated.length,
        rata_rata_keseluruhan: avg((t) => t.keseluruhan),
        rata_rata_kecepatan: avg((t) => t.kecepatan),
        rata_rata_komunikasi: avg((t) => t.komunikasi),
        rata_rata_solusi: avg((t) => t.solusi),
        rata_rata_aplikasi: avg((t) => t.aplikasi),
        distribusi: dist,
      }
    : null

  // ── Pangkas ke dataset yang dipakai layout role (= kontrak backend) ───────
  const pick = <T,>(src: Record<string, T>, keys: Set<string>) =>
    Object.fromEntries(Object.entries(src).filter(([key]) => keys.has(key))) as Record<string, T>

  return {
    role,
    generated_at: new Date(now).toISOString(),
    scope_label: scopeLabel(role, ds),
    kpis: pick(kpis, need.kpis),
    categories: pick(categories, need.categories),
    series: pick(series, need.series),
    queues: pick(queues, need.queues),
    rankings: pick(rankings, need.rankings),
    stages: pick(stages, need.stages),
    aging: pick(agingMap, need.aging),
    recent: need.recent ? recent : [],
    rating: need.rating ? rating : null,
  }
}

/** GET /dashboard/summary: kondisi saat ini (antrian, tahap, umur, KPI snapshot). */
export function buildMockSummary(role: DashboardRole): DashboardSummary {
  return computeAll(role, resolvePreset('30_hari'), splitDatasets(role).summary)
}

/** GET /dashboard/analytics: data yang mengikuti periode (grafik, peringkat, KPI periodik). */
export function buildMockAnalytics(role: DashboardRole, periode: Periode): DashboardAnalytics {
  const all = computeAll(role, periode, splitDatasets(role).analytics)
  return {
    role,
    generated_at: all.generated_at,
    periode: { ...periode, hari: daysInclusive(periode.dari, periode.sampai) },
    kpis: all.kpis,
    categories: all.categories,
    series: all.series,
    rankings: all.rankings,
    rating: all.rating,
  }
}

/** FKP yang masuk (tanggal_pengajuan) pada bulan WIB tertentu, sesuai scope role. */
export function buildMockCalendar(role: DashboardRole, bulan: string): CalendarFkp[] {
  const ds = getMockDataset()
  return ds.fkps
    .filter((f) => inScope(role, f) && f.tanggal_pengajuan && monthKeyOf(f.tanggal_pengajuan) === bulan)
    .sort((a, b) => a.tanggal_pengajuan!.localeCompare(b.tanggal_pengajuan!))
    .map((f) => ({
      id: f.id,
      nomor_fkp: f.nomor_fkp,
      status: f.status,
      jalur: f.jalur,
      submitted_at: f.tanggal_pengajuan!,
      distributor: ds.distributors.find((d) => d.id === f.distributor_id)?.nama ?? '-',
      outlet: ds.outlets.find((o) => o.id === f.outlet_id)?.nama ?? null,
      judul: f.produk.nama,
    }))
}

