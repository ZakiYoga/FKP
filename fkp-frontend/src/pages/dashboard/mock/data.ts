import type {
  FkpStatusCode,
  JalurCode,
  PcsTahapCode,
  SampleStatusCode,
  SuratJalanStatusCode,
} from '@/types/dashboard'
import { BATAS_QTY_DIREKTUR, STATUS_META } from '../constants'
import { dayKey, tzParts } from '../lib/format'

/**
 * DATA CONTOH — murni untuk pengembangan FE. Semua nama/angka fiktif.
 * Dibangun relatif terhadap "sekarang" supaya kalender & antrian selalu terisi,
 * dengan PRNG ber-seed sehingga bentuknya stabil antar-render.
 */

export type Kemasan = 'zak' | 'ball' | 'karton' | 'pcs'

export interface MockArea {
  id: string
  nama: string
}
export interface MockDistributor {
  id: string
  nama: string
  area_id: string
}
export interface MockOutlet {
  id: string
  kode: string
  nama: string
  distributor_id: string
}
export interface MockProduct {
  id: string
  nama: string
  kemasan: Kemasan
}
export interface MockSample {
  id: string
  fkp_id: string
  nomor_fkp: string
  produk: string
  distributor_id: string
  status: SampleStatusCode
  since: string
  ekspedisi: string
  resi: string
}
export interface MockSj {
  status: SuratJalanStatusCode
  created_at: string
  since: string
  delivered_at: string | null
  ekspedisi: string
}
export interface MockTestimoni {
  keseluruhan: number
  kecepatan: number
  komunikasi: number
  solusi: number
  aplikasi: number
}
export interface MockFkp {
  id: string
  nomor_fkp: string
  status: FkpStatusCode
  jalur: JalurCode | null
  pcs_tahap: PcsTahapCode | null
  distributor_id: string
  outlet_id: string | null
  area_id: string
  produk: MockProduct
  kemasan: Kemasan
  jenis_keluhan: string
  total_qty: number
  created_at: string
  tanggal_pengajuan: string | null
  status_since: string
  tanggal_selesai: string | null
  tipe_resolusi: 'tukar_barang' | 'potong_tagihan' | null
  resolusi_ada: boolean
  persentase: number | null
  nilai_cashback: number | null
  invoice_at: string | null
  finance_at: string | null
  diproses_finance: boolean
  metode_fisik: 'dimusnahkan' | 'dijual_pakan_ternak' | 'dikirim_ke_ho' | null
  ba_ok: boolean
  diteruskan_warehouse: boolean
  sj: MockSj | null
  qc_noted: boolean
  sumber: 'internal' | 'pelanggan' | null
  bapkp_ada: boolean
  testimoni: MockTestimoni | null
}
export interface MockRegistration {
  id: string
  kode: string
  nama: string
  distributor_id: string
  since: string
}
export interface MockDataset {
  areas: MockArea[]
  distributors: MockDistributor[]
  outlets: MockOutlet[]
  products: MockProduct[]
  fkps: MockFkp[]
  samples: MockSample[]
  registrations: MockRegistration[]
}

/** Siapa "saya" untuk role yang datanya terbatas scope. */
export const PERSONA = {
  outletIds: ['o3', 'o4'],
  distributorId: 'd2',
  scDistributorIds: ['d1', 'd2', 'd3'],
  areaId: 'a1',
}

export const JENIS_KELUHAN: Record<string, string> = {
  produk_rusak_cacat: 'Produk rusak / cacat',
  expired: 'Kadaluarsa',
  benda_asing: 'Benda asing',
  kemasan_bocor: 'Kemasan bocor',
  salah_produk: 'Salah produk',
  kualitas_tidak_sesuai: 'Kualitas tidak sesuai',
  lainnya: 'Lainnya',
}
export const KEMASAN_LABEL: Record<Kemasan, string> = {
  zak: 'Zak',
  ball: 'Ball',
  karton: 'Karton',
  pcs: 'Pcs (ecer)',
}
const EKSPEDISI = ['JNE Trucking', 'J&T Cargo', 'Indah Cargo', 'Dakota Cargo']

