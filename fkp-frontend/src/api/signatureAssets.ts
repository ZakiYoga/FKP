import api from '@/lib/axios'
import type { CreateSignatureAssetPayload, SignatureAsset } from '@/types/signature'

export const signatureAssetsApi = {
  // Aset aktif milik sendiri
  list: async (): Promise<SignatureAsset[]> => {
    const res = await api.get<SignatureAsset[]>('/signature-assets/me')
    return res.data
  },

  // Tambah ttd baru (wajib password_konfirmasi)
  create: async (payload: CreateSignatureAssetPayload): Promise<SignatureAsset> => {
    const res = await api.post<SignatureAsset>('/signature-assets/', payload)
    return res.data
  },

  // Nonaktifkan (file tidak dihapus; ttd lama di FKP tetap berlaku)
  deactivate: async (id: string, passwordKonfirmasi: string): Promise<SignatureAsset> => {
    const res = await api.post<SignatureAsset>(`/signature-assets/${id}/nonaktifkan`, {
      password_konfirmasi: passwordKonfirmasi,
    })
    return res.data
  },

  // Pratinjau PNG. Endpoint butuh header Authorization, jadi <img src> langsung tidak
  // bisa: ambil sebagai blob lewat instance axios (header + interceptor tetap berlaku).
  previewBlob: async (id: string): Promise<Blob> => {
    const res = await api.get<Blob>(`/signature-assets/${id}/preview`, { responseType: 'blob' })
    return res.data
  },
}
