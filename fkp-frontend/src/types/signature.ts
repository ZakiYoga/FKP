// ─── TANDA TANGAN DIGITAL (Tahap 6) ───────────────────────────────────────────
// Cermin skema backend app/schemas/signature.py. File/hash aset tidak pernah
// dikirim ke FE; gambar hanya lewat endpoint preview (blob + header Auth).

export type SignatureSumber = 'default' | 'manual'
export type SignatureStatus = 'pending' | 'active' | 'inactive'

export interface SignatureAsset {
  id: string
  nama_terang: string
  sumber: SignatureSumber
  status: SignatureStatus
  created_at: string
}

export interface CreateSignatureAssetPayload {
  nama_terang: string
  /** base64 mentah atau data URL "data:image/png;base64,..." */
  png_base64: string
  password_konfirmasi: string
}

/**
 * Pasangan field yang menyertai aksi FKP yang menandatangani. Backend menolak (422)
 * bila hanya salah satu dikirim, jadi selalu dikirim berpasangan lewat tipe ini.
 */
export interface TtdPayload {
  ttd_asset_id: string
  password_konfirmasi: string
}

/** Batas backend (signature_asset_service.MAX_ASET_AKTIF_PER_USER). */
export const MAX_ASET_TTD_AKTIF = 5
export const NAMA_TERANG_MIN = 3
export const NAMA_TERANG_MAX = 100
