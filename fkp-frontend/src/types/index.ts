import type { WilayahLengkap } from '@/types/wilayah'

// ─── AUTH ──────────────────────────────────────────────

export type Gender = 'male' | 'female'

export interface RoleInfo {
  id: string
  kode_role: string
  nama_role: string
}

export interface UserMe {
  id: string
  first_name: string
  last_name: string | null
  full_name: string
  gender: Gender | null
  avatar_path: string | null
  email: string
  no_telepon: string | null
  is_active: boolean
  last_login: string | null
  created_at: string
  role: RoleInfo | null
  email_verified_at: string | null
  pending_email?: string | null
}

export interface LoginRequest {
  email: string
  password: string
}

export interface LoginResponse {
  access_token: string
  token_type: string
  expires_in: number
  user: UserMe
}

export interface UpdateProfilePayload {
  first_name?: string
  last_name?: string | null
  gender?: Gender | null
  no_telepon?: string | null
}

export interface ChangePasswordPayload {
  old_password: string
  new_password: string
}

export interface UpdateProfilePayload {
  first_name?: string
  last_name?: string | null
  gender?: Gender | null
  no_telepon?: string | null
}

export interface ChangePasswordPayload {
  old_password: string
  new_password: string
}

// ─── FKP STATUS ───────────────────────────────────────────────────────────────

export type FkpStatusKey =
  | 'draft'
  | 'submitted'
  | 'apsm_reviewed'
  | 'rsm_approval_investigasi'
  | 'in_investigation'
  | 'investigated'
  | 'rsm_approval_resolusi'
  | 'direktur_approval'
  | 'rsm_approval_final'
  | 'accepted'
  | 'in_process'
  | 'need_revision'
  | 'rejected'
  | 'closed'
  | 'pcs_ditangani_apsm'

/** @deprecated Semua FKP kini 'reguler'. Dipertahankan agar data lama tetap terbaca. */
export type FkpPrioritas = 'top_urgent' | 'urgent' | 'reguler' | 'low'
export type JalurFkp = 'pcs' | 'approval_rsm' | 'approval_direktur'
export type TahapPcs = 'dalam_pengajuan' | 'dalam_proses' | 'selesai'
export type JenisKemasan = 'karton' | 'ball' | 'zak' | 'pcs'
export type TipeResolusi = 'tukar_barang' | 'potong_tagihan'
export type MetodePenangananFisik =
  | 'dimusnahkan'
  | 'dijual_pakan_ternak'
  | 'dijual_limbah'
  | 'dikirim_ke_ho'
  | 'lainnya'
export type StatusItem = 'pending' | 'diterima' | 'ditolak'

// ─── Sample Keluhan — dropdown bertingkat (BARU) ─────────────────────────────
// Cermin enum backend AdaSampleKeluhan / KondisiSample (app/models/fkp.py).
export type AdaSampleKeluhan = 'ada' | 'foto'
export type KondisiSample = 'utuh' | 'terbuka' | 'kemasan_plastik' | 'lainnya'

export const KONDISI_SAMPLE_LABEL: Record<KondisiSample, string> = {
  utuh: 'Kemasan Utuh (segel)',
  terbuka: 'Kemasan Sudah Dibuka',
  kemasan_plastik: 'Kemasan Plastik (sample kecil untuk analisa QC)',
  lainnya: 'Lainnya',
}

export type RekomendasiPenanganan =
  | 'musnahkan'
  | 'jual_pakan_ternak'
  | 'jual_limbah'
  | 'kirim_ke_ho'

export type RekomendasiKompensasi =
  | 'ganti_barang'
  | 'potong_tagihan'

// ─── LABEL MAPS ───────────────────────────────────────────────────────────────

export const FKP_STATUS_LABEL: Record<FkpStatusKey, string> = {
  draft: 'Draft',
  submitted: 'Menunggu Review APSM',
  apsm_reviewed: 'Direview APSM — Menunggu Admin HO',
  rsm_approval_investigasi: 'Menunggu Persetujuan RSM (Investigasi)',
  in_investigation: 'Sedang Diinvestigasi QC',
  investigated: 'Investigasi Selesai',
  rsm_approval_resolusi: 'Menunggu Persetujuan RSM (Resolusi)',
  direktur_approval: 'Menunggu Persetujuan Direktur',
  rsm_approval_final: 'Menunggu Persetujuan Akhir RSM',
  accepted: 'Disetujui — Menunggu Proses Resolusi',
  in_process: 'Sedang Diproses',
  need_revision: 'Perlu Revisi',
  rejected: 'Ditolak',
  closed: 'Selesai / Ditutup',
  pcs_ditangani_apsm: 'Ditangani APSM',
}