const AREAS: MockArea[] = [
  { id: 'a1', nama: 'Jawa Barat' },
  { id: 'a2', nama: 'Jawa Tengah & DIY' },
  { id: 'a3', nama: 'Jawa Timur' },
  { id: 'a4', nama: 'Sumatera' },
]
const DISTRIBUTORS: MockDistributor[] = [
  { id: 'd1', nama: 'PT Mitra Boga Nusantara', area_id: 'a1' },
  { id: 'd2', nama: 'CV Sumber Pangan Jaya', area_id: 'a1' },
  { id: 'd3', nama: 'PT Karya Tani Makmur', area_id: 'a2' },
  { id: 'd4', nama: 'UD Berkah Sentosa', area_id: 'a2' },
  { id: 'd5', nama: 'PT Cipta Rasa Abadi', area_id: 'a3' },
  { id: 'd6', nama: 'CV Lancar Makmur', area_id: 'a3' },
  { id: 'd7', nama: 'PT Sinar Andalas Pangan', area_id: 'a4' },
  { id: 'd8', nama: 'CV Bukit Barisan Food', area_id: 'a4' },
]
const OUTLET_NAMES = [
  'Toko Sumber Rejeki',
  'Warung Berkah Ibu Sari',
  'Toko Makmur Jaya',
  'Depot Maju Bersama',
  'Toko Sejahtera',
  'Kios Tani Subur',
  'Toko Harapan Baru',
  'Warung Bu Retno',
  'Toko Cahaya Pagi',
  'Grosir Murah Meriah',
  'Toko Sinar Mas',
  'Kedai Rasa Nusantara',
  'Toko Barokah',
  'Warung Pak Haji',
  'Toko Mekar Sari',
  'Grosir Andalan',
]
const OUTLETS: MockOutlet[] = OUTLET_NAMES.map((nama, i) => ({
  id: `o${i + 1}`,
  kode: `OTL-${String(i + 101).padStart(4, '0')}`,
  nama,
  distributor_id: `d${Math.floor(i / 2) + 1}`,
}))
const PRODUCTS: MockProduct[] = [
  { id: 'p1', nama: 'Tepung Panir Sakti 10 kg', kemasan: 'zak' },
  { id: 'p2', nama: 'FryFest Crispy 10 kg', kemasan: 'zak' },
  { id: 'p3', nama: 'Laskar Panir 1 kg x 10', kemasan: 'ball' },
  { id: 'p4', nama: 'Sakti Tepung Bumbu 500 g x 20', kemasan: 'karton' },
  { id: 'p5', nama: 'FryFest Panir 500 g', kemasan: 'pcs' },
  { id: 'p6', nama: 'Laskar Tepung Serbaguna 250 g', kemasan: 'pcs' },
]

