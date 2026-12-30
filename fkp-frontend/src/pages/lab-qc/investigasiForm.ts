// src/pages/lab-qc/investigasiForm.ts
//
// Pemetaan respons backend <-> state form <-> payload PATCH. Murni (tanpa React) supaya mudah diuji.
//
// Prinsip:
//  - Hanya bagian yang BERUBAH dari baseline yang dikirim. Bagian yang tidak disentuh tidak
//    dikirim, jadi tidak membuat baris kosong di backend (membuat hasil uji pertama kali
//    menautkan sample) dan tidak menimpa perubahan orang lain.
//  - String kosong -> null; angka kosong -> null. Tanggal tetap string "YYYY-MM-DD" (tanpa
//    konversi Date, supaya tidak bergeser sehari di WIB).
//  - Baris pengiriman kosong diabaikan; baris yang terisi sebagian ditolak sebelum dikirim.

import type {
  DecimalValue,
  HasilUjiPayload,
  InvestigasiItem,
  InvestigasiResponse,
  InvestigasiUpsertPayload,
  ItemInputPayload,
  KirimanBarisPayload,
  KirimanPayload,
  ProduksiPayload,
} from '@/types/investigasiQc'

/** Nilai NumberInput Mantine: number saat valid, string saat sedang diketik ("12,"). */
export type NumInput = number | string
export type UnitStok = 'ton' | 'kg'

// ─── State form ───────────────────────────────────────────────────────────────

export interface HasilUjiForm {
  kondisi_fisik: string
  aroma: string
  warna: string
  tekstur: string
  kadar_air_awal: NumInput
  kadar_air_investigasi: NumInput
  temuan_lain: string
}

export interface KirimanBarisForm {
  /** Kunci React lokal; tidak ikut payload maupun perbandingan. */
  key: string
  tanggal_kirim: string
  distributor_id: string | null
  jumlah: NumInput
  satuan: string
}

export interface KirimanForm {
  tanggal_kirim: string
  distributor_id: string | null
  armada: string
  nomor_kendaraan: string
  kondisi_armada: string
  jumlah: NumInput
  satuan: string
  kondisi_loading: string
  baris: KirimanBarisForm[]
}

export interface ProduksiForm {
  nama_karu: string
  nama_qc: string
  jumlah_produksi: NumInput
  satuan_produksi: string
  tanggal_produksi: string
  shift: string
  kadar_air: NumInput
  bulky: NumInput
  umur_tepung_terigu: string
  trouble_proses: string
  catatan: string 
  // stok_saat_ini: NumInput
  // satuan_stok: string
  stok: NumInput
  /** Satuan ketikan saja; yang disimpan selalu ton. */
  stok_unit: UnitStok
}

export interface ItemForm {
  fkp_item_id: string
  /** Hanya untuk pesan galat; tidak dapat diubah. */
  nama_produk: string
  hasil_uji: HasilUjiForm
  kiriman: KirimanForm
  produksi: ProduksiForm
}

export interface InvestigasiFormState {
  tanggal_investigasi: string
  catatan_umum: string
  items: ItemForm[]
}

// ─── Util kecil ───────────────────────────────────────────────────────────────

let keyCounter = 0
/** Kunci unik lokal. crypto.randomUUID sengaja tidak dipakai (tidak tersedia di http non-localhost). */
export function newKey(): string {
  keyCounter += 1
  return `r${Date.now().toString(36)}${keyCounter}`
}

/** number | "12,5" | "12.50" | "" | null -> number | null */
export function parseNum(v: NumInput | null | undefined): number | null {
  if (v === null || v === undefined) return null
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  const t = v.trim().replace(',', '.')
  if (t === '') return null
  const x = Number(t)
  return Number.isFinite(x) ? x : null
}

/** Nilai ketikan -> ton, dibulatkan 3 desimal (ketelitian 1 kg). */
export function keTon(v: NumInput, unit: UnitStok): number | null {
  const x = parseNum(v)
  if (x === null) return null
  return Math.round(unit === 'kg' ? x : x * 1000) / 1000
}

const nul = (v: string): string | null => {
  const t = v.trim()
  return t === '' ? null : t
}
const str = (v?: string | null): string => v ?? ''
const tgl = (v?: string | null): string => (v ? v.slice(0, 10) : '')
const numIn = (v: DecimalValue | undefined): NumInput => {
  const x = parseNum(v)
  return x === null ? '' : x
}
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)

// ─── Respons -> form ──────────────────────────────────────────────────────────