export const FKP_PRIORITAS_LABEL: Record<FkpPrioritas, string> = {
  top_urgent: 'Top Urgent',
  urgent: 'Urgent',
  reguler: 'Reguler',
  low: 'Low',
}

export const TAHAP_PCS_ORDER: TahapPcs[] = ['dalam_pengajuan', 'dalam_proses', 'selesai']

// Label untuk APSM (dropdown dan checkbox)
export const TAHAP_PCS_LABEL_APSM: Record<TahapPcs, string> = {
  dalam_pengajuan: 'Dalam proses pengajuan',
  dalam_proses: 'Dalam proses',
  selesai: 'Close',
}

// Label untuk pembuat FKP dan role lain
export const TAHAP_PCS_LABEL_USER: Record<TahapPcs, string> = {
  dalam_pengajuan: 'Dalam pengajuan',
  dalam_proses: 'Dalam proses penggantian',
  selesai: 'Selesai',
}

// Sesuaikan istilah RSM/MSM dengan UI Anda.
export const JALUR_LABEL: Record<JalurFkp, string> = {
  pcs: 'Pcs (ditangani APSM)',
  approval_rsm: 'Approval RSM',
  approval_direktur: 'Approval Direktur',
}

export const JENIS_KELUHAN_LABEL: Record<string, string> = {
  menggumpal: 'Produk menggumpal',
  berkutu: 'Berkutu / berjamur',
  bau_apek: 'Bau tidak sedap / apek',
  kemasan_bocor: 'Kemasan bocor / digigit tikus / berlubang',
  benda_asing: 'Ditemukan benda asing',
  // expired:               'Produk kadaluarsa',
  salah_produk: 'Produk tidak sesuai pesanan',
  lainnya: 'Lainnya',
}

export const METODE_PENANGANAN_LABEL: Record<MetodePenangananFisik, string> = {
  dimusnahkan: 'Dimusnahkan',
  dijual_pakan_ternak: 'Dijual sebagai pakan ternak',
  dijual_limbah: 'Dijual ke limbah',
  dikirim_ke_ho: 'Dikirim kembali ke Head Office',
  lainnya: 'Lainnya',
}

export const TIPE_RESOLUSI_LABEL: Record<TipeResolusi, string> = {
  tukar_barang: 'Tukar Barang',
  potong_tagihan: 'Potong Tagihan / Cashback',
}

export const REKOMENDASI_PENANGANAN_LABEL: Record<RekomendasiPenanganan, string> = {
  musnahkan: 'Dimusnahkan',
  jual_pakan_ternak: 'Dijual pakan ternak',
  jual_limbah: 'Dijual ke limbah',
  kirim_ke_ho: 'Dikirim ke HO',
}

export const REKOMENDASI_KOMPENSASI_LABEL: Record<RekomendasiKompensasi, string> = {
  ganti_barang: 'Ganti barang',
  potong_tagihan: 'Potong tagihan',
}

// ─── AREA & WILAYAH ───────────────────────────────────────────────────────────

export interface Provinsi {
  id: number
  nama_provinsi: string
}

export interface Area {
  id: string
  kode_area: string
  nama_area: string
  pic_user_id: string | null
  status: string
  created_at: string
  updated_at: string
  provinsi: Provinsi[]
}

// ─── DISTRIBUTOR & OUTLET ─────────────────────────────────────────────────────

export interface Distributor {
  id: string
  area_id: string
  kelurahan_id?: number | null
  kode_distributor: string
  nama_perusahaan: string
  pemilik: string
  npwp: string | null
  no_telepon: string | null
  email_perusahaan?: string | null
  alamat_lengkap: string | null
  kode_pos?: string | null
  status: string
  created_at?: string
  updated_at?: string
  pic_user_id?: string | null
}

