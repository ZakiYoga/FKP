// src/api/investigasiQc.ts
//
// API client "Data Investigasi Komplain" (lampiran BAPKP). Pola sama dengan src/api/bapkp.ts.

import api from '@/lib/axios'
import type { InvestigasiResponse, InvestigasiUpsertPayload } from '@/types/investigasiQc'

export interface InvestigasiPdfResult {
  blob: Blob
  filename: string
}

function filenameFromDisposition(header: unknown, fallback: string): string {
  if (typeof header !== 'string') return fallback
  const match = header.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i)
  return match?.[1] ? decodeURIComponent(match[1]) : fallback
}

export const investigasiQcApi = {
  /**
   * Data investigasi + data FKP + umur produk hasil hitungan backend.
   * FKP yang belum pernah diisi tetap 200 dengan bagian tersimpan kosong (fkp.sudah_ada = false).
   * Role: qc, admin_ho, rsm, direktur, superadmin.
   */
  get: async (fkpId: string): Promise<InvestigasiResponse> => {
    const res = await api.get<InvestigasiResponse>(`/fkp/${fkpId}/investigasi-qc`)
    return res.data
  },

  /**
   * Simpan parsial. Field/bagian yang tidak dikirim tidak diubah; null mengosongkan;
   * kiriman.baris yang dikirim mengganti seluruh baris. Panggilan pertama membuat header.
   * Role: qc, superadmin (status FKP harus salah satu LAB_QC_STATUSES).
   */
  save: async (fkpId: string, data: InvestigasiUpsertPayload): Promise<InvestigasiResponse> => {
    const res = await api.patch<InvestigasiResponse>(`/fkp/${fkpId}/investigasi-qc`, data)
    return res.data
  },

  /**
   * PDF dibuat ulang backend setiap kali diunduh (tidak disimpan), jadi SELALU ambil lewat
   * axios blob seperti ini. JANGAN pakai openAuthenticatedFile/downloadAuthenticatedFile:
   * keduanya menyimpan blob di cache per URL sehingga PDF yang sudah berubah tampil basi.
   */
  downloadPdf: async (fkpId: string): Promise<InvestigasiPdfResult> => {
    const res = await api.get<Blob>(`/fkp/${fkpId}/investigasi-qc/pdf`, {
      responseType: 'blob',
      timeout: 120000,
    })
    return {
      blob: res.data,
      filename: filenameFromDisposition(
        res.headers['content-disposition'],
        `Data-Investigasi-${fkpId}.pdf`,
      ),
    }
  },
}
