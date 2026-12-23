import { ArrowLeft, PenLine, Plus } from 'lucide-react'
import { cn } from '@/lib/utils'
import { MAX_ASET_TTD_AKTIF, NAMA_TERANG_MAX } from '@/types/signature'
import type { SignatureSigner } from '@/hooks/useSignatureSigner'
import { LabeledInput } from './LabeledInput'
import { SignaturePad } from './SignaturePad'
import { SignatureThumb } from './SignatureThumb'

interface NewSignatureFormProps {
  signer: SignatureSigner
  disabled?: boolean
}

/** Nama terang + kanvas. Dipakai picker (di dialog aksi) dan tab Account Settings. */
export function NewSignatureForm({ signer, disabled }: NewSignatureFormProps) {
  const nonaktif = disabled || signer.isBusy
  return (
    <div className="space-y-3">
      <div>
        <LabeledInput
          label="Nama terang"
          required
          maxLength={NAMA_TERANG_MAX}
          autoComplete="off"
          placeholder="Nama yang tercetak di bawah tanda tangan"
          value={signer.nama}
          error={signer.errNama ?? undefined}
          disabled={nonaktif}
          onChange={(e) => signer.setNama(e.target.value)}
        />
        <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
          Nama terang terikat pada gambar tanda tangan ini. Pada akun bersama, isi dengan nama
          orang yang menandatangani.
        </p>
      </div>
      <div>
        <p className="label">Tanda tangan</p>
        <SignaturePad key={signer.padKey} disabled={nonaktif} onChange={signer.setPng} />
        {signer.errGambar && (
          <p className="mt-1.5 text-xs text-red-600 dark:text-red-400" role="alert">
            {signer.errGambar}
          </p>
        )}
      </div>
    </div>
  )
}

interface SignaturePickerProps {
  signer: SignatureSigner
  disabled?: boolean
  className?: string
}

/**
 * Pilih ttd tersimpan ATAU tambah ttd baru, lalu satu kolom password. Hanya tampilan:
 * seluruh logika ada di useSignatureSigner (prepare / tanganiError / reset).
 */
export function SignaturePicker({ signer, disabled, className }: SignaturePickerProps) {
  if (!signer.butuhTtd) {
    return (
      <div
        className={cn(
          'rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-800 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-200',
          className,
        )}
      >
        Anda mengajukan FKP ini sendiri. Tanda tangan Anda sebagai pengaju sudah berlaku, jadi
        tidak perlu menandatangani lagi.
      </div>
    )
  }

  const nonaktif = disabled || signer.isBusy

  return (
    <section className={cn('space-y-3', className)} aria-label="Tanda tangan digital">
      <div className="flex items-center justify-between gap-2">
        <p className="label !mb-0">Tanda tangan digital</p>
        {signer.assets.length > 0 && (
          <span className="text-xs text-gray-500 dark:text-gray-400">
            {signer.assets.length}/{MAX_ASET_TTD_AKTIF} tersimpan
          </span>
        )}
      </div>

      {signer.isLoading ? (
        <p className="text-sm text-gray-500 dark:text-gray-400">Memuat tanda tangan tersimpan…</p>
      ) : signer.isLoadError ? (
        <div className="text-sm text-red-600 dark:text-red-400" role="alert">
          Gagal memuat tanda tangan tersimpan.{' '}
          <button type="button" className="underline" onClick={() => void signer.refetch()}>
            Coba lagi
          </button>
        </div>
      ) : signer.mode === 'pilih' ? (
        <>
          <div role="radiogroup" aria-label="Pilih tanda tangan" className="grid gap-2 sm:grid-cols-2">
            {signer.assets.map((a) => {
              const dipilih = a.id === signer.selectedId
              return (
                <button
                  key={a.id}
                  type="button"
                  role="radio"
                  aria-checked={dipilih}
                  disabled={nonaktif}
                  onClick={() => signer.setSelectedId(a.id)}
                  className={cn(
                    'flex items-center gap-3 rounded-lg border p-2 text-left transition-colors',
                    'border-gray-200 hover:border-brand-400 dark:border-gray-700 dark:hover:border-brand-400',
                    dipilih && 'border-brand-500 bg-brand-50 ring-2 ring-brand-500/30 dark:bg-brand-900/20',
                    nonaktif && 'cursor-not-allowed opacity-60',
                  )}
                >
                  <SignatureThumb id={a.id} alt={`Tanda tangan ${a.nama_terang}`} />
                  <span className="min-w-0 text-sm font-medium text-gray-900 dark:text-gray-100">
                    <span className="block truncate">{a.nama_terang}</span>
                  </span>
                </button>
              )
            })}
          </div>
          <button
            type="button"
            className="btn-outline btn-sm"
            disabled={nonaktif || signer.penuh}
            onClick={() => signer.setMode('baru')}
          >
            <Plus size={14} aria-hidden="true" /> Tambah ttd baru
          </button>
          {signer.penuh && (
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Maksimal {MAX_ASET_TTD_AKTIF} tanda tangan aktif. Nonaktifkan salah satu di
              pengaturan akun untuk menambah yang baru.
            </p>
          )}
        </>
      ) : (
        <>
          <p className="flex items-center gap-1.5 text-sm text-gray-600 dark:text-gray-300">
            <PenLine size={14} aria-hidden="true" /> Tambah tanda tangan baru
          </p>
          <NewSignatureForm signer={signer} disabled={disabled} />
          {signer.assets.length > 0 && (
            <button
              type="button"
              className="btn-ghost btn-sm"
              disabled={nonaktif}
              onClick={() => signer.setMode('pilih')}
            >
              <ArrowLeft size={14} aria-hidden="true" /> Pilih ttd tersimpan
            </button>
          )}
        </>
      )}

      <div>
        <LabeledInput
          label="Password akun Anda"
          type="password"
          required
          autoComplete="current-password"
          value={signer.password}
          error={signer.errPassword ?? undefined}
          disabled={nonaktif || signer.cooldown.isCoolingDown}
          onChange={(e) => signer.setPassword(e.target.value)}
        />
        <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
          Untuk mengonfirmasi tanda tangan. Password tidak disimpan.
        </p>
      </div>

      {signer.cooldown.isCoolingDown && (
        <p className="text-sm text-amber-700 dark:text-amber-300" role="status">
          Terlalu banyak percobaan password yang salah. Coba lagi dalam {signer.cooldown.remaining}{' '}
          detik.
        </p>
      )}
      {signer.errorUmum && !signer.cooldown.isCoolingDown && (
        <p className="text-sm text-red-600 dark:text-red-400" role="alert">
          {signer.errorUmum}
        </p>
      )}
    </section>
  )
}
