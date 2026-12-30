import api from '@/lib/axios'
import type { PenangananFisikPayload } from '@/components/fkp/PenangananFisikFields'
import type { TtdPayload } from '@/types/signature'
import type {
  FkpDetail,
  FkpListItem,
  FkpCreatePayload,
  FkpItem,
  FkpItemCreatePayload,
  ApsmReviewPayload,
  AdminHoReviewPayload,
  QcInvestigasiPayload,
  ResolusiPayload,
  BeritaAcaraGenerateResponse,
  JalurFkp,
  TahapPcs,
} from '@/types'

// Tanda tangan digital: ttd_asset_id + password_konfirmasi dikirim BERPASANGAN dan hanya
// pada aksi yang menandatangani (backend menolak 422 bila hanya salah satu). Tanpa ttd,
// body tidak diubah sama sekali (aksi menolak / jalur pcs / APSM pengaju=reviewer).
export function denganTtd<T extends object>(data: T, ttd?: TtdPayload): T & Partial<TtdPayload> {
  return ttd ? { ...data, ...ttd } : data
}

export interface FkpListParams {
  status?: string
  jalur?: JalurFkp
  outlet_id?: string
  distributor_id?: string
  area_id?: string
  tanggal_dari?: string
  tanggal_sampai?: string
}

