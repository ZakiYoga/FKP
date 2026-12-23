// src/pages/lab-qc/bapkpForm.ts
//
// Pemetaan respons BAPKP <-> state form <-> payload. Murni (tanpa React) supaya mudah diuji.
//
// Aturan backend yang memengaruhi form:
//  - create: nomor BA dibuat otomatis bila tidak dikirim; field lain opsional di backend, tetapi
//    tanggal pemeriksaan dan tanggal diterima QC diwajibkan di form ini (tenggat dihitung dari
//    tanggal diterima QC, dan keduanya tercetak di dokumen).
//  - update (PATCH): backend MENGABAIKAN nilai null, jadi field yang sudah terisi tidak dapat
//    dikosongkan. Form menolak pengosongan dengan pesan yang jelas, bukan mengirim sesuatu yang
//    akan diabaikan diam-diam.

import type {
  BapkpCreatePayload,
  BapkpResponse,
  BapkpUpdatePayload,
  SumberKetidaksesuaian,
} from '@/types/bapkp'

export interface BapkpFormState {
  tanggal_pemeriksaan: string
  tanggal_diterima_qc: string
  /** '' | 'internal' | 'pelanggan' */
  sumber_ketidaksesuaian: string
  catatan_pemeriksaan: string
}

const LABEL: Record<keyof BapkpFormState, string> = {
  tanggal_pemeriksaan: 'Tanggal pemeriksaan',
  tanggal_diterima_qc: 'Tanggal diterima QC',
  sumber_ketidaksesuaian: 'Sumber ketidaksesuaian',
  catatan_pemeriksaan: 'Catatan pemeriksaan',
}

const FIELDS = Object.keys(LABEL) as Array<keyof BapkpFormState>

const tgl = (v?: string | null): string => (v ? v.slice(0, 10) : '')
const trim = (v: string): string => v.trim()

/** Form dari BAPKP yang sudah ada. */
export function fromBapkp(r: BapkpResponse): BapkpFormState {
  return {
    tanggal_pemeriksaan: tgl(r.tanggal_pemeriksaan),
    tanggal_diterima_qc: tgl(r.tanggal_diterima_qc),
    sumber_ketidaksesuaian: r.sumber_ketidaksesuaian ?? '',
    catatan_pemeriksaan: r.catatan_pemeriksaan ?? '',
  }
}

/** Form awal untuk BAPKP baru; tanggal diisi dari saran (data investigasi) bila ada. */
export function formAwal(saran: {
  tanggal_pemeriksaan?: string
  tanggal_diterima_qc?: string
}): BapkpFormState {
  return {
    tanggal_pemeriksaan: saran.tanggal_pemeriksaan ?? '',
    tanggal_diterima_qc: saran.tanggal_diterima_qc ?? '',
    sumber_ketidaksesuaian: '',
    catatan_pemeriksaan: '',
  }
}

export function isBapkpDirty(cur: BapkpFormState, base: BapkpFormState): boolean {
  return FIELDS.some((k) => trim(cur[k]) !== trim(base[k]))
}

export interface BapkpBuildResult<P> {
  payload: P
  errors: string[]
}

export function buildCreatePayload(f: BapkpFormState): BapkpBuildResult<BapkpCreatePayload> {
  const errors: string[] = []
  if (!trim(f.tanggal_pemeriksaan)) errors.push('Tanggal pemeriksaan wajib diisi.')
  if (!trim(f.tanggal_diterima_qc)) errors.push('Tanggal diterima QC wajib diisi.')

  const payload: BapkpCreatePayload = {}
  if (trim(f.tanggal_pemeriksaan)) payload.tanggal_pemeriksaan = trim(f.tanggal_pemeriksaan)
  if (trim(f.tanggal_diterima_qc)) payload.tanggal_diterima_qc = trim(f.tanggal_diterima_qc)
  if (trim(f.catatan_pemeriksaan)) payload.catatan_pemeriksaan = trim(f.catatan_pemeriksaan)
  if (f.sumber_ketidaksesuaian) {
    payload.sumber_ketidaksesuaian = f.sumber_ketidaksesuaian as SumberKetidaksesuaian
  }
  return { payload, errors }
}

export function buildUpdatePayload(
  cur: BapkpFormState,
  base: BapkpFormState,
): BapkpBuildResult<BapkpUpdatePayload> & { hasChanges: boolean } {
  const errors: string[] = []
  const payload: BapkpUpdatePayload = {}

  for (const k of FIELDS) {
    const now = trim(cur[k])
    if (now === trim(base[k])) continue
    if (now === '') {
      errors.push(
        k === 'catatan_pemeriksaan'
          ? `${LABEL[k]} tidak dapat dikosongkan setelah BAPKP dibuat. Isi dengan catatan baru, atau tulis "-".`
          : `${LABEL[k]} tidak dapat dikosongkan setelah BAPKP dibuat.`,
      )
      continue
    }
    if (k === 'sumber_ketidaksesuaian') payload[k] = now as SumberKetidaksesuaian
    else payload[k] = now
  }
  return { payload, errors, hasChanges: Object.keys(payload).length > 0 || errors.length > 0 }
}
