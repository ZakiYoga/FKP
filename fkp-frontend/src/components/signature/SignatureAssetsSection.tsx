import { useState } from 'react'
import type { FormEvent } from 'react'
import { Ban, PenLine, Plus } from 'lucide-react'
import { Modal } from '@/components/ui/Modal'
import { useDeactivateSignatureAsset, useSignatureAssets } from '@/hooks/useSignatureAssets'
import { useSignatureSigner } from '@/hooks/useSignatureSigner'
import { mapSignatureError } from '@/lib/signatureError'
import { toast } from '@/lib/toast'
import { formatDate } from '@/lib/utils'
import { MAX_ASET_TTD_AKTIF, type SignatureAsset } from '@/types/signature'
import { NewSignatureForm } from './SignaturePicker'
import { SignatureThumb } from './SignatureThumb'

// ─── Dialog konfirmasi nonaktifkan ───────────────────────────────────────────

function DeactivateDialog({ asset, onClose }: { asset: SignatureAsset | null; onClose: () => void }) {
  const deactivate = useDeactivateSignatureAsset()
  const assetsQuery = useSignatureAssets({ enabled: false })

  const tutup = () => {
    if (deactivate.isPending) return
    onClose()
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!asset || deactivate.isPending) return
    try {
      await deactivate.mutateAsync(asset.id)
      toast.success('Tanda tangan dinonaktifkan.')
      onClose()
    } catch (err) {
      const info = mapSignatureError(err)
      if (info.kind === 'ttd_tidak_ditemukan') {
        void assetsQuery.refetch()
        toast.info('Tanda tangan ini sudah tidak aktif.')
        onClose()
      } else if (info.kind !== 'sesi_habis') {
        toast.error(info.message)
      }
    }
  }

  return (
    <Modal isOpen={asset !== null} onClose={tutup} title="Nonaktifkan tanda tangan" size="md">
      {asset && (
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <div className="flex items-center gap-3">
            <SignatureThumb id={asset.id} alt={`Tanda tangan ${asset.nama_terang}`} />
            <p className="text-sm font-medium text-gray-900 dark:text-gray-100">{asset.nama_terang}</p>
          </div>
          <p className="text-sm text-gray-600 dark:text-gray-300">
            Tanda tangan ini tidak bisa dipakai lagi untuk FKP baru. FKP yang sudah ditandatangani
            dengan tanda tangan ini tetap berlaku.
          </p>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-outline" onClick={tutup} disabled={deactivate.isPending}>
              Batal
            </button>
            <button type="submit" className="btn-danger" disabled={deactivate.isPending}>
              {deactivate.isPending ? 'Memproses…' : 'Nonaktifkan'}
            </button>
          </div>
        </form>
      )}
    </Modal>
  )
}

// ─── Tab Account Settings ────────────────────────────────────────────────────

/**
 * Isi tab "Tanda Tangan" di halaman Account Settings: lihat, tambah, nonaktifkan ttd
 * milik sendiri (maks 5 aktif).
 */
