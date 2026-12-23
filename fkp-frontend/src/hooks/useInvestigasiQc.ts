import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { notifications } from '@mantine/notifications'
import { investigasiQcApi } from '@/api/investigasiQc'
import { fkpKeys } from '@/hooks/useFkp'
import { sampleKeys } from '@/hooks/useSample'
import { sampleInboxKeys } from '@/hooks/useSampleInbox'
import { bapkpKeys } from '@/hooks/useBapkp'
import { getErrorMessage } from '@/lib/utils'
import { messageFromBlobError } from '@/lib/blobError'
import type { InvestigasiResponse, InvestigasiUpsertPayload } from '@/types/investigasiQc'

// ── Query Keys ───────────────────────────────────────────────────────────
export const investigasiKeys = {
  all: ['investigasi-qc'] as const,
  detail: (fkpId: string) => [...investigasiKeys.all, 'detail', fkpId] as const,
}

// ── Detail ───────────────────────────────────────────────────────────────
export function useInvestigasiQc(fkpId: string | undefined) {
  return useQuery({
    queryKey: investigasiKeys.detail(fkpId ?? ''),
    queryFn: () => investigasiQcApi.get(fkpId!),
    enabled: !!fkpId,
    retry: false, // 403/404 dari backend tidak perlu di-retry otomatis
    // Form lokal tidak boleh tertimpa refetch otomatis saat user kembali ke tab.
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })
}

// ── Simpan ───────────────────────────────────────────────────────────────
export function useSaveInvestigasiQc(fkpId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (data: InvestigasiUpsertPayload) => investigasiQcApi.save(fkpId, data),
    onSuccess: (resp: InvestigasiResponse) => {
      // Respons PATCH adalah InvestigasiResponse lengkap (termasuk umur hasil hitungan).
      queryClient.setQueryData(investigasiKeys.detail(fkpId), resp)
      // Menyimpan hasil uji menautkan sample milik item ke hasil uji, dan BAPKP membaca
      // umur dari data investigasi.
      queryClient.invalidateQueries({ queryKey: sampleKeys.list(fkpId) })
      queryClient.invalidateQueries({ queryKey: sampleInboxKeys.all })
      queryClient.invalidateQueries({ queryKey: fkpKeys.detail(fkpId) })
      queryClient.invalidateQueries({ queryKey: bapkpKeys.draft(fkpId) })
      queryClient.invalidateQueries({ queryKey: bapkpKeys.detail(fkpId) })
      notifications.show({ message: 'Data investigasi disimpan.', color: 'green' })
    },
    onError: (e) => {
      notifications.show({ message: getErrorMessage(e), color: 'red' })
    },
  })
}

// ── Unduh PDF ────────────────────────────────────────────────────────────
export function useDownloadInvestigasiPdf(fkpId: string, nomorFkp?: string) {
  return useMutation({
    mutationFn: () => investigasiQcApi.downloadPdf(fkpId),
    onSuccess: ({ blob }) => {
      const filename = nomorFkp
        ? `Data-Investigasi-${nomorFkp.replace(/\//g, '-')}.pdf`
        : `Data-Investigasi-${fkpId}.pdf`

      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = filename
      document.body.appendChild(a)
      a.click()
      a.remove()
      // Beri waktu browser memulai unduhan sebelum URL dilepas.
      setTimeout(() => URL.revokeObjectURL(url), 10000)
    },
    onError: async (e) => {
      notifications.show({ message: await messageFromBlobError(e), color: 'red' })
    },
  })
}
