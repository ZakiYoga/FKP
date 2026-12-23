// Urutan satu aksi FKP yang menandatangani: siapkan ttd (re-auth password) → panggil aksi →
// petakan error. Dipisah dari FkpDetailPage agar bisa dites tanpa merender halaman 2.300 baris.
import type { HasilTanganiError } from '@/hooks/useSignatureSigner'
import type { TtdPayload } from '@/types/signature'

/** Bagian useSignatureSigner yang dibutuhkan (memudahkan pengujian dengan objek tiruan). */
export interface SignerLike {
  prepare: () => Promise<TtdPayload | undefined>
  tanganiError: (e: unknown) => HasilTanganiError
}

export type HasilAksiBertandaTangan<T> =
  | { ok: true; hasil: T }
  | ({ ok: false } & HasilTanganiError)

/**
 * `fn` hanya dipanggil bila prepare() berhasil (ttd siap, atau undefined bila ttd opsional).
 * Tidak pernah melempar: kegagalan dikembalikan sebagai { ok:false, handledInline, info }.
 * Bila ttd gagal di server, backend atomik: status FKP tidak berubah.
 */
export async function jalankanAksiBertandaTangan<T>(
  signer: SignerLike,
  fn: (ttd: TtdPayload | undefined) => Promise<T>,
): Promise<HasilAksiBertandaTangan<T>> {
  try {
    const ttd = await signer.prepare()
    const hasil = await fn(ttd)
    return { ok: true, hasil }
  } catch (e) {
    return { ok: false, ...signer.tanganiError(e) }
  }
}