export function SignatureAssetsSection() {
  const assetsQuery = useSignatureAssets()
  const signer = useSignatureSigner(true)
  const [adding, setAdding] = useState(false)
  const [saving, setSaving] = useState(false)
  const [target, setTarget] = useState<SignatureAsset | null>(null)

  const assets = assetsQuery.data ?? []
  const penuh = assets.length >= MAX_ASET_TTD_AKTIF

  const bukaForm = () => {
    signer.reset()
    signer.setMode('baru')
    setAdding(true)
  }

  const tutupForm = () => {
    if (saving) return
    signer.reset()
    setAdding(false)
  }

  const handleAdd = async (e: FormEvent) => {
    e.preventDefault()
    if (saving) return
    setSaving(true)
    try {
      await signer.prepare() // mode 'baru': membuat aset (POST /signature-assets/)
      toast.success('Tanda tangan ditambahkan.')
      signer.reset()
      setAdding(false)
    } catch (err) {
      const hasil = signer.tanganiError(err)
      if (!hasil.handledInline) toast.error(hasil.info.message)
    } finally {
      setSaving(false)
    }
  }

  const errorList = assetsQuery.isError ? mapSignatureError(assetsQuery.error) : null

  return (
    <div className="space-y-5">
      <div>
        <h3 className="text-base font-semibold text-gray-900 dark:text-gray-100">Tanda Tangan Digital</h3>
        <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
          Tanda tangan dipakai saat Anda mengajukan atau menyetujui FKP. Setiap tanda tangan
          berpasangan dengan nama terang. Anda dapat menyimpan hingga {MAX_ASET_TTD_AKTIF} tanda
          tangan aktif (mis. bila satu akun dipakai beberapa karyawan).
        </p>
      </div>

      {assetsQuery.isLoading ? (
        <p className="text-sm text-gray-500 dark:text-gray-400">Memuat tanda tangan…</p>
      ) : errorList ? (
        <div className="text-sm text-red-600 dark:text-red-400" role="alert">
          {errorList.kind === 'tidak_berizin'
            ? 'Anda tidak memiliki izin mengelola tanda tangan.'
            : 'Gagal memuat tanda tangan.'}{' '}
          {errorList.kind !== 'tidak_berizin' && (
            <button type="button" className="underline" onClick={() => void assetsQuery.refetch()}>
              Coba lagi
            </button>
          )}
        </div>
      ) : (
        <>
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm text-gray-600 dark:text-gray-300">
              {assets.length}/{MAX_ASET_TTD_AKTIF} tanda tangan aktif
            </span>
            {!adding && (
              <button type="button" className="btn-primary btn-sm" onClick={bukaForm} disabled={penuh}>
                <Plus size={14} aria-hidden="true" /> Tambah tanda tangan
              </button>
            )}
          </div>
          {penuh && !adding && (
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Batas {MAX_ASET_TTD_AKTIF} tercapai. Nonaktifkan salah satu untuk menambah yang baru.
            </p>
          )}

          {assets.length === 0 && !adding ? (
            <div className="rounded-lg border border-dashed border-gray-300 p-6 text-center dark:border-gray-700">
              <PenLine className="mx-auto mb-2 text-gray-400" size={22} aria-hidden="true" />
              <p className="text-sm text-gray-600 dark:text-gray-300">Belum ada tanda tangan tersimpan.</p>
            </div>
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2">
              {assets.map((a) => (
                <li key={a.id} className="card flex items-center gap-3 p-3">
                  <SignatureThumb id={a.id} alt={`Tanda tangan ${a.nama_terang}`} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-gray-900 dark:text-gray-100">{a.nama_terang}</p>
                    <p className="text-xs text-gray-500 dark:text-gray-400">Dibuat {formatDate(a.created_at)}</p>
                  </div>
                  <button
                    type="button"
                    className="btn-ghost btn-sm"
                    aria-label={`Nonaktifkan tanda tangan ${a.nama_terang}`}
                    onClick={() => setTarget(a)}
                  >
                    <Ban size={14} aria-hidden="true" /> Nonaktifkan
                  </button>
                </li>
              ))}
            </ul>
          )}

          {adding && (
            <form onSubmit={handleAdd} noValidate className="card space-y-4 p-4">
              <p className="text-sm font-medium text-gray-900 dark:text-gray-100">Tanda tangan baru</p>
              <NewSignatureForm signer={signer} disabled={saving} />
              {signer.errorUmum && (
                <p className="text-sm text-red-600 dark:text-red-400" role="alert">
                  {signer.errorUmum}
                </p>
              )}
              <div className="flex justify-end gap-2">
                <button type="button" className="btn-outline" onClick={tutupForm} disabled={saving}>
                  Batal
                </button>
                <button type="submit" className="btn-primary" disabled={saving || !signer.siap}>
                  {saving ? 'Menyimpan…' : 'Simpan tanda tangan'}
                </button>
              </div>
            </form>
          )}
        </>
      )}

      <DeactivateDialog asset={target} onClose={() => setTarget(null)} />
    </div>
  )
}