function toItemForm(it: InvestigasiItem): ItemForm {
  const hu = it.hasil_uji ?? {}
  const k = it.kiriman ?? {}
  const p = it.produksi ?? {}
  return {
    fkp_item_id: it.fkp_item_id,
    nama_produk: it.nama_produk,
    hasil_uji: {
      kondisi_fisik: str(hu.kondisi_fisik),
      aroma: str(hu.aroma),
      warna: str(hu.warna),
      tekstur: str(hu.tekstur),
      kadar_air_awal: numIn(hu.kadar_air_awal),
      kadar_air_investigasi: numIn(hu.kadar_air_investigasi),
      temuan_lain: str(hu.temuan_lain),
    },
    kiriman: {
      tanggal_kirim: tgl(k.tanggal_kirim),
      distributor_id: k.distributor_id ?? null,
      armada: str(k.armada),
      nomor_kendaraan: str(k.nomor_kendaraan),
      kondisi_armada: str(k.kondisi_armada),
      jumlah: numIn(k.jumlah),
      satuan: str(k.satuan),
      kondisi_loading: str(k.kondisi_loading),
      baris: (k.baris ?? []).map((r) => ({
        key: r.id ?? newKey(),
        tanggal_kirim: tgl(r.tanggal_kirim),
        distributor_id: r.distributor_id ?? null,
        jumlah: numIn(r.jumlah),
        satuan: str(r.satuan),
      })),
    },
    produksi: {
      nama_karu: str(p.nama_karu),
      nama_qc: str(p.nama_qc),
      jumlah_produksi: numIn(p.jumlah_produksi),
      satuan_produksi: str(p.satuan_produksi),
      tanggal_produksi: tgl(p.tanggal_produksi),
      shift: str(p.shift),
      kadar_air: numIn(p.kadar_air),
      bulky: numIn(p.bulky),
      umur_tepung_terigu: str(p.umur_tepung_terigu),
      trouble_proses: str(p.trouble_proses),
      catatan: str(p.catatan),
      // stok_saat_ini: numIn(p.stok_saat_ini),
      // satuan_stok: str(p.satuan_stok),
      stok: numIn(p.stok_ton),
      stok_unit: 'ton',
    },
  }
}

export function toFormState(resp: InvestigasiResponse): InvestigasiFormState {
  return {
    tanggal_investigasi: tgl(resp.fkp.tanggal_investigasi),
    catatan_umum: str(resp.fkp.catatan_umum),
    items: resp.items.map(toItemForm),
  }
}

// ─── Form -> payload ──────────────────────────────────────────────────────────

const hasilPayload = (h: HasilUjiForm): HasilUjiPayload => ({
  kondisi_fisik: nul(h.kondisi_fisik),
  aroma: nul(h.aroma),
  warna: nul(h.warna),
  tekstur: nul(h.tekstur),
  kadar_air_awal: parseNum(h.kadar_air_awal),
  kadar_air_investigasi: parseNum(h.kadar_air_investigasi),
  temuan_lain: nul(h.temuan_lain),
})

const kirimanHeader = (k: KirimanForm): Omit<KirimanPayload, 'baris'> => ({
  tanggal_kirim: nul(k.tanggal_kirim),
  distributor_id: k.distributor_id,
  armada: nul(k.armada),
  nomor_kendaraan: nul(k.nomor_kendaraan),
  kondisi_armada: nul(k.kondisi_armada),
  jumlah: parseNum(k.jumlah),
  satuan: nul(k.satuan),
  kondisi_loading: nul(k.kondisi_loading),
})

const produksiPayload = (p: ProduksiForm): ProduksiPayload => ({
  nama_karu: nul(p.nama_karu),
  nama_qc: nul(p.nama_qc),
  jumlah_produksi: parseNum(p.jumlah_produksi),
  satuan_produksi: nul(p.satuan_produksi),
  tanggal_produksi: nul(p.tanggal_produksi),
  shift: nul(p.shift),
  kadar_air: parseNum(p.kadar_air),
  bulky: parseNum(p.bulky),
  umur_tepung_terigu: nul(p.umur_tepung_terigu),
  trouble_proses: nul(p.trouble_proses),
  catatan: nul(p.catatan),
  // stok_saat_ini: parseNum(p.stok_saat_ini),
  // satuan_stok: nul(p.satuan_stok),
  stok_ton: keTon(p.stok, p.stok_unit),
})

/** Baris dianggap kosong bila tanggal, distributor, dan jumlah semuanya kosong (satuan diabaikan; ada default). */
export const isBlankBaris = (r: KirimanBarisForm): boolean =>
  !r.tanggal_kirim && !r.distributor_id && parseNum(r.jumlah) === null

const barisNorm = (rows: KirimanBarisForm[]) =>
  rows
    .filter((r) => !isBlankBaris(r))
    .map((r) => ({
      tanggal_kirim: nul(r.tanggal_kirim),
      distributor_id: r.distributor_id,
      jumlah: parseNum(r.jumlah),
      satuan: nul(r.satuan),
    }))

