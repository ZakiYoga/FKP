import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { bapkpApi } from '@/api/bapkp'
import type { BapkpCreatePayload, BapkpUpdatePayload } from '@/types/bapkp'
import { getErrorMessage } from '@/lib/utils'
import { messageFromBlobError } from '@/lib/blobError'
import { notifications } from '@mantine/notifications'
import { fkpKeys } from '@/hooks/useFkp'
import { dashboardKeys } from '@/hooks/useDashboard'

// ── Query Keys ───────────────────────────────────────────────────────────
export const bapkpKeys = {
    all: ['bapkp'] as const,
    draft: (fkpId: string) => [...bapkpKeys.all, 'draft', fkpId] as const,
    detail: (fkpId: string) => [...bapkpKeys.all, 'detail', fkpId] as const,
}

// Bersihkan karakter yang tidak aman untuk nama file (/ \ : * ? " < > | dan spasi).
const safeFilename = (s: string) => s.replace(/[\\/:*?"<>|\s]+/g, '-')

// ── Draft (auto-fill) ───────────────────────────────────────────────────
export function useBapkpDraft(fkpId: string | undefined, enabled = true) {
    return useQuery({
        queryKey: bapkpKeys.draft(fkpId ?? ''),
        queryFn: () => bapkpApi.getDraft(fkpId!),
        enabled: !!fkpId && enabled,
        retry: false, // 403/404 dari backend tidak perlu di-retry otomatis
    })
}

// ── Detail (BAPKP yang sudah ada) ───────────────────────────────────────
export function useBapkpDetail(fkpId: string | undefined, enabled: boolean) {
    return useQuery({
        queryKey: bapkpKeys.detail(fkpId ?? ''),
        queryFn: () => bapkpApi.getDetail(fkpId!),
        enabled: !!fkpId && enabled,
        retry: false,
    })
}

// ── Create ───────────────────────────────────────────────────────────────
export function useCreateBapkp(fkpId: string | undefined) {
    const queryClient = useQueryClient()
    return useMutation({
        mutationFn: (data: BapkpCreatePayload) => bapkpApi.create(fkpId!, data),
        onSuccess: async () => {
            if (!fkpId) return

            // Di-await agar isPending bertahan sampai refetch selesai.
            await Promise.all([
                queryClient.invalidateQueries({ queryKey: bapkpKeys.detail(fkpId) }),
                queryClient.invalidateQueries({ queryKey: fkpKeys.detail(fkpId) }), // dokumen BA baru
                queryClient.invalidateQueries({ queryKey: dashboardKeys.all }),     // KPI bapkp_belum
            ])
            // BA sudah ada, draft tidak dipakai lagi (query-nya sudah nonaktif): buang dari cache.
            queryClient.removeQueries({ queryKey: bapkpKeys.draft(fkpId) })
        },
        onError: (e) => {
            notifications.show({ message: getErrorMessage(e), color: 'red' })
        },
    })
}

// ── Update ───────────────────────────────────────────────────────────────
export function useUpdateBapkp(fkpId: string | undefined) {
    const queryClient = useQueryClient()
    return useMutation({
        mutationFn: (data: BapkpUpdatePayload) => bapkpApi.update(fkpId!, data),
        onSuccess: () => {
            if (!fkpId) return
            return Promise.all([
                queryClient.invalidateQueries({ queryKey: bapkpKeys.detail(fkpId) }),
                queryClient.invalidateQueries({ queryKey: fkpKeys.detail(fkpId) }),
            ])
        },
        onError: (e) => {
            notifications.show({ message: getErrorMessage(e), color: 'red' })
        },
    })
}

// ── Unduh PDF ────────────────────────────────────────────────────────────
// Dipanggil dengan nomor BA (untuk nama file). Blob tidak di-cache: PDF dibuat ulang
// backend setiap kali diunduh.
export function useDownloadBapkpPdf(fkpId: string | undefined) {
    return useMutation({
        mutationFn: async (nomorBa: string) => ({
            blob: await bapkpApi.downloadPdf(fkpId!),
            filename: `BAPKP-${safeFilename(nomorBa)}.pdf`,
        }),
        onSuccess: ({ blob, filename }) => {
            const url = URL.createObjectURL(blob)
            const a = document.createElement('a')
            a.href = url
            a.download = filename
            document.body.appendChild(a)
            a.click()
            a.remove()
            setTimeout(() => URL.revokeObjectURL(url), 10000)
        },
        onError: async (e) => {
            notifications.show({ message: await messageFromBlobError(e), color: 'red' })
        },
    })
}