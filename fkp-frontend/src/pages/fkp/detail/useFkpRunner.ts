/* eslint-disable @typescript-eslint/no-explicit-any */
import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { fkpKeys } from '@/hooks/useFkp'
import { toast } from '@/lib/toast'
import { jalankanAksiBertandaTangan } from '@/lib/signedAction'
import type { useSignatureSigner } from '@/hooks/useSignatureSigner'
import type { TtdPayload } from '@/types/signature'

type Signer = ReturnType<typeof useSignatureSigner>

/**
 * Eksekusi aksi FKP + invalidasi query + toast. Dipakai tiap dialog/kartu sendiri.
 * - `onClose`: dipanggil setelah aksi sukses (menutup dialog). Opsional untuk aksi tanpa dialog.
 * - `signer`: wajib bila memakai `runSigned`.
 */
export function useFkpRunner({
  id, onClose, signer,
}: { id: string; onClose?: () => void; signer?: Signer }) {
  const qc = useQueryClient()
  const [isConfirming, setIsConfirming] = useState(false)

  const refresh = () => {
    qc.invalidateQueries({ queryKey: fkpKeys.detail(id) })
    qc.invalidateQueries({ queryKey: fkpKeys.all })
  }
  const selesai = () => {
    signer?.reset()
    onClose?.()
  }

  const runAction = async (
    fn: () => Promise<unknown>,
    pesanSukses = 'Aksi berhasil.',
  ) => {
    setIsConfirming(true)
    try {
      await fn()
      refresh()
      selesai()
      toast.success(pesanSukses)
    } catch (e: any) {
      const d = e?.response?.data?.detail
      toast.error(typeof d === 'string' ? d : 'Terjadi kesalahan.')
    } finally {
      setIsConfirming(false)
    }
  }

  // Seperti runAction, tetapi menyiapkan ttd lebih dulu (re-auth password) dan menampilkan
  // error password/rate limit DI DALAM dialog, bukan toast generik. Bila ttd gagal, status
  // FKP tidak berubah (backend atomik) dan dialog tetap terbuka.
  const runSigned = async <T,>(
    fn: (ttd: TtdPayload | undefined) => Promise<T>,
    pesanSukses: string | ((hasil: T) => string) = 'Aksi berhasil.',
  ) => {
    if (!signer) throw new Error('useFkpRunner: runSigned membutuhkan signer')
    setIsConfirming(true)
    try {
      const r = await jalankanAksiBertandaTangan(signer, fn)
      if (r.ok) {
        refresh()
        selesai()
        toast.success(typeof pesanSukses === 'function' ? pesanSukses(r.hasil) : pesanSukses)
        return
      }
      if (r.info.kind === 'slot_sudah_ditandatangani') {
        refresh()
        selesai()
      }
      if (!r.handledInline) {
        toast.error(r.info.requestId ? `${r.info.message} (ID: ${r.info.requestId})` : r.info.message)
      }
    } finally {
      setIsConfirming(false)
    }
  }

  return { isConfirming, runAction, runSigned }
}