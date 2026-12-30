import { type ClassValue, clsx } from 'clsx'
import { twMerge } from 'tailwind-merge'
import {
  addDays, addMonths, differenceInCalendarDays, differenceInMonths,
  format, formatDistanceToNow, formatDuration, parseISO,
} from 'date-fns'
import { id } from 'date-fns/locale'
import type { ApiError, FkpStatusKey, FkpPrioritas } from '@/types'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export const cx = cn

export const focusRing = [
  'outline outline-offset-2 outline-0 focus-visible:outline-2',
  'outline-blue-500',
]

export function formatDate(dateStr: string | null | undefined): string {
  if (!dateStr) return '-'
  return format(new Date(dateStr), 'dd MMM yyyy', { locale: id })
}

export function formatDateTime(dateStr: string | null | undefined): string {
  if (!dateStr) return '-'
  return format(new Date(dateStr), 'dd MMM yyyy, HH:mm', { locale: id })
}

export function formatRelative(dateStr: string | null | undefined): string {
  if (!dateStr) return '-'
  return formatDistanceToNow(new Date(dateStr), { addSuffix: true, locale: id })
}

export function formatUmur(totalHari?: number | null, tanggalProduksi?: string | null): string {
  if (totalHari === null || totalHari === undefined) return '-'
  if (totalHari <= 7 || !tanggalProduksi) return `${totalHari} hari`

  let durasi: { months?: number; weeks?: number; days: number }

  if (totalHari > 30) {
    const mulai = parseISO(tanggalProduksi)
    const akhir = addDays(mulai, totalHari)
    const months = differenceInMonths(akhir, mulai)
    durasi = { months, days: differenceInCalendarDays(akhir, addMonths(mulai, months)) }
  } else {
    durasi = { weeks: Math.floor(totalHari / 7), days: totalHari % 7 }
  }

  return `${formatDuration(durasi, { locale: id })} (${totalHari} hari)`
}

export function getErrorMessage(error: unknown): string {
  if (error && typeof error === 'object' && 'response' in error) {
    const axiosError = error as { response?: { data?: ApiError } }
    const detail = axiosError.response?.data?.detail
    if (typeof detail === 'string') return detail
    if (Array.isArray(detail)) return detail.map((d) => d.msg).join(', ')
  }
  if (error instanceof Error) return error.message
  return 'Terjadi kesalahan. Silakan coba lagi.'
}

export type FieldErrors = Record<string, string>

// Kata kunci pesan 409/400 → nama field di form. Sesuaikan dengan pesan backend-mu.
const FIELD_KEYWORDS: [RegExp, string][] = [
  [/email/i, 'email'],
  [/no\.?\s?hp|telepon|whatsapp|phone/i, 'no_hp'],
]

/** Kembalikan {field: pesan} kalau error dari server milik field tertentu, selain itu null. */
export function getFieldErrors(error: unknown): FieldErrors | null {
  if (!error || typeof error !== 'object' || !('response' in error)) return null
  const res = (error as { response?: { status?: number; data?: { detail?: unknown } } }).response
  const status = res?.status
  const detail = res?.data?.detail

  // FastAPI 422: detail = [{ loc: ['body', 'email'], msg: '...' }]
  if (status === 422 && Array.isArray(detail)) {
    const out: FieldErrors = {}
    for (const d of detail as { loc?: unknown[]; msg?: string }[]) {
      const field = d.loc?.[d.loc.length - 1]
      if (typeof field === 'string' && d.msg && !out[field]) out[field] = d.msg
    }
    return Object.keys(out).length ? out : null
  }

  // 409/400 dengan detail string, mis. "Email sudah terdaftar"
  if ((status === 409 || status === 400) && typeof detail === 'string') {
    for (const [re, field] of FIELD_KEYWORDS) {
      if (re.test(detail)) return { [field]: detail }
    }
  }

  return null
}

// Status color sesuai FkpStatus BE baru
export function getStatusColor(status: FkpStatusKey): string {
  const map: Record<FkpStatusKey, string> = {
    draft: 'bg-gray-100 text-gray-600',
    submitted: 'bg-blue-100 text-blue-700',
    apsm_reviewed: 'bg-violet-100 text-violet-700',
    rsm_approval_investigasi: 'bg-amber-100 text-amber-700',
    rsm_approval_final: 'bg-indigo-100 text-indigo-700',
    in_investigation: 'bg-orange-100 text-orange-700',
    pcs_ditangani_apsm: 'bg-lime-100 text-lime-700',
    investigated: 'bg-cyan-100 text-cyan-700',
    rsm_approval_resolusi: 'bg-purple-100 text-purple-700',
    direktur_approval: 'bg-fuchsia-100 text-fuchsia-700',
    accepted: 'bg-emerald-100 text-emerald-700',
    in_process: 'bg-teal-100 text-teal-700',
    need_revision: 'bg-red-100 text-red-700',
    rejected: 'bg-red-200 text-red-800',
    closed: 'bg-slate-100 text-slate-600',
  }
  return map[status] ?? 'bg-gray-100 text-gray-600'
}

export function getPrioritasColor(prioritas: FkpPrioritas): string {
  const map: Record<FkpPrioritas, string> = {
    top_urgent: 'bg-red-100 text-red-700 border border-red-200',
    urgent: 'bg-orange-100 text-orange-700 border border-orange-200',
    reguler: 'bg-green-100 text-green-700 border border-green-200',
    low: 'bg-blue-100 text-blue-700 border border-blue-200',
  }
  return map[prioritas] ?? 'bg-gray-100 text-gray-600'
}

export function formatFileSize(bytes: number | null): string {
  if (!bytes) return '-'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function formatRupiah(amount: number | null | undefined): string {
  if (amount == null) return '-'
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
  }).format(amount)
}

export function getChangedFields<T extends object>(
  original: T,
  current: Partial<Record<keyof T, unknown>>,
  digitsOnly: (keyof T)[] = [],
): Partial<T> {
  const out: Record<string, unknown> = {}
  for (const key of Object.keys(current) as (keyof T)[]) {
    let a = (original as Record<string, unknown>)[key as string] ?? null
    let b = current[key] ?? null

    if (typeof b === 'string') {
      b = b.trim() === '' ? null : b.trim()
    }
    if (digitsOnly.includes(key)) {
      if (typeof a === 'string') a = a.replace(/\D/g, '') || null
      if (typeof b === 'string') b = b.replace(/\D/g, '') || null
    }
    if (a !== b) out[key as string] = b
  }
  return out as Partial<T>
}

/** Tampilan NPWP: 15 digit → XX.XXX.XXX.X-XXX.XXX; selain itu digit apa adanya. */
export function formatNpwp(v: string | null | undefined): string {
  if (!v) return '-'
  const d = v.replace(/\D/g, '')
  if (d.length !== 15) return d
  return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}.${d.slice(8, 9)}-${d.slice(9, 12)}.${d.slice(12)}`
}