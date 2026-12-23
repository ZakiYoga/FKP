// Unduh/buka PDF formulir FKP dengan penanganan error yang benar.
//
// Endpoint /fkp/{id}/formulir-pdf dan /fkp/{id}/pdf butuh header Authorization, jadi harus
// diambil sebagai blob lewat instance axios (BUKAN <a href> / window.open ke URL langsung).
// PDF dirender ulang di server pada setiap permintaan (ttd, QR, dan kolom bisa berubah
// setelah aksi), jadi hasilnya JANGAN di-cache. Jangan memakai openAuthenticatedFile() untuk
// PDF ini: fungsi itu menyimpan blob per URL sampai logout sehingga PDF lama bisa tampil terus.
import api from '@/lib/axios'
import { mapSignatureError, normalisasiErrorBlob } from '@/lib/signatureError'

export type JenisPdfFkp = 'formulir-pdf' | 'pdf'

/** Error unduh PDF yang sudah dipetakan; aman ditampilkan (tanpa path/hash). */
export class PdfFormulirError extends Error {
  readonly kode?: string
  readonly requestId?: string
  constructor(message: string, kode?: string, requestId?: string) {
    super(message)
    this.name = 'PdfFormulirError'
    this.kode = kode
    this.requestId = requestId
  }
  /** Teks untuk toast, termasuk request ID agar bisa dilaporkan ke administrator. */
  get pesanLengkap(): string {
    return this.requestId ? `${this.message} (ID: ${this.requestId})` : this.message
  }
}

/** Ambil PDF sebagai Blob. Melempar PdfFormulirError (body error blob sudah di-parse). */
export async function ambilPdfFkp(fkpId: string, jenis: JenisPdfFkp = 'formulir-pdf'): Promise<Blob> {
  try {
    const res = await api.get<Blob>(`/fkp/${fkpId}/${jenis}`, { responseType: 'blob' })
    return res.data
  } catch (e) {
    const error = await normalisasiErrorBlob(e)
    const info = mapSignatureError(error)
    throw new PdfFormulirError(info.message, info.kode, info.requestId)
  }
}

/** Buka PDF di tab baru. Object URL dilepas setelah jeda agar tab sempat memuatnya. */
export async function bukaPdfFkp(fkpId: string, jenis: JenisPdfFkp = 'formulir-pdf'): Promise<void> {
  const blob = await ambilPdfFkp(fkpId, jenis)
  const url = URL.createObjectURL(blob)
  window.open(url, '_blank', 'noopener')
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