function barisPayload(
  rows: KirimanBarisForm[],
  namaProduk: string,
): { baris: KirimanBarisPayload[]; errors: string[] } {
  const baris: KirimanBarisPayload[] = []
  const errors: string[] = []
  rows
    .filter((r) => !isBlankBaris(r))
    .forEach((r, i) => {
      const jumlah = parseNum(r.jumlah)
      const satuan = nul(r.satuan)
      const lengkap =
        !!r.tanggal_kirim &&
        !!r.distributor_id &&
        jumlah !== null &&
        Number.isInteger(jumlah) &&
        jumlah > 0 &&
        satuan !== null
      if (!lengkap) {
        errors.push(
          `Baris pengiriman ke-${i + 1} pada ${namaProduk} belum lengkap (tanggal, distributor, jumlah bulat lebih dari 0, satuan).`,
        )
        return
      }
      baris.push({
        tanggal_kirim: r.tanggal_kirim,
        distributor_id: r.distributor_id as string,
        jumlah: jumlah as number,
        satuan: satuan as string,
      })
    })
  return { baris, errors }
}

export interface BuildResult {
  payload: InvestigasiUpsertPayload
  /** Galat validasi sisi klien; bila tidak kosong, jangan kirim. */
  errors: string[]
  hasChanges: boolean
}

/** Bandingkan state sekarang dengan baseline; kirim hanya bagian yang berubah. */
export function buildPayload(cur: InvestigasiFormState, base: InvestigasiFormState): BuildResult {
  const payload: InvestigasiUpsertPayload = {}
  const errors: string[] = []

  if (nul(cur.tanggal_investigasi) !== nul(base.tanggal_investigasi)) {
    payload.tanggal_investigasi = nul(cur.tanggal_investigasi)
  }
  if (nul(cur.catatan_umum) !== nul(base.catatan_umum)) {
    payload.catatan_umum = nul(cur.catatan_umum)
  }

  const items: ItemInputPayload[] = []
  for (const it of cur.items) {
    const b = base.items.find((x) => x.fkp_item_id === it.fkp_item_id)
    const out: ItemInputPayload = { fkp_item_id: it.fkp_item_id }
    let changed = false

    if (!b || !same(hasilPayload(it.hasil_uji), hasilPayload(b.hasil_uji))) {
      out.hasil_uji = hasilPayload(it.hasil_uji)
      changed = true
    }

    const headerChanged = !b || !same(kirimanHeader(it.kiriman), kirimanHeader(b.kiriman))
    const barisChanged = !b || !same(barisNorm(it.kiriman.baris), barisNorm(b.kiriman.baris))
    if (headerChanged || barisChanged) {
      const k: KirimanPayload = { ...kirimanHeader(it.kiriman) }
      if (barisChanged) {
        const r = barisPayload(it.kiriman.baris, it.nama_produk)
        errors.push(...r.errors)
        k.baris = r.baris
      }
      out.kiriman = k
      changed = true
    }

    if (!b || !same(produksiPayload(it.produksi), produksiPayload(b.produksi))) {
      out.produksi = produksiPayload(it.produksi)
      changed = true
    }

    if (changed) items.push(out)
  }
  if (items.length > 0) payload.items = items

  return { payload, errors, hasChanges: Object.keys(payload).length > 0 }
}

// ─── Reducer murni untuk pembaruan state ──────────────────────────────────────

function mapItem(
  s: InvestigasiFormState,
  idx: number,
  fn: (it: ItemForm) => ItemForm,
): InvestigasiFormState {
  return { ...s, items: s.items.map((it, i) => (i === idx ? fn(it) : it)) }
}

export const patchHasil = (s: InvestigasiFormState, idx: number, patch: Partial<HasilUjiForm>) =>
  mapItem(s, idx, (it) => ({ ...it, hasil_uji: { ...it.hasil_uji, ...patch } }))

export const patchKiriman = (
  s: InvestigasiFormState,
  idx: number,
  patch: Partial<Omit<KirimanForm, 'baris'>>,
) => mapItem(s, idx, (it) => ({ ...it, kiriman: { ...it.kiriman, ...patch } }))

export const patchProduksi = (s: InvestigasiFormState, idx: number, patch: Partial<ProduksiForm>) =>
  mapItem(s, idx, (it) => ({ ...it, produksi: { ...it.produksi, ...patch } }))

export const addBaris = (s: InvestigasiFormState, idx: number) =>
  mapItem(s, idx, (it) => ({
    ...it,
    kiriman: {
      ...it.kiriman,
      baris: [
        ...it.kiriman.baris,
        { key: newKey(), tanggal_kirim: '', distributor_id: null, jumlah: '', satuan: 'zak' },
      ],
    },
  }))

export const patchBaris = (
  s: InvestigasiFormState,
  idx: number,
  key: string,
  patch: Partial<Omit<KirimanBarisForm, 'key'>>,
) =>
  mapItem(s, idx, (it) => ({
    ...it,
    kiriman: {
      ...it.kiriman,
      baris: it.kiriman.baris.map((r) => (r.key === key ? { ...r, ...patch } : r)),
    },
  }))

export const removeBaris = (s: InvestigasiFormState, idx: number, key: string) =>
  mapItem(s, idx, (it) => ({
    ...it,
    kiriman: { ...it.kiriman, baris: it.kiriman.baris.filter((r) => r.key !== key) },
  }))
