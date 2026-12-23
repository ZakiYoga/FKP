import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { signatureAssetsApi } from '@/api/signatureAssets'
import type { CreateSignatureAssetPayload } from '@/types/signature'

export const signatureKeys = {
  all: ['signature-assets'] as const,
  list: () => [...signatureKeys.all, 'list'] as const,
  preview: (id: string) => [...signatureKeys.all, 'preview', id] as const,
}

// Daftar ttd aktif milik sendiri. `enabled` mencegah fetch saat dialog belum dibuka.
export function useSignatureAssets(options?: { enabled?: boolean }) {
  return useQuery({
    queryKey: signatureKeys.list(),
    queryFn: signatureAssetsApi.list,
    enabled: options?.enabled ?? true,
    staleTime: 30 * 1000,
  })
}

// Tanpa toast di sini: pemanggil memetakan error lewat mapSignatureError() karena
// 403 (password salah) / 429 harus tampil di dalam form, bukan toast generik.
export function useCreateSignatureAsset() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (payload: CreateSignatureAssetPayload) => signatureAssetsApi.create(payload),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: signatureKeys.list() }),
  })
}

export function useDeactivateSignatureAsset() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, password }: { id: string; password: string }) =>
      signatureAssetsApi.deactivate(id, password),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: signatureKeys.list() }),
  })
}

/**
 * Pratinjau PNG ttd sebagai object URL. Gambar diambil lewat axios (header Authorization),
 * di-cache react-query per id, dan object URL di-revoke saat komponen dilepas / blob berganti.
 * Cache react-query ikut dibersihkan saat logout (interceptor memanggil queryClient.clear()).
 */
export function useSignaturePreviewUrl(id: string | null | undefined) {
  const query = useQuery({
    queryKey: signatureKeys.preview(id ?? ''),
    queryFn: () => signatureAssetsApi.previewBlob(id as string),
    enabled: Boolean(id),
    staleTime: Infinity,
    gcTime: 5 * 60 * 1000,
    retry: 0,
  })

  const [url, setUrl] = useState<string | null>(null)
  const blob = query.data
  useEffect(() => {
    if (!blob) {
      setUrl(null)
      return
    }
    const objectUrl = URL.createObjectURL(blob)
    setUrl(objectUrl)
    return () => URL.revokeObjectURL(objectUrl)
  }, [blob])

  return { url, isLoading: query.isLoading, isError: query.isError }
}
