// Pemetaan error backend tanda tangan digital → jenis + pesan yang aman ditampilkan.
// Kontrak: dokumen serah terima bagian 6.3.
//
// Hanya 401 yang berarti sesi habis (ditangani interceptor axios). 403 password salah
// dan 429 rate limit BUKAN sesi habis.

import { getErrorMessage } from '@/lib/utils'

/** Persis pesan backend untuk password salah (satu-satunya pembeda dari 403 izin). */
export const PESAN_PASSWORD_SALAH = 'Password konfirmasi salah.'

export type SignatureErrorKind =
  | 'sesi_habis'
  | 'password_salah'
  | 'terlalu_banyak'
  | 'ttd_wajib'
  | 'ttd_tidak_ditemukan'
  | 'slot_sudah_ditandatangani'
  | 'nama_tidak_valid'
  | 'gambar_tidak_valid'
  | 'batas_aset'
  | 'berkas_bermasalah'
  | 'validasi'
  | 'tidak_berizin'
  | 'lainnya'

export interface SignatureErrorInfo {
  kind: SignatureErrorKind
  message: string
  /** Detik tunggu untuk kind 'terlalu_banyak'. */
  retryAfterSec?: number
  /** ID untuk dilaporkan ke administrator (error berkas ttd). */
  requestId?: string
  /** Kode stabil dari backend (error berkas ttd), mis. TTD_ASET_FILE_HILANG. */
  kode?: string
}

interface HttpErrorLike {
  response?: {
    status?: number
    headers?: Record<string, unknown>
    data?: { detail?: unknown } | null
  }
}

/** Default bila server tidak memberi tahu (batas backend: kunci 15 menit). */
export const RETRY_DEFAULT_DETIK = 15 * 60
const RETRY_MAKS_DETIK = 60 * 60

/**
 * Detik tunggu untuk 429. Urutan: header Retry-After (detik), angka "N menit" / "N detik"
 * di pesan, lalu default. TIDAK memakai retryAfterSeconds() dari lib/cooldown karena
 * default-nya cooldown email (60 dtk) dan tidak mengenal satuan menit.
 */
export function retryAfterTtd(error: unknown): number {
  const res = (error as HttpErrorLike | null)?.response
  const header = Number(res?.headers?.['retry-after'])
  if (Number.isFinite(header) && header > 0) return Math.min(Math.ceil(header), RETRY_MAKS_DETIK)

  const detail = res?.data?.detail
  if (typeof detail === 'string') {
    const menit = /(\d+)\s*menit/i.exec(detail)
    if (menit) return Math.min(Number(menit[1]) * 60, RETRY_MAKS_DETIK)
    const detik = /(\d+)\s*detik/i.exec(detail)
    if (detik) return Math.min(Number(detik[1]), RETRY_MAKS_DETIK)
  }
  return RETRY_DEFAULT_DETIK
}

function detailObjekBerkas(detail: unknown): { kode?: string; pesan?: string; request_id?: string } | null {
  if (detail && typeof detail === 'object' && !Array.isArray(detail) && 'kode' in detail) {
    return detail as { kode?: string; pesan?: string; request_id?: string }
  }
  return null
}

export function mapSignatureError(error: unknown): SignatureErrorInfo {
  const res = (error as HttpErrorLike | null)?.response
  if (!res) {
    return { kind: 'lainnya', message: getErrorMessage(error) }
  }
  const status = res.status
  const detail = res.data?.detail
  const teks = typeof detail === 'string' ? detail : ''

  if (status === 401) {
    return { kind: 'sesi_habis', message: 'Sesi Anda berakhir. Silakan login ulang.' }
  }

  if (status === 429) {
    const retryAfterSec = retryAfterTtd(error)
    return {
      kind: 'terlalu_banyak',
      message: teks || 'Terlalu banyak percobaan password yang salah. Coba lagi nanti.',
      retryAfterSec,
    }
  }

  if (status === 403) {
    if (teks === PESAN_PASSWORD_SALAH) {
      return { kind: 'password_salah', message: PESAN_PASSWORD_SALAH }
    }
    return { kind: 'tidak_berizin', message: teks || 'Anda tidak memiliki izin untuk aksi ini.' }
  }

  if (status === 404 && teks.startsWith('Ttd tidak ditemukan')) {
    return {
      kind: 'ttd_tidak_ditemukan',
      message: 'Tanda tangan yang dipilih tidak tersedia lagi. Pilih tanda tangan lain.',
    }
  }

  if (status === 409) {
    return {
      kind: 'slot_sudah_ditandatangani',
      message: teks || 'Bagian ini sudah ditandatangani. Muat ulang halaman.',
    }
  }

  if (status === 400) {
    if (teks.startsWith('Tanda tangan digital wajib')) {
      return { kind: 'ttd_wajib', message: 'Pilih tanda tangan dan masukkan password untuk melanjutkan.' }
    }
    if (/^Maksimal \d+ ttd aktif/i.test(teks)) {
      return { kind: 'batas_aset', message: teks }
    }
    if (/^Nama terang/i.test(teks)) {
      return { kind: 'nama_tidak_valid', message: teks }
    }
    if (/gambar ttd|kanvas ttd|dimensi gambar/i.test(teks)) {
      return { kind: 'gambar_tidak_valid', message: teks }
    }
    return { kind: 'lainnya', message: teks || getErrorMessage(error) }
  }

  if (status === 422) {
    return { kind: 'validasi', message: getErrorMessage(error) }
  }

  if (status === 500) {
    const objek = detailObjekBerkas(detail)
    if (objek) {
      return {
        kind: 'berkas_bermasalah',
        message: objek.pesan ?? 'Berkas tanda tangan digital bermasalah.',
        kode: objek.kode,
        requestId: objek.request_id,
      }
    }
    if (teks.startsWith('Berkas ttd tidak dapat dibaca')) {
      return { kind: 'berkas_bermasalah', message: 'Berkas tanda tangan digital tidak dapat dibaca. Hubungi administrator.' }
    }
  }

  return { kind: 'lainnya', message: teks || getErrorMessage(error) }
}

/**
 * Error dari request dengan responseType 'blob' membawa body error sebagai Blob
 * (lihat lib/blobError.ts). Fungsi ini mem-parse JSON-nya dan mengembalikan error
 * dengan response.data berupa objek biasa supaya bisa dipetakan mapSignatureError().
 * Error tanpa body Blob dikembalikan apa adanya.
 */
export async function normalisasiErrorBlob<E>(error: E): Promise<E> {
  const res = (error as { response?: { data?: unknown } } | null)?.response
  if (res && typeof Blob !== 'undefined' && res.data instanceof Blob) {
    try {
      res.data = JSON.parse(await res.data.text())
    } catch {
      res.data = {}
    }
  }
  return error
}