export interface Outlet {
  id: string
  distributor_id: string
  kode_outlet: string
  nama_toko: string
  pemilik_toko: string
  tipe_toko: string
  no_hp: string | null
  email: string | null
  alamat_lengkap: string | null
  kode_pos?: string | null
  latitude?: number | null
  longitude?: number | null
  foto_url: string | null
  pic_user_id: string | null
  status: string
  kelurahan_id?: number | null
  created_at?: string
  updated_at?: string
  wilayah?: WilayahLengkap | null
}

// ─── PROFILE: DISTRIBUTOR ────────────────────────────────────────────────────
export interface DistributorDetail extends Distributor {
  can_edit: boolean
  edit_blocked_reason: string | null
  is_primary: boolean
  jabatan: string | null
  kelurahan_id: number | null
  wilayah?: WilayahLengkap | null
  kode_pos?: string | null
  latitude?: number | null
  longitude?: number | null
}

// Cermin DistributorSelfUpdate di BE (extra="forbid")
export interface DistributorSelfUpdate {
  nama_perusahaan?: string
  pemilik?: string
  no_telepon?: string | null
  email_perusahaan?: string | null
  alamat_lengkap?: string | null
  kode_pos?: string | null
  latitude?: number | null
  longitude?: number | null
  kelurahan_id?: number | null
  npwp?: string | null   // BE menolak null (400) jika NPWP sudah terisi
}

// ─── PRODUCT ──────────────────────────────────────────────────────────────────

export const PRODUCT_CLASS_OPTIONS = ['fighting', 'general', 'premium'] as const
export type ProductClass = (typeof PRODUCT_CLASS_OPTIONS)[number]

export const PRODUCT_CLASS_LABEL: Record<ProductClass, string> = {
  fighting: 'Fighting',
  general: 'General',
  premium: 'Premium',
}

export interface Product {
  id: string
  kode_produk: string
  nama_produk: string
  class: ProductClass
  /** @deprecated Kemasan utama saja. Untuk UI baru pakai `kemasan_tersedia`. */
  jenis_kemasan: JenisKemasan
  /** Semua kemasan produk (dari backend, sudah terurut). */
  kemasan_tersedia: string[]
  /** Isi kemasan besar dalam pcs. Zak dan produk pcs-saja = 1; ball/karton >= 2. */
  qty_per_kemasan?: number | null
  /** Berat per SATUAN TERKECIL (gram): per zak untuk zak, per pcs untuk kemasan lain. */
  berat_gr: number | null
  foto_url: string | null
  is_active: boolean
}

// ─── FKP ITEM ─────────────────────────────────────────────────────────────────

export interface FkpItem {
  id: string
  fkp_id: string
  product_id: string
  jenis_kemasan: string | null
  qty: number
  batch_number: string | null
  expired_date: string | null
  ada_sample_keluhan: string
  ada_foto_sample: boolean
  kondisi_sample: string | null
  kondisi_sample_lainnya: string | null
  tanggal_pembelian: string | null
  tanggal_dikonsumsi: string | null
  jenis_keluhan: string
  jenis_keluhan_custom: string | null
  deskripsi_keluhan: string | null

  rekomendasi_penanganan_apsm: RekomendasiPenanganan | null
  rekomendasi_kompensasi_apsm: RekomendasiKompensasi | null
  catatan_apsm: string | null
  persentase_disetujui_apsm: number | null

  // LEGACY: Admin HO tidak lagi mengisi field ini (langkah rekomendasi
  // admin_ho dihapus dari alur). Dipertahankan read-only untuk data
  // historis FKP lama — akan selalu null untuk FKP baru.
  rekomendasi_penanganan_admin_ho: RekomendasiPenanganan | null
  rekomendasi_kompensasi_admin_ho: RekomendasiKompensasi | null
  catatan_admin_ho: string | null
  persentase_disetujui_admin_ho: number | null

  status_item: StatusItem
  catatan_qc: string | null
  alasan_penolakan: string | null
  persentase_disetujui_qc: number | null

  qty_disetujui: number | null

  created_at: string
  updated_at: string
}

export interface FkpItemCreatePayload {
  product_id: string
  jenis_kemasan?: string | null
  qty: number
  batch_number?: string | null
  expired_date?: string | null
  ada_sample_keluhan: string
  ada_foto_sample: boolean
  // BARU — dikirim null kalau ada_sample_keluhan !== "ada".
  kondisi_sample?: string | null
  kondisi_sample_lainnya?: string | null
  tanggal_pembelian?: string | null
  tanggal_dikonsumsi?: string | null
  jenis_keluhan: string
  deskripsi_keluhan?: string | null
}