// ── PRNG & helper ───────────────────────────────────────────────────────────
function mulberry32(seed: number) {
  let a = seed
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
type Rand = () => number
const H = 3_600_000
const D = 24 * H

function pickW<T>(rand: Rand, items: [T, number][]): T {
  const total = items.reduce((s, [, w]) => s + w, 0)
  let r = rand() * total
  for (const [v, w] of items) {
    r -= w
    if (r <= 0) return v
  }
  return items[items.length - 1][0]
}
const pick = <T>(rand: Rand, arr: T[]): T => arr[Math.floor(rand() * arr.length)]
const iso = (ms: number) => new Date(ms).toISOString()

/** Pindahkan waktu ke jam kerja WIB (07:00-16:59) pada hari WIB yang sama. */
function toBusinessTime(rand: Rand, ms: number): number {
  const p = tzParts(ms)
  const hour = 7 + Math.floor(Math.pow(rand(), 1.2) * 10)
  return Date.UTC(p.year, p.month - 1, p.day, hour - 7, Math.floor(rand() * 60), Math.floor(rand() * 60))
}

/** Kedalaman tahap, dipakai untuk menaksir berapa lama FKP sudah berjalan. */
const DEPTH: Partial<Record<FkpStatusCode, number>> = {
  need_revision: 1,
  submitted: 0.5,
  pcs_ditangani_apsm: 0.5,
  apsm_reviewed: 1.5,
  rsm_approval_final: 2.5,
  rsm_approval_investigasi: 2.5,
  in_investigation: 3.5,
  investigated: 5,
  rsm_approval_resolusi: 6,
  direktur_approval: 7,
  accepted: 4,
  in_process: 5.5,
}

const STATUS_WEIGHTS: [FkpStatusCode, number][] = [
  ['draft', 4],
  ['submitted', 9],
  ['need_revision', 5],
  ['pcs_ditangani_apsm', 8],
  ['apsm_reviewed', 6],
  ['rsm_approval_final', 7],
  ['rsm_approval_investigasi', 3.5],
  ['in_investigation', 4.5],
  ['investigated', 3],
  ['rsm_approval_resolusi', 3],
  ['direktur_approval', 3.5],
  ['accepted', 5],
  ['in_process', 9],
  ['rejected', 5],
  ['closed', 30],
]
const DIREKTUR_PATH: FkpStatusCode[] = [
  'rsm_approval_investigasi',
  'in_investigation',
  'investigated',
  'rsm_approval_resolusi',
  'direktur_approval',
]

function generate(): MockDataset {
  const rand = mulberry32(20261027)
  const now = Date.now()
  const fkps: MockFkp[] = []
  const samples: MockSample[] = []

  const outletWeights: [string, number][] = OUTLETS.map((o) => {
    let w = 1
    if (PERSONA.outletIds.includes(o.id)) w = 6
    else if (PERSONA.scDistributorIds.includes(o.distributor_id)) w = 2
    else if (DISTRIBUTORS.find((d) => d.id === o.distributor_id)?.area_id === PERSONA.areaId) w = 2
    return [o.id, w]
  })

  const N = 260
  for (let i = 0; i < N; i++) {
    const status = pickW(rand, STATUS_WEIGHTS)
    const outletId = rand() < 0.14 ? null : pickW(rand, outletWeights)
    const outlet = OUTLETS.find((o) => o.id === outletId) ?? null
    const distributor = outlet
      ? DISTRIBUTORS.find((d) => d.id === outlet.distributor_id)!
      : pickW(rand, DISTRIBUTORS.map((d): [MockDistributor, number] => [d, d.id === PERSONA.distributorId ? 4 : 1]))

    // ── kemasan, jalur, qty ────────────────────────────────────────────────
    const pcsStatus = status === 'pcs_ditangani_apsm'
    const nonPcsOnly: FkpStatusCode[] = [
      'submitted',
      'need_revision',
      'apsm_reviewed',
      'rsm_approval_final',
      'rsm_approval_investigasi',
      'in_investigation',
      'investigated',
      'rsm_approval_resolusi',
      'direktur_approval',
      'accepted',
      'in_process',
    ]
    let isPcs = pcsStatus
    if (status === 'draft') isPcs = rand() < 0.15
    if (status === 'closed') isPcs = rand() < 0.22
    if (status === 'rejected') isPcs = rand() < 0.15
    if (nonPcsOnly.includes(status)) isPcs = false

    let jalur: JalurCode | null = null
    let totalQty: number
    let kemasan: Kemasan
    if (isPcs) {
      jalur = status === 'draft' ? null : 'pcs'
      kemasan = 'pcs'
      totalQty = 1 + Math.floor(rand() * 30)
    } else {
      kemasan = pickW<Kemasan>(rand, [['zak', 5], ['ball', 2.5], ['karton', 2.5]])
      const direktur =
        DIREKTUR_PATH.includes(status) ||
        (['accepted', 'in_process', 'closed', 'rejected'].includes(status) && rand() < 0.32)
      const needsJalur = !['draft', 'submitted', 'need_revision', 'apsm_reviewed'].includes(status)
      if (direktur) {
        totalQty = BATAS_QTY_DIREKTUR + 1 + Math.floor(rand() * 45)
        if (needsJalur) jalur = 'approval_direktur'
      } else {
        totalQty = 1 + Math.floor(rand() * BATAS_QTY_DIREKTUR)
        if (needsJalur) jalur = 'approval_rsm'
      }
      if (!needsJalur) totalQty = 1 + Math.floor(rand() * 40)
    }
    const produk = pick(rand, PRODUCTS.filter((p) => p.kemasan === kemasan || (kemasan !== 'pcs' && p.kemasan !== 'pcs' && p.kemasan === kemasan)))
    const jenis = pickW(rand, [
      ['produk_rusak_cacat', 22],
      ['expired', 15],
      ['benda_asing', 20],
      ['kemasan_bocor', 18],
      ['salah_produk', 6],
      ['kualitas_tidak_sesuai', 15],
      ['lainnya', 4],
    ])

    // ── garis waktu ───────────────────────────────────────────────────────
    let statusSince: number
    let tp: number | null = null
    let selesai: number | null = null
    let createdAt: number

    if (status === 'closed' || status === 'rejected') {
      selesai = now - Math.pow(rand(), 1.15) * 88 * D - 3 * H
      const durasi = (isPcs ? 0.5 + rand() * 6 : 2 + Math.pow(rand(), 1.3) * 22) * D
      tp = toBusinessTime(rand, selesai - durasi)
      if (tp > selesai - 2 * H) selesai = tp + (2 + rand() * 30) * H
      if (selesai > now) {
        selesai = now - rand() * 6 * H
        if (tp > selesai - 2 * H) tp = selesai - (3 + rand() * 20) * H
      }
      statusSince = selesai
      createdAt = tp - (10 + rand() * 600) * 60_000
    } else if (status === 'draft') {
      statusSince = now - (0.3 + rand() * 9) * D
      createdAt = statusSince
    } else {
      const sla = STATUS_META[status].slaJam ?? 72
      const age = sla * (0.05 + Math.pow(rand(), 1.6) * 1.6) * H
      statusSince = now - age
      const before = (DEPTH[status] ?? 1) * (4 + rand() * 30) * H
      tp = toBusinessTime(rand, statusSince - before)
      if (tp > statusSince) statusSince = Math.min(now, tp + (10 + rand() * 50) * 60_000)
      if (tp > now) {
        tp = now - 45 * 60_000
        statusSince = Math.min(now, tp + 10 * 60_000)
      }
      createdAt = tp - (10 + rand() * 900) * 60_000
    }

    // ── resolusi & turunannya ─────────────────────────────────────────────
    const hasResolusi =
      !isPcs &&
      (['rsm_approval_resolusi', 'direktur_approval', 'accepted', 'in_process', 'closed'].includes(status) ||
        (status === 'rsm_approval_final' && rand() < 0.55))
    const tipe: MockFkp['tipe_resolusi'] = hasResolusi ? (rand() < 0.55 ? 'tukar_barang' : 'potong_tagihan') : null
    const persentase = tipe === 'potong_tagihan' ? 30 + Math.floor(rand() * 8) * 10 : null
    const metode = hasResolusi
      ? pickW<NonNullable<MockFkp['metode_fisik']>>(rand, [['dimusnahkan', 5], ['dijual_pakan_ternak', 2.5], ['dikirim_ke_ho', 2.5]])
      : null

    let nilai: number | null = null
    let invoiceAt: number | null = null
    let financeAt: number | null = null
    let diproses = false
    if (tipe === 'potong_tagihan' && (status === 'in_process' || status === 'closed')) {
      nilai = Math.round(((1 + rand() * 7) * 1_000_000) / 50_000) * 50_000
      if (status === 'in_process') {
        invoiceAt = statusSince
        if (rand() < 0.45) {
          diproses = true
          financeAt = Math.min(now - 30 * 60_000, invoiceAt + (2 + rand() * 40) * H)
          if (financeAt < invoiceAt) financeAt = invoiceAt
        }
      } else {
        diproses = true
        const sel = selesai as number
        invoiceAt = Math.max((tp as number) + 4 * H, sel - (2 + rand() * 8) * D)
        if (invoiceAt > sel - 8 * H) invoiceAt = sel - 8 * H
        financeAt = Math.min(sel - 1 * H, Math.max(invoiceAt + 6 * H, sel - rand() * 2 * D))
      }
    }

    const diteruskan =
      tipe === 'tukar_barang' &&
      (status === 'in_process' || status === 'closed' || (status === 'accepted' && rand() < 0.5))
    let sj: MockSj | null = null
    if (tipe === 'tukar_barang' && (status === 'in_process' || status === 'closed')) {
      const ekspedisi = pick(rand, EKSPEDISI)
      if (status === 'closed') {
        const del = (selesai as number) - (0.5 + rand() * 3) * D
        sj = {
          status: 'delivered',
          created_at: iso(Math.max((tp as number) + 6 * H, del - (3 + rand() * 5) * D)),
          since: iso(del),
          delivered_at: iso(del),
          ekspedisi,
        }
      } else {
        const st = pickW<SuratJalanStatusCode>(rand, [['draft', 15], ['issued', 25], ['shipped', 35], ['delivered', 25]])
        const since = Math.min(now, statusSince + (st === 'draft' ? 0 : rand() * 60 * H))
        sj = {
          status: st,
          created_at: iso(statusSince),
          since: iso(since),
          delivered_at: st === 'delivered' ? iso(since) : null,
          ekspedisi,
        }
      }
    }

    const direkturPath = jalur === 'approval_direktur'
    const qcNoted =
      !isPcs &&
      (status === 'closed' ||
        (['investigated', 'rsm_approval_resolusi', 'direktur_approval'].includes(status)) ||
        (['accepted', 'in_process'].includes(status) && (direkturPath || rand() < 0.5)) ||
        (status === 'rsm_approval_final' && rand() < 0.3))
    const baOk = metode === 'dimusnahkan' && (status === 'closed' || (status === 'in_process' && rand() < 0.6))

    let testimoni: MockTestimoni | null = null
    if (status === 'closed' && rand() < 0.55) {
      const r = () => Math.min(5, Math.max(2, 3 + Math.round((rand() * 2.2 - 0.3))))
      testimoni = { keseluruhan: r(), kecepatan: r(), komunikasi: r(), solusi: r(), aplikasi: r() }
    }

    const id = `f${i + 1}`
    const f: MockFkp = {
      id,
      nomor_fkp: '',
      status,
      jalur,
      pcs_tahap:
        status === 'pcs_ditangani_apsm'
          ? pickW<PcsTahapCode | null>(rand, [[null, 5], ['dalam_pengajuan', 3], ['dalam_proses', 2]])
          : isPcs && status === 'closed'
            ? 'selesai'
            : null,
      distributor_id: distributor.id,
      outlet_id: outlet ? outlet.id : null,
      area_id: distributor.area_id,
      produk,
      kemasan,
      jenis_keluhan: jenis,
      total_qty: totalQty,
      created_at: iso(createdAt),
      tanggal_pengajuan: tp ? iso(tp) : null,
      status_since: iso(statusSince),
      tanggal_selesai: selesai ? iso(selesai) : null,
      tipe_resolusi: tipe,
      resolusi_ada: hasResolusi,
      persentase,
      nilai_cashback: nilai,
      invoice_at: invoiceAt ? iso(invoiceAt) : null,
      finance_at: financeAt ? iso(financeAt) : null,
      diproses_finance: diproses,
      metode_fisik: metode,
      ba_ok: baOk,
      diteruskan_warehouse: diteruskan,
      sj,
      qc_noted: qcNoted,
      sumber: qcNoted ? (rand() < 0.35 ? 'internal' : 'pelanggan') : null,
      bapkp_ada: qcNoted && rand() < 0.7,
      testimoni,
    }
    fkps.push(f)

    // ── sample shipment ───────────────────────────────────────────────────
    if (!isPcs && tp) {
      const early = ['submitted', 'apsm_reviewed', 'rsm_approval_investigasi', 'in_investigation'].includes(status)
      const later = ['investigated', 'rsm_approval_resolusi', 'direktur_approval', 'accepted', 'in_process', 'closed'].includes(status)
      const count = early ? (rand() < 0.55 ? 1 + (rand() < 0.25 ? 1 : 0) : 0) : later && rand() < 0.3 ? 1 : 0
      for (let s = 0; s < count; s++) {
        const st: SampleStatusCode = later
          ? 'examined'
          : status === 'in_investigation'
            ? pickW<SampleStatusCode>(rand, [['forwarded_to_qc', 3], ['under_qc_review', 4], ['examined', 3]])
            : pickW<SampleStatusCode>(rand, [['shipped', 15], ['delivered', 17], ['received_by_warehouse', 13], ['forwarded_to_qc', 15], ['under_qc_review', 15], ['examined', 20], ['cancelled', 5]])
        const span: Record<SampleStatusCode, number> = {
          shipped: 72,
          delivered: 60,
          received_by_warehouse: 48,
          forwarded_to_qc: 72,
          under_qc_review: 96,
          examined: 24 * 15,
          cancelled: 24 * 4,
        }
        let since = now - Math.pow(rand(), 1.3) * span[st] * H
        if (since < tp + H) since = Math.min(now, tp + (1 + rand() * 8) * H)
        samples.push({
          id: `s${samples.length + 1}`,
          fkp_id: id,
          nomor_fkp: '',
          produk: produk.nama,
          distributor_id: distributor.id,
          status: st,
          since: iso(since),
          ekspedisi: pick(rand, EKSPEDISI),
          resi: `RS${Math.floor(100000000 + rand() * 899999999)}`,
        })
      }
    }
  }

  // nomor FKP berurutan per bulan (berdasarkan waktu dibuat)
  const seq: Record<string, number> = {}
  ;[...fkps]
    .sort((a, b) => a.created_at.localeCompare(b.created_at))
    .forEach((f) => {
      const p = tzParts(f.created_at)
      const ym = `${String(p.year).slice(2)}${String(p.month).padStart(2, '0')}`
      seq[ym] = (seq[ym] ?? 0) + 1
      f.nomor_fkp = `FKP-${ym}-${String(seq[ym]).padStart(4, '0')}`
    })
  const byId = new Map(fkps.map((f) => [f.id, f]))
  samples.forEach((s) => {
    s.nomor_fkp = byId.get(s.fkp_id)?.nomor_fkp ?? ''
  })

  const regDist = ['d2', 'd2', 'd1', 'd3', 'd4', 'd5', 'd6', 'd7', 'd8']
  const registrations: MockRegistration[] = regDist.map((d, i) => ({
    id: `r${i + 1}`,
    kode: `OTL-${String(i + 201).padStart(4, '0')}`,
    nama: ['Toko Rizky Frozen', 'Warung Makan Bu Tini', 'Toko Berkah Abadi', 'Kedai Gorengan Pak Eko', 'Toko Fajar Mulya', 'Depot Sari Rasa', 'Toko Anugerah', 'Warung Nasi Padang Sederhana', 'Toko Maju Terus'][i],
    distributor_id: d,
    since: iso(now - (3 + rand() * 140) * H),
  }))

  return { areas: AREAS, distributors: DISTRIBUTORS, outlets: OUTLETS, products: PRODUCTS, fkps, samples, registrations }
}

let cache: MockDataset | null = null
let cacheDay = ''
/** Dataset di-cache per hari WIB; ganti hari -> dibangun ulang. */
export function getMockDataset(): MockDataset {
  const today = dayKey(Date.now())
  if (!cache || cacheDay !== today) {
    cache = generate()
    cacheDay = today
  }
  return cache
}
