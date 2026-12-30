// src/types/bapkp.ts
//
// Tipe untuk BAPKP (Berita Acara Pemeriksaan Keluhan Pelanggan, SPP/QC/FORM/25).
//
// Diselaraskan dengan backend setelah Tahap 2:
//  - item BAPKP sudah dihapus (tidak ada lagi umur produk, tanggal dikirim, lama di gudang,
//    tanggal kadaluarsa, atau kondisi sample per item; data itu kini ada di Data Investigasi
//    Komplain atau diturunkan dari FkpItem)
//  - hari_pemeriksaan dihapus (dihitung backend dari tanggal)
//  - sumber_ketidaksesuaian ditambahkan

// ─── INPUT (dikirim ke backend) ─────────────────────────────────────────────

export type SumberKetidaksesuaian = 'internal' | 'pelanggan'

export interface BapkpCreatePayload {
    /** Kosongkan agar nomor dibuat otomatis oleh backend. */
    nomor_ba?: string | null
    tanggal_pemeriksaan?: string | null     // YYYY-MM-DD
    tanggal_diterima_qc?: string | null     // YYYY-MM-DD
    catatan_pemeriksaan?: string | null
    sumber_ketidaksesuaian?: SumberKetidaksesuaian | null
}

// PATCH: semua opsional. PERHATIAN: backend (update_bapkp) mengabaikan nilai null, jadi field
// yang sudah terisi tidak bisa dikosongkan lewat PATCH.
export type BapkpUpdatePayload = Partial<BapkpCreatePayload>

// ─── OUTPUT: DRAFT (auto-fill sebelum create) ──────────────────────────────

export interface BapkpDraftItem {
    fkp_item_id: string
    nama_produk: string
    jenis_kemasan?: string | null
    batch_number?: string | null
    qty?: number | null
    expired_date?: string | null
    deskripsi_keluhan?: string | null
    ada_sample_keluhan?: string | null
    kondisi_sample?: string | null          // kondisi KEMASAN sample menurut pelapor (read-only)
}

export interface BapkpDraftResponse {
    fkp_id: string
    nomor_fkp: string
    tanggal_pengajuan?: string | null
    prioritas?: string | null

    outlet_nama?: string | null
    outlet_alamat?: string | null
    outlet_no_hp?: string | null
    outlet_email?: string | null
    distributor_nama?: string | null

    items: BapkpDraftItem[]

    nomor_ba_disarankan: string
    sudah_ada_bapkp: boolean
}

// ─── OUTPUT: FULL DETAIL (gabungan FKP + BAPKP) ────────────────────────────

export interface BapkpItemDetail {
    fkp_item_id: string
    nama_produk: string
    jenis_kemasan?: string | null
    batch_number?: string | null
    qty?: number | null
    expired_date?: string | null
    deskripsi_keluhan?: string | null
    ada_sample_keluhan?: string | null
    kondisi_sample?: string | null
}

export interface BapkpResponse {
    id: string
    fkp_id: string
    nomor_fkp: string
    nomor_ba: string

    tanggal_pemeriksaan?: string | null
    tanggal_diterima_qc?: string | null
    tenggat_terpenuhi?: boolean | null
    catatan_pemeriksaan?: string | null
    sumber_ketidaksesuaian?: SumberKetidaksesuaian | null

    outlet_nama?: string | null
    distributor_nama?: string | null

    items: BapkpItemDetail[]

    dibuat_oleh: string
    created_at: string
    updated_at: string
}

// ─── Konstanta pilihan (dipakai form) ───────────────────────────────────────

export const SUMBER_KETIDAKSESUAIAN_OPTIONS: { value: SumberKetidaksesuaian; label: string }[] = [
    { value: 'internal', label: 'Internal: Ketidaksesuaian akibat proses produksi' },
    { value: 'pelanggan', label: 'Eksternal: Ketidaksesuaian di luar proses produksi' },
]

/** @deprecated BAPKP tidak lagi menulis kondisi sample. Dipertahankan agar impor lama tidak rusak. */
export const KONDISI_SAMPLE_OPTIONS = [
    { value: 'utuh', label: 'Utuh' },
    { value: 'terbuka', label: 'Terbuka' },
    { value: 'lainnya', label: 'Lain-lain (isi manual)' },
] as const

// Status FKP yang boleh dibuatkan BAPKP (harus sinkron dengan _STATUS_BOLEH_BUAT_BAPKP di
// app/services/bapkp_service.py, yaitu investigasi_qc_service.STATUS_QC_BOLEH_ISI).
export const BAPKP_ELIGIBLE_STATUS = [
    'in_investigation',
    'investigated',
    'rsm_approval_final',
    'accepted',
    'in_process',
] as const