// ─── FKP ──────────────────────────────────────────────────────────────────────

export interface FkpAttachment {
  id: string
  fkp_id: string
  fkp_item_id: string | null
  sample_shipment_id: string | null //Tambah ini
  tipe_file: string
  nama_file: string
  url: string
  ukuran_bytes: number | null
  uploaded_by: string
  uploaded_at: string
  tipe_dokumen: string | null
  keterangan: string | null
}

export interface FkpStatusLog {
  id: string
  status_lama: string | null
  status_baru: string
  catatan: string | null
  changed_by: string
  changed_at: string
}

export interface FkpResolution {
  id: string
  fkp_id: string
  tipe_resolusi: TipeResolusi
  metode_penanganan_fisik: MetodePenangananFisik | null
  detail_penanganan: string | null
  nilai_cashback: number | null
  nama_bank: string | null
  nomor_rekening: string | null
  atas_nama: string | null
  nomor_nota_retur: string | null
  nomor_do: string | null
  tanggal_pengiriman: string | null
  ekspedisi: string | null
  resi_pengiriman: string | null
  tanggal_pemusnahan: string | null
  lokasi_pemusnahan: string | null
  keterangan: string | null
  persentase_kompensasi_disetujui: number | null
  nilai_nota_penjualan: number | null
  catatan_finance: string | null
  diproses_finance: boolean | null
  tanggal_proses_finance: string | null
  diteruskan_ke_warehouse: boolean
  tanggal_diteruskan_ke_warehouse: string | null
  diteruskan_oleh: string | null
  dibuat_oleh: string
  created_at: string
}

export interface FkpDocument {
  id: string
  fkp_id: string
  tipe_dokumen: string
  nomor_dokumen: string | null
  tanggal_dokumen: string | null
  url_file: string
  dibuat_oleh: string
  created_at: string
}
export type FkpAreaInfo = Pick<Area, 'id' | 'kode_area' | 'nama_area' | 'provinsi'>

export interface FkpDetail {
  id: string
  nomor_fkp: string
  outlet_id: string | null
  distributor_id: string
  outlet_info: FkpOutletInfo | null
  distributor_info: FkpDistributorInfo | null
  area_info: FkpAreaInfo | null
  submitted_by: string
  handled_by: string | null
  /** @deprecated selalu 'reguler' untuk FKP baru; jangan tampilkan */
  prioritas: FkpPrioritas
  status: FkpStatusKey
  jalur: JalurFkp | null
  pcs_tahap: TahapPcs | null
  pcs_pengajuan_at: string | null
  pcs_proses_at: string | null
  pcs_selesai_at: string | null
  catatan_distributor: string | null
  lokasi_pembelian: string | null
  catatan_sc_spv: string | null
  catatan_apsm: string | null
  catatan_admin: string | null
  catatan_qc: string | null
  catatan_rsm_investigasi: string | null
  catatan_rsm_resolusi: string | null
  catatan_direktur: string | null
  approved_by_direktur: string | null
  approved_by_rsm_final: string | null
  nomor_surat_jalan: string | null
  tanggal_pengajuan: string | null
  tanggal_selesai: string | null
  masa_penyelesaian_detik?: number | null
  masa_penyelesaian_label?: string | null
  created_at: string
  updated_at: string
  items: FkpItem[]
  status_logs: FkpStatusLog[]
  resolution: FkpResolution | null
  attachments: FkpAttachment[]
  documents: FkpDocument[]
}

export interface FkpDistributorInfo {
  id: string
  nama_perusahaan: string
  kode_distributor: string | null
}

export interface FkpOutletInfo {
  id: string
  nama_toko: string
  kode_outlet: string | null
}

export interface FkpListItem {
  id: string
  product_id: string | null
  nomor_fkp: string
  outlet_id: string | null
  distributor_id: string
  distributor_info: FkpDistributorInfo | null
  outlet_info: FkpOutletInfo | null
  status: FkpStatusKey
  /** @deprecated selalu 'reguler' untuk FKP baru; jangan tampilkan */
  prioritas: string
  jalur: JalurFkp | null
  pcs_tahap: TahapPcs | null
  tanggal_pengajuan: string | null
  created_at: string
  jenis_keluhan: string | null
}

export interface FkpCreatePayload {
  distributor_id: string
  outlet_id?: string | null
  lokasi_pembelian?: string | null
  catatan_distributor?: string | null
  items: FkpItemCreatePayload[]
}

export interface StatusTransitionPayload {
  catatan?: string | null
}

export interface ResolusiPayload {
  // Fase 1 — tipe & metode (wajib saat investigated)
  tipe_resolusi?: string
  metode_penanganan_fisik?: string | null
  detail_penanganan?: string | null
  lokasi_pemusnahan?: string | null
  tanggal_pemusnahan?: string | null
  keterangan?: string | null
  persentase_kompensasi_disetujui?: number | null
  item_qty_disetujui?: Array<{ item_id: string; qty_disetujui: number }> | null
  nama_bank?: string | null
  nomor_rekening?: string | null
  atas_nama?: string | null
  nomor_nota_retur?: string | null
}

// ─── REVIEW PAYLOADS ──────────────────────────────────────────────────────────

export interface ApsmReviewPayload {
  catatan_apsm?: string | null
  item_reviews?: Array<{
    item_id: string
    rekomendasi_penanganan_apsm?: RekomendasiPenanganan | null
    rekomendasi_kompensasi_apsm?: RekomendasiKompensasi | null
    catatan_apsm?: string | null
    persentase_disetujui_apsm?: number | null
  }> | null
}

// PERUBAHAN: Admin HO tidak lagi mengisi rekomendasi per item — sekarang
// murni "teruskan ke RSM" dengan catatan level FKP saja.
export interface AdminHoReviewPayload {
  catatan_admin?: string | null
}

export interface QcInvestigasiPayload {
  sumber_ketidaksesuaian: 'internal' | 'pelanggan'
  catatan_qc?: string | null
  item_results?: {
    item_id: string
    persentase_disetujui_qc?: number | null
    catatan_qc?: string | null
    alasan_penolakan?: string | null
  }[]
  catatan?: string | null
}

// ─── API ERROR ────────────────────────────────────────────────────────────────

export interface ApiError {
  detail: string | { msg: string; type: string }[]
}

// ─── UI ───────────────────────────────────────────────────────────────────────

export interface HeaderProps {
  sidebarOpen: boolean
  onToggleSidebar: () => void
  pageTitle?: string
}
export interface BeritaAcaraItemManual {
  nama_barang: string
  batch_no_ed?: string | null
  jumlah?: string | null
  keterangan?: string | null
}

export interface BeritaAcaraManualPayload {
  fkp_id?: string | null
  nomor_dokumen?: string | null
  tanggal_pelaksanaan?: string | null   // YYYY-MM-DD
  hari?: string | null
  lokasi_pelaksanaan?: string | null
  metode_pemusnahan?: string | null
  lokasi_pemusnahan?: string | null
  pihak_pelaksana?: string | null
  dokumentasi_lampiran?: string | null
  tindak_lanjut?: string | null
  nama_pengaju?: string | null
  nama_saksi_internal?: string | null
  nama_saksi_eksternal?: string | null
  nama_penyetuju?: string | null
  items?: BeritaAcaraItemManual[]
}

export interface BeritaAcaraGenerateResponse {
  message: string
  nomor_dokumen: string
  fkp_id?: string | null
  doc_id?: string | null
  url_download?: string | null
}

export interface DistributorOption {
  id: string
  nama_perusahaan: string
  kode_distributor: string
  alamat_lengkap: string | null
}

// ─── SAMPLE SHIPMENT ────────────────────────────────────────────────────────
export type SampleStatusKey =
  | 'shipped'
  | 'delivered'
  | 'received_by_warehouse'
  | 'forwarded_to_qc'
  | 'under_qc_review'
  | 'examined'
  | 'cancelled'

export const SAMPLE_STATUS_LABEL: Record<SampleStatusKey, string> = {
  shipped: 'Dikirim oleh Pengirim',
  delivered: 'Terkirim ke Tujuan',
  received_by_warehouse: 'Diterima Warehouse',
  forwarded_to_qc: 'Diserahkan ke QC',
  under_qc_review: 'Sedang Diperiksa QC',
  examined: 'Pemeriksaan Selesai',
  cancelled: 'Dibatalkan',
}

// Urutan linear alur normal (dipakai buat progress bar/timeline).
// 'cancelled' sengaja tidak dimasukkan — itu jalur keluar, bukan tahap linear.
export const SAMPLE_STATUS_FLOW: SampleStatusKey[] = [
  'shipped', 'delivered', 'received_by_warehouse',
  'forwarded_to_qc', 'under_qc_review', 'examined',
]

export const SAMPLE_STATUS_TERMINAL: SampleStatusKey[] = ['examined', 'cancelled']

export interface SampleShipment {
  id: string
  fkp_id: string
  fkp_item_id: string
  status: SampleStatusKey

  sender_id: string
  ekspedisi: string
  nomor_resi: string
  tanggal_kirim: string
  catatan_pengirim: string | null
  qty_sample: number

  tanggal_delivered: string | null
  dikonfirmasi_delivered_oleh: string | null

  diterima_oleh: string | null
  nomor_tanda_terima: string | null
  tanggal_diterima: string | null
  catatan_warehouse: string | null

  diperiksa_oleh: string | null
  tanggal_mulai_periksa: string | null
  tanggal_selesai_periksa: string | null
  // Tautan ke hasil uji (Lab QC). INTERNAL ONLY — backend menyaring jadi null untuk
  // role outlet/distributor/sc_spv. Backend sudah TIDAK mengirim hasil_pemeriksaan lagi.
  hasil_uji_id: string | null

  alasan_batal: string | null
  dibatalkan_oleh: string | null
  tanggal_batal: string | null

  created_at: string
  updated_at: string
}

export interface SampleCreatePayload {
  fkp_item_id: string
  ekspedisi: string
  nomor_resi: string
  tanggal_kirim: string  // YYYY-MM-DD
  catatan_pengirim?: string | null
  qty_sample: number
}

export interface SampleReceivePayload {
  nomor_tanda_terima: string
  catatan_warehouse?: string | null
}


export interface SampleCancelPayload {
  alasan_batal: string
}

// ─── WAREHOUSE SURAT JALAN ──────────────────────────────────────────────────
// Modul baru — dokumen pengiriman barang pengganti outbound untuk resolusi
// tukar_barang. PENTING: SJ pertama yang dibuat (walau masih draft) langsung
// men-trigger transisi FKP accepted → in_process di backend — tidak ada
// tombol "Konfirmasi Resolusi" terpisah untuk tukar_barang.

export type SuratJalanStatusKey = 'draft' | 'issued' | 'shipped' | 'delivered'

export const SURAT_JALAN_STATUS_LABEL: Record<SuratJalanStatusKey, string> = {
  draft: 'Draft',
  issued: 'Diterbitkan',
  shipped: 'Dikirim',
  delivered: 'Diterima',
}

export const SURAT_JALAN_STATUS_FLOW: SuratJalanStatusKey[] = [
  'draft', 'issued', 'shipped', 'delivered',
]

export interface WarehouseSuratJalanItem {
  id: string
  fkp_item_id: string | null
  nama_produk: string
  qty: number
  satuan: string
  keterangan: string | null
}

export interface WarehouseSuratJalanItemPayload {
  fkp_item_id?: string | null
  nama_produk: string
  qty: number
  satuan: string
  keterangan?: string | null
}

export interface WarehouseSuratJalan {
  id: string
  fkp_id: string
  nomor_surat_jalan: string
  tanggal_surat_jalan: string
  status: SuratJalanStatusKey

  nama_penerima: string
  alamat_penerima: string
  telepon_penerima: string | null

  ekspedisi: string | null
  nomor_resi: string | null
  tanggal_kirim: string | null
  tanggal_delivered: string | null

  // [PERHATIAN] TIDAK di-rewrite ke endpoint terautentikasi oleh backend
  // (beda dengan FkpAttachment.url). Jangan pakai field ini langsung sebagai
  // href/src — selalu unduh lewat warehouseApi.pdfPath() (endpoint
  // GET .../surat-jalan/{id}/pdf) + openAuthenticatedFile()/downloadAuthenticatedFile().
  // Berguna hanya untuk cek "sudah digenerate belum" (null vs terisi).
  url_pdf: string | null
  catatan: string | null

  dibuat_oleh: string
  created_at: string
  updated_at: string

  items: WarehouseSuratJalanItem[]
}

export interface SuratJalanCreatePayload {
  nomor_surat_jalan: string
  tanggal_surat_jalan: string // YYYY-MM-DD
  nama_penerima: string
  alamat_penerima: string
  telepon_penerima?: string | null
  ekspedisi?: string | null
  nomor_resi?: string | null
  tanggal_kirim?: string | null
  catatan?: string | null
  items: WarehouseSuratJalanItemPayload[]
}

export interface SuratJalanUpdatePayload {
  nomor_surat_jalan?: string
  tanggal_surat_jalan?: string
  nama_penerima?: string
  alamat_penerima?: string
  telepon_penerima?: string | null
  ekspedisi?: string | null
  nomor_resi?: string | null
  tanggal_kirim?: string | null
  catatan?: string | null
}

export interface SuratJalanShipPayload {
  ekspedisi?: string | null
  nomor_resi?: string | null
  tanggal_kirim?: string | null
}

// ─── FINANCE INVOICE ────────────────────────────────────────────────────────
// Modul baru — trigger accepted → in_process khusus resolusi potong_tagihan.
// Prasyarat: FkpResolution.nama_bank/nomor_rekening/atas_nama sudah diisi
// lewat fkpApi.updateDetailResolusi() (Fase 2 buat_resolusi) SEBELUM endpoint
// ini dipanggil — backend tidak mengecek ini, tapi PDF invoice akan
// menampilkan rekening kosong kalau belum diisi.

export interface InvoiceCreatePayload {
  nomor_invoice: string
  nilai_nota_penjualan: number
  catatan?: string | null
}

export interface InvoiceResponse {
  id: string
  fkp_id: string
  tipe_dokumen: string
  nomor_dokumen: string | null
  tanggal_dokumen: string | null
  url_file: string
  dibuat_oleh: string
  created_at: string
  // Nilai hasil kalkulasi backend, dikembalikan langsung supaya FE tidak perlu
  // request tambahan untuk menampilkan hasil cashback setelah invoice terbit.
  nilai_nota_penjualan: number | null
  nilai_cashback: number | null
}

export interface ProsesFinancePayload {
  catatan?: string | null
}

// ─── SURAT JALAN INBOX (halaman /surat-jalan) ───────────────────────────────

export interface SuratJalanInboxItem extends WarehouseSuratJalan {
  nomor_fkp: string
  fkp_status: FkpStatusKey
  distributor_nama: string | null
  outlet_nama: string | null
  jumlah_item: number
  total_qty: number
}

export interface SuratJalanSummary {
  counts: Record<SuratJalanStatusKey, number>
  total: number
  perlu_dibuat: number
}

export interface PendingSjItem {
  fkp_item_id: string
  nama_produk: string
  jenis_kemasan: string | null
  satuan_default: string
  qty_keluhan: number
  qty_disetujui: number
  qty_terkirim: number
  sisa_kuota: number
}

export interface PendingSjFkp {
  fkp_id: string
  nomor_fkp: string
  fkp_status: FkpStatusKey
  tanggal_diteruskan_ke_warehouse: string | null
  distributor_nama: string | null
  distributor_kode: string | null
  outlet_nama: string | null
  outlet_kode: string | null
  penerima_default: {
    nama: string | null
    alamat: string | null
    telepon: string | null
  }
  items: PendingSjItem[]
  jumlah_sj_terbit: number
}

export interface SuratJalanInboxParams {
  page?: number
  page_size?: number
  status?: string
  search?: string
  tanggal_dari?: string
  tanggal_sampai?: string
}

export interface PendingSjParams {
  page?: number
  page_size?: number
  search?: string
}

export interface SampleInboxItem extends SampleShipment {
  nomor_fkp: string
  fkp_status: FkpStatusKey
  nama_produk: string
  jenis_kemasan: string | null
  qty_item_keluhan: number
  distributor_nama: string | null
  distributor_kode: string | null
  outlet_nama: string | null
  outlet_kode: string | null
  pengirim_nama: string | null
  jumlah_dokumen: number
}

export interface SampleStatusSummary {
  counts: Record<SampleStatusKey, number>
  total: number
}

export interface SampleInboxParams {
  page?: number
  page_size?: number
  status?: string // satu atau beberapa status dipisah koma
  search?: string
  tanggal_dari?: string
  tanggal_sampai?: string
}