export const fkpApi = {
  // ── List & Detail ──────────────────────────────────────────────────────
  list: async (params?: FkpListParams): Promise<FkpListItem[]> => {
    const res = await api.get<FkpListItem[]>('/fkp', { params })
    return res.data
  },

  exportExcel: async (params?: FkpListParams) => {
    return api.get('/fkp/export/excel', {
      params,
      responseType: 'blob',
      timeout: 120000,
    })
  },

  detail: async (id: string): Promise<FkpDetail> => {
    const res = await api.get<FkpDetail>(`/fkp/${id}`)
    return res.data
  },

  // ── Penerbitan Formulir ────────────────────────────────────────────────
  listPenerbitan: async (params?: {
    status?: string
    tanggal_dari?: string
    tanggal_sampai?: string
  }): Promise<FkpListItem[]> => {
    const res = await api.get<FkpListItem[]>('/fkp/penerbitan', { params })
    return res.data
  },

  downloadFormulirPdf: (fkpId: string): string => {
    // Return URL langsung — buka di tab baru agar download native
    return `${api.defaults.baseURL}/fkp/${fkpId}/formulir-pdf`
  },

  // ── CRUD Master FKP ────────────────────────────────────────────────────
  create: async (data: FkpCreatePayload): Promise<FkpDetail> => {
    const res = await api.post<FkpDetail>('/fkp', data)
    return res.data
  },

  update: async (
    id: string,
    data: { outlet_id?: string | null; catatan_distributor?: string | null },
  ): Promise<FkpDetail> => {
    const res = await api.patch<FkpDetail>(`/fkp/${id}`, data)
    return res.data
  },

  // ── Items ──────────────────────────────────────────────────────────────
  addItem: async (fkpId: string, data: FkpItemCreatePayload): Promise<FkpItem> => {
    const res = await api.post<FkpItem>(`/fkp/${fkpId}/items`, data)
    return res.data
  },

  updateItem: async (
    fkpId: string,
    itemId: string,
    data: Partial<FkpItemCreatePayload>,
  ): Promise<FkpItem> => {
    const res = await api.patch<FkpItem>(`/fkp/${fkpId}/items/${itemId}`, data)
    return res.data
  },

  deleteItem: async (fkpId: string, itemId: string): Promise<void> => {
    await api.delete(`/fkp/${fkpId}/items/${itemId}`)
  },

  // ── Upload Attachment ──────────────────────────────────────────────────
  // tipeDokumen opsional — default backend: 'foto_keluhan'. Dikirim sebagai query param.
  uploadAttachment: async (
    fkpId: string,
    file: File,
    fkpItemId?: string | null,
    tipeDokumen?: string | null,
  ): Promise<unknown> => {
    const form = new FormData()
    form.append('file', file)
    const params: Record<string, string> = {}
    if (fkpItemId) params.fkp_item_id = fkpItemId
    if (tipeDokumen) params.tipe_dokumen = tipeDokumen
    const res = await api.post(`/fkp/${fkpId}/attachments`, form, {
      headers: { 'Content-Type': 'multipart/form-data' },
      params,
    })
    return res.data
  },

  deleteAttachment: async (fkpId: string, attachmentId: string): Promise<void> => {
    await api.delete(`/fkp/${fkpId}/attachments/${attachmentId}`)
  },

  // ── Transisi Status ────────────────────────────────────────────────────

  // draft / need_revision → submitted
  // ttd wajib untuk FKP zak/ball/karton; FKP jalur pcs dikirim tanpa body.
  submit: async (id: string, ttd?: TtdPayload): Promise<FkpDetail> => {
    const res = await api.post<FkpDetail>(`/fkp/${id}/submit`, ttd ? { ...ttd } : undefined)
    return res.data
  },

  // submitted → apsm_reviewed
  apsmReview: (id: string, data: ApsmReviewPayload, ttd?: TtdPayload) =>
    api.post<FkpDetail>(`/fkp/${id}/apsm-review`, denganTtd(data, ttd)).then((r) => r.data),

  // apsm_reviewed → rsm_approval_final (jalur RSM, wajib sudah ada resolusi)
  //              | rsm_approval_investigasi (jalur Direktur)
  adminHoReview: (id: string, data: AdminHoReviewPayload, ttd?: TtdPayload) =>
    api.post<FkpDetail>(`/fkp/${id}/admin-ho-review`, denganTtd(data, ttd)).then((r) => r.data),

  // rsm_approval_investigasi → in_investigation (disetujui) | rejected (ditolak)
  rsmApproveInvestigasi: (
    id: string,
    data: { disetujui: boolean; catatan?: string | null },
  ) =>
    api.post<FkpDetail>(`/fkp/${id}/rsm-approve-investigasi`, data).then((r) => r.data),

  // Jalur RSM: rsm_approval_final → accepted (disetujui) | rejected (ditolak)
  // Resolusi sudah dibuat Admin HO sebelum FKP diteruskan.
  // ttd hanya dikirim saat disetujui (menolak: field diabaikan server dan password tidak diverifikasi)
  rsmApproveFinal: (
    id: string,
    data: {
      disetujui: boolean
      catatan?: string | null
      penanganan_fisik?: PenangananFisikPayload
      item_qty_disetujui?: { item_id: string; qty_disetujui: number; alasan_penolakan?: string | null }[]
    },
    ttd?: TtdPayload,
  ) =>
    api.post<FkpDetail>(`/fkp/${id}/rsm-approve-final`, denganTtd(data, ttd)).then((r) => r.data),

  // in_investigation → investigated
  qcInvestigasi: (id: string, data: QcInvestigasiPayload) =>
    api.post<FkpDetail>(`/fkp/${id}/qc-investigasi`, data).then((r) => r.data),

  // Jalur RSM: catatan investigasi QC paralel, TIDAK mengubah status.
  // Valid saat rsm_approval_final, accepted, in_process.
  qcCatatanParalel: (id: string, data: QcInvestigasiPayload) =>
    api.post<FkpDetail>(`/fkp/${id}/qc-catatan-paralel`, data).then((r) => r.data),

  // investigated → rsm_approval_resolusi
  requestResolusiApproval: (id: string, catatan?: string | null) =>
    api
      .post<FkpDetail>(`/fkp/${id}/request-resolusi-approval`, null, {
        params: catatan ? { catatan } : undefined,
      })
      .then((r) => r.data),

  // rsm_approval_resolusi → direktur_approval (disetujui) | rejected (ditolak)
  // ttd hanya dikirim saat disetujui
  rsmApproveResolusi: (
    id: string,
    data: {
      disetujui: boolean
      catatan?: string | null
      penanganan_fisik?: PenangananFisikPayload
      item_qty_disetujui?: { item_id: string; qty_disetujui: number; alasan_penolakan?: string | null }[]
    },
    ttd?: TtdPayload,
  ) =>
    api.post<FkpDetail>(`/fkp/${id}/rsm-approve-resolusi`, denganTtd(data, ttd)).then((r) => r.data),

  // direktur_approval → accepted (disetujui) | rejected (ditolak)
  // ttd hanya dikirim saat disetujui
  direkturApprove: (
    id: string,
    data: { disetujui: boolean; catatan?: string | null },
    ttd?: TtdPayload,
  ) =>
    api.post<FkpDetail>(`/fkp/${id}/direktur-approve`, denganTtd(data, ttd)).then((r) => r.data),

  updateDetailResolusi: (
    id: string,
    data: ResolusiPayload,
  ) =>
    api.post<FkpDetail>(`/fkp/${id}/resolusi`, data).then((r) => r.data),

  // in_process → closed
  close: (id: string, catatan?: string | null) =>
    api
      .post<FkpDetail>(`/fkp/${id}/close`, null, {
        params: catatan ? { catatan } : undefined,
      })
      .then((r) => r.data),

  // Minta revisi — target status mundur ditentukan BE berdasarkan role+status
  requestRevision: (id: string, data: { catatan?: string | null }) =>
    api.post<FkpDetail>(`/fkp/${id}/request-revision`, data).then((r) => r.data),

  // Jalur pcs: majukan tahap penanganan (tidak bisa mundur). Mengembalikan detail terbaru.
  updateTahapPcs: (id: string, data: { tahap: TahapPcs; catatan?: string | null }) =>
    api.patch<FkpDetail>(`/fkp/${id}/pcs/tahap`, data).then((r) => r.data),

  // Tolak FKP — catatan wajib
  reject: (id: string, data: { catatan: string }) =>
    api.post<FkpDetail>(`/fkp/${id}/reject`, data).then((r) => r.data),

  // ── Resolusi ───────────────────────────────────────────────────────────
  createResolusi: (id: string, data: ResolusiPayload) =>
    api.post<FkpDetail>(`/fkp/${id}/resolusi`, data).then((r) => r.data),

  // Jalur RSM: Admin HO / RSM mengisi penanganan fisik, sampai sebelum closed.
  isiPenangananFisik: (id: string, data: PenangananFisikPayload) =>
    api.patch<FkpDetail>(`/fkp/${id}/penanganan-fisik`, data).then((r) => r.data),

  // Resolusi hanya punya dua tipe (tukar_barang, potong_tagihan) dan masing-masing
  // punya pemicu accepted → in_process sendiri (Surat Jalan / invoice), jadi tidak
  // ada endpoint "konfirmasi resolusi". Gate BA pemusnahan dicek di close().

  teruskanKeWarehouse: (fkpId: string, catatan: string | null) =>
    api.post(`/fkp/${fkpId}/teruskan-warehouse`, { catatan }),

  // ── Berita Acara Pemusnahan ────────────────────────────────────────────
  // Tahap 1 — generate draft PDF (belum TTD) via WeasyPrint, disimpan
  // idempotent ke FkpDocument (tipe_dokumen = 'berita_acara_pemusnahan').
  // Panggilan berulang meng-overwrite dokumen yang sama, bukan duplikat.
  generateBeritaAcara: (id: string): Promise<BeritaAcaraGenerateResponse> =>
    api.post<BeritaAcaraGenerateResponse>(`/fkp/${id}/berita-acara`).then((r) => r.data),

  // URL untuk trigger download PDF draft (regenerate-on-demand, streaming).
  // Selalu pakai openAuthenticatedFile() — endpoint ini butuh Authorization
  // header, bukan url_file mentah dari FkpDocumentResponse.
  beritaAcaraPdfPath: (id: string): string => `/api/fkp/${id}/berita-acara/pdf`,
}