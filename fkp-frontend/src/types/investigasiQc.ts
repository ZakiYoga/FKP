// src/types/investigasiQc.ts
//
// Cermin kontrak backend "Data Investigasi Komplain" (app/schemas/investigasi_qc.py):
//   GET   /api/fkp/{fkp_id}/investigasi-qc       -> InvestigasiResponse
//   PATCH /api/fkp/{fkp_id}/investigasi-qc       -> InvestigasiResponse
//   GET   /api/fkp/{fkp_id}/investigasi-qc/pdf   -> application/pdf
//
// Semua field tampilan dibuat opsional/nullable supaya selisih kecil dengan backend tidak
// menjatuhkan halaman. Bila ada nama field yang berbeda dari schema backend, perbaiki di
// SATU file ini; kompiler akan menunjukkan semua tempat yang terdampak.

/**
 * Kolom Decimal backend (kadar air, bulky). Pydantic v2 menserialisasi Decimal sebagai
 * STRING ("12.50"), jadi frontend harus siap menerima number maupun string.
 */
export type DecimalValue = number | string | null

// ─── Respons ──────────────────────────────────────────────────────────────────

export interface InvestigasiFkpInfo {
  fkp_id: string
  nomor_fkp: string
  /** false = header investigasi belum pernah disimpan (respons berupa draft kosong). */
  sudah_ada: boolean
  /** Datetime ISO (tanggal pengajuan FKP). */
  tanggal_fkp?: string | null
  /** Nama distributor asal FKP. */
  asal_fkp?: string | null
  /** Datetime ISO; diturunkan backend dari riwayat status, tidak disimpan. */
  tanggal_diterima_qc?: string | null
  /** "YYYY-MM-DD". */
  tanggal_investigasi?: string | null
  catatan_umum?: string | null
}

export interface HasilUji {
  kondisi_fisik?: string | null
  aroma?: string | null
  warna?: string | null
  tekstur?: string | null
  kadar_air_awal?: DecimalValue
  kadar_air_investigasi?: DecimalValue
  temuan_lain?: string | null
}

export interface KirimanBaris {
  id?: string
  /** "YYYY-MM-DD". */
  tanggal_kirim: string
  distributor_id: string
  distributor_nama?: string | null
  jumlah: number
  satuan: string
}

export interface Kiriman {
  tanggal_kirim?: string | null
  distributor_id?: string | null
  distributor_nama?: string | null
  armada?: string | null
  nomor_kendaraan?: string | null
  kondisi_armada?: string | null
  jumlah?: number | null
  satuan?: string | null
  kondisi_loading?: string | null
  baris?: KirimanBaris[]
}

export interface Produksi {
  nama_karu?: string | null
  nama_qc?: string | null
  jumlah_produksi?: number | null
  satuan_produksi?: string | null
  tanggal_produksi?: string | null
  shift?: string | null
  kadar_air?: DecimalValue
  bulky?: DecimalValue
  umur_tepung_terigu?: string | null
  trouble_proses?: string | null
  catatan?: string | null
  // stok_saat_ini?: number | null
  // satuan_stok?: string | null
  stok_ton?: DecimalValue
}

export interface InvestigasiItem {
  fkp_item_id: string
  nama_produk: string
  /** Jumlah keluhan pada FkpItem. */
  qty: number
  jenis_kemasan?: string | null
  /** Kode produksi. */
  batch_number?: string | null
  expired_date?: string | null
  tanggal_pembelian?: string | null
  hasil_uji?: HasilUji | null
  kiriman?: Kiriman | null
  produksi?: Produksi | null
  /** Dihitung backend; frontend hanya menampilkan. */
  umur_di_gudang_hari?: number | null
  umur_saat_investigasi_hari?: number | null
}

export interface InvestigasiResponse {
  fkp: InvestigasiFkpInfo
  items: InvestigasiItem[]
}

// ─── Payload PATCH (semua field opsional; null = kosongkan, tidak dikirim = tidak diubah) ──

export interface HasilUjiPayload {
  kondisi_fisik: string | null
  aroma: string | null
  warna: string | null
  tekstur: string | null
  kadar_air_awal: number | null
  kadar_air_investigasi: number | null
  temuan_lain: string | null
}

export interface KirimanBarisPayload {
  tanggal_kirim: string
  distributor_id: string
  jumlah: number
  satuan: string
}

export interface KirimanPayload {
  tanggal_kirim: string | null
  distributor_id: string | null
  armada: string | null
  nomor_kendaraan: string | null
  kondisi_armada: string | null
  jumlah: number | null
  satuan: string | null
  kondisi_loading: string | null
  /** Bila dikirim, MENGGANTI seluruh baris (kirim [] = hapus semua). Bila tidak, baris tidak disentuh. */
  baris?: KirimanBarisPayload[]
}

export interface ProduksiPayload {
  nama_karu: string | null
  nama_qc: string | null
  jumlah_produksi: number | null
  satuan_produksi: string | null
  tanggal_produksi: string | null
  shift: string | null
  kadar_air: number | null
  bulky: number | null
  umur_tepung_terigu: string | null
  trouble_proses: string | null
  catatan: string | null
  // stok_saat_ini: number | null
  // satuan_stok: string | null
  stok_ton: number | null
}

export interface ItemInputPayload {
  fkp_item_id: string
  hasil_uji?: HasilUjiPayload
  kiriman?: KirimanPayload
  produksi?: ProduksiPayload
}

export interface InvestigasiUpsertPayload {
  tanggal_investigasi?: string | null
  catatan_umum?: string | null
  items?: ItemInputPayload[]
}
