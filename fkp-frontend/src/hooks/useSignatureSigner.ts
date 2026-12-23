import { useState } from 'react'
import { useCooldown } from '@/hooks/useCooldown'
import { useCreateSignatureAsset, useSignatureAssets } from '@/hooks/useSignatureAssets'
import {
  RETRY_DEFAULT_DETIK,
  mapSignatureError,
  type SignatureErrorInfo,
} from '@/lib/signatureError'
import { validasiNamaTerang } from '@/lib/signatureCanvas'
import { MAX_ASET_TTD_AKTIF, type TtdPayload } from '@/types/signature'

/** Hitungan gagal password dibagi satu bucket per user di server, jadi satu kunci cooldown di UI. */
export const TTD_COOLDOWN_KEY = 'ttd-konfirmasi-password'

export type SignerMode = 'pilih' | 'baru'

export interface SignerOptions {
  /** Prefill nama terang (hanya untuk role approver; kosongkan untuk akun bersama). */
  namaDefault?: string
  /**
   * true = coba lanjut TANPA ttd lebih dulu (APSM me-review FKP yang ia ajukan sendiri;
   * ttd pengajunya sudah berlaku). Bila server menjawab "wajib", picker ditampilkan.
   */
  opsional?: boolean
}

/** Dilempar prepare() untuk kegagalan validasi lokal; sudah ditampilkan inline di form. */
export class SignatureFlowError extends Error {
  readonly info: SignatureErrorInfo
  constructor(info: SignatureErrorInfo) {
    super(info.message)
    this.name = 'SignatureFlowError'
    this.info = info
  }
}

export interface HasilTanganiError {
  /** true = pesan sudah tampil di dalam picker (jangan tambah toast). */
  handledInline: boolean
  info: SignatureErrorInfo
}

/**
 * Satu state untuk alur "pilih ttd tersimpan ATAU tambah ttd baru" + password.
 *
 * Pakai: `const ttd = await signer.prepare()` sebelum memanggil aksi FKP, dan di catch
 * `signer.tanganiError(e)`. Password hanya hidup di state ini (tidak pernah disimpan
 * di store/storage) dan dikosongkan oleh reset() atau saat password salah.
 *
 * "Tambah ttd baru + aksi" memakai SATU password untuk dua panggilan beruntun:
 * (1) POST /signature-assets lalu (2) aksi dengan ttd_asset_id baru. Setelah aset dibuat,
 * ia otomatis menjadi pilihan, sehingga percobaan ulang bila aksi gagal TIDAK membuat aset kedua.
 */
export function useSignatureSigner(aktif: boolean, opsi: SignerOptions = {}) {
  const assetsQuery = useSignatureAssets({ enabled: aktif })
  const createMutation = useCreateSignatureAsset()
  const cooldown = useCooldown(TTD_COOLDOWN_KEY)

  const [mode, setModeState] = useState<SignerMode>('pilih')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [nama, setNamaState] = useState(opsi.namaDefault ?? '')
  const [png, setPngState] = useState<string | null>(null)
  const [password, setPasswordState] = useState('')
  const [wajibDipaksa, setWajibDipaksa] = useState(false)
  const [padKey, setPadKey] = useState(0)

  const [errorUmum, setErrorUmum] = useState<string | null>(null)
  const [errPassword, setErrPassword] = useState<string | null>(null)
  const [errNama, setErrNama] = useState<string | null>(null)
  const [errGambar, setErrGambar] = useState<string | null>(null)

  const assets = assetsQuery.data ?? []
  const penuh = assets.length >= MAX_ASET_TTD_AKTIF
  const belumAdaAset = !assetsQuery.isLoading && assets.length === 0
  const modeEfektif: SignerMode = belumAdaAset ? 'baru' : penuh ? 'pilih' : mode
  const selectedEfektif =
    selectedId && assets.some((a) => a.id === selectedId) ? selectedId : (assets[0]?.id ?? null)

  const butuhTtd = !(opsi.opsional && !wajibDipaksa)

  const bersihkanError = () => {
    setErrorUmum(null)
    setErrPassword(null)
    setErrNama(null)
    setErrGambar(null)
  }

  const siap =
    !butuhTtd ||
    (!assetsQuery.isLoading &&
      !cooldown.isCoolingDown &&
      password.length > 0 &&
      (modeEfektif === 'pilih'
        ? selectedEfektif !== null
        : validasiNamaTerang(nama) === null && png !== null))

  const fail = (info: SignatureErrorInfo): never => {
    throw new SignatureFlowError(info)
  }

  /** Mengembalikan payload ttd, atau undefined bila aksi boleh lanjut tanpa ttd (opsional). */
  const prepare = async (): Promise<TtdPayload | undefined> => {
    if (!butuhTtd) return undefined
    bersihkanError()

    if (cooldown.isCoolingDown) {
      setErrorUmum(`Terlalu banyak percobaan. Coba lagi dalam ${cooldown.remaining} detik.`)
      return fail({ kind: 'terlalu_banyak', message: 'Terlalu banyak percobaan password yang salah.' })
    }
    if (!password) {
      setErrPassword('Password wajib diisi.')
      return fail({ kind: 'validasi', message: 'Password wajib diisi.' })
    }

    if (modeEfektif === 'pilih') {
      if (!selectedEfektif) {
        setErrorUmum('Pilih tanda tangan terlebih dahulu.')
        return fail({ kind: 'validasi', message: 'Pilih tanda tangan terlebih dahulu.' })
      }
      return { ttd_asset_id: selectedEfektif, password_konfirmasi: password }
    }

    const errNamaLokal = validasiNamaTerang(nama)
    if (errNamaLokal) {
      setErrNama(errNamaLokal)
      return fail({ kind: 'nama_tidak_valid', message: errNamaLokal })
    }
    if (!png) {
      setErrGambar('Gambar tanda tangan terlebih dahulu.')
      return fail({ kind: 'gambar_tidak_valid', message: 'Gambar tanda tangan terlebih dahulu.' })
    }

    // Langkah 1: buat aset (password dipakai di sini). Error axios dilempar apa adanya
    // ke pemanggil → tanganiError().
    const aset = await createMutation.mutateAsync({
      nama_terang: nama,
      png_base64: png,
      password_konfirmasi: password,
    })
    // Aset baru jadi pilihan: percobaan ulang aksi tidak membuat aset kedua.
    setSelectedId(aset.id)
    setModeState('pilih')
    return { ttd_asset_id: aset.id, password_konfirmasi: password }
  }

  /** Tampilkan error di dalam picker bila bisa. Pemanggil menambah toast bila handledInline=false. */
  const tanganiError = (e: unknown): HasilTanganiError => {
    if (e instanceof SignatureFlowError) return { handledInline: true, info: e.info }

    const info = mapSignatureError(e)
    switch (info.kind) {
      case 'sesi_habis':
        return { handledInline: true, info } // interceptor mengarahkan ke /login
      case 'password_salah':
        setErrPassword(info.message)
        setPasswordState('')
        return { handledInline: true, info }
      case 'terlalu_banyak':
        cooldown.start(info.retryAfterSec ?? RETRY_DEFAULT_DETIK)
        setErrorUmum(info.message)
        setPasswordState('')
        return { handledInline: true, info }
      case 'ttd_tidak_ditemukan':
        setSelectedId(null)
        void assetsQuery.refetch()
        setErrorUmum(info.message)
        return { handledInline: true, info }
      case 'ttd_wajib':
        setWajibDipaksa(true)
        setErrorUmum(info.message)
        return { handledInline: true, info }
      case 'batas_aset':
        setModeState('pilih')
        setErrorUmum(info.message)
        return { handledInline: true, info }
      case 'nama_tidak_valid':
        setErrNama(info.message)
        return { handledInline: true, info }
      case 'gambar_tidak_valid':
        setErrGambar(info.message)
        return { handledInline: true, info }
      default:
        return { handledInline: false, info }
    }
  }

  const reset = () => {
    setModeState('pilih')
    setSelectedId(null)
    setNamaState(opsi.namaDefault ?? '')
    setPngState(null)
    setPasswordState('')
    setWajibDipaksa(false)
    setPadKey((k) => k + 1) // mengosongkan kanvas dengan me-remount SignaturePad
    bersihkanError()
  }

  return {
    // data
    assets,
    isLoading: assetsQuery.isLoading,
    isLoadError: assetsQuery.isError,
    refetch: assetsQuery.refetch,
    penuh,
    // status
    mode: modeEfektif,
    butuhTtd,
    siap,
    isBusy: createMutation.isPending,
    cooldown: { isCoolingDown: cooldown.isCoolingDown, remaining: cooldown.remaining },
    // nilai form
    selectedId: selectedEfektif,
    nama,
    password,
    padKey,
    // error inline
    errorUmum,
    errPassword,
    errNama,
    errGambar,
    // aksi
    setMode: (m: SignerMode) => {
      bersihkanError()
      setModeState(m)
    },
    setSelectedId: (id: string) => {
      setErrorUmum(null)
      setSelectedId(id)
    },
    setNama: (v: string) => {
      setErrNama(null)
      setNamaState(v)
    },
    setPng: (v: string | null) => {
      setErrGambar(null)
      setPngState(v)
    },
    setPassword: (v: string) => {
      setErrPassword(null)
      setPasswordState(v)
    },
    prepare,
    tanganiError,
    reset,
  }
}

export type SignatureSigner = ReturnType<typeof useSignatureSigner>
