import type { KpiUnit } from '@/types/dashboard'

// ── Zona waktu ──────────────────────────────────────────────────────────────
// Backend memakai hari kalender WIB (fkp_service.WIB). Semua pengelompokan
// hari/bulan di dashboard HARUS lewat helper ini, bukan toISOString().slice().
export const ZONES = [
  { key: 'WIB', tz: 'Asia/Jakarta' },
  { key: 'WITA', tz: 'Asia/Makassar' },
  { key: 'WIT', tz: 'Asia/Jayapura' },
] as const
export type ZoneKey = (typeof ZONES)[number]['key']
export const WIB_TZ = 'Asia/Jakarta'

export const MONTH_NAMES = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
]
export const MONTH_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
]
/** Senin lebih dulu, sesuai kebiasaan kalender Indonesia. */
export const DAY_SHORT = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min']

export interface TzParts {
  year: number
  month: number // 1-12
  day: number
  hour: number
  minute: number
  second: number
  /** 0 = Senin ... 6 = Minggu */
  weekday: number
}

const formatterCache = new Map<string, Intl.DateTimeFormat>()
function partsFormatter(tz: string) {
  let f = formatterCache.get(tz)
  if (!f) {
    f = new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
      hourCycle: 'h23',
      weekday: 'short',
    })
    formatterCache.set(tz, f)
  }
  return f
}

const WEEKDAY_INDEX: Record<string, number> = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 }

export function tzParts(input: Date | string | number, tz: string = WIB_TZ): TzParts {
  const d = input instanceof Date ? input : new Date(input)
  const out: Record<string, string> = {}
  for (const p of partsFormatter(tz).formatToParts(d)) out[p.type] = p.value
  return {
    year: Number(out.year),
    month: Number(out.month),
    day: Number(out.day),
    hour: Number(out.hour),
    minute: Number(out.minute),
    second: Number(out.second),
    weekday: WEEKDAY_INDEX[out.weekday] ?? 0,
  }
}

const pad = (n: number) => String(n).padStart(2, '0')

/** 'YYYY-MM-DD' pada zona tertentu (default WIB). */
export function dayKey(input: Date | string | number, tz: string = WIB_TZ): string {
  const p = tzParts(input, tz)
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`
}
/** 'YYYY-MM' pada zona tertentu (default WIB). */
export function monthKeyOf(input: Date | string | number, tz: string = WIB_TZ): string {
  const p = tzParts(input, tz)
  return `${p.year}-${pad(p.month)}`
}
export function parseMonthKey(key: string): { year: number; month: number } {
  const [y, m] = key.split('-').map(Number)
  return { year: y, month: m }
}
export function shiftMonth(key: string, delta: number): string {
  const { year, month } = parseMonthKey(key)
  const idx = year * 12 + (month - 1) + delta
  return `${Math.floor(idx / 12)}-${pad((idx % 12) + 1)}`
}
export function monthLabel(key: string): string {
  const { year, month } = parseMonthKey(key)
  return `${MONTH_NAMES[month - 1]} ${year}`
}

/** Jam:menit(:detik) pada zona tertentu. */
export function fmtClock(input: Date | string | number, tz: string = WIB_TZ, withSeconds = false) {
  const p = tzParts(input, tz)
  return withSeconds ? `${pad(p.hour)}:${pad(p.minute)}:${pad(p.second)}` : `${pad(p.hour)}:${pad(p.minute)}`
}

const longDate = new Map<string, Intl.DateTimeFormat>()
export function fmtDateLong(input: Date | string | number, tz: string = WIB_TZ): string {
  let f = longDate.get(tz)
  if (!f) {
    f = new Intl.DateTimeFormat('id-ID', {
      timeZone: tz,
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    })
    longDate.set(tz, f)
  }
  return f.format(input instanceof Date ? input : new Date(input))
}
/** 'YYYY-MM-DD' (kunci hari kalender) -> "Selasa, 27 Oktober 2026". */
export function fmtDayKeyLong(key: string): string {
  const [y, m, d] = key.split('-').map(Number)
  return fmtDateLong(new Date(Date.UTC(y, m - 1, d, 12)), 'UTC')
}

export interface MonthCell {
  key: string
  day: number
  inMonth: boolean
}
/** 42 sel (6 minggu), minggu dimulai Senin. */
export function buildMonthGrid(monthKey: string): MonthCell[] {
  const { year, month } = parseMonthKey(monthKey)
  const first = new Date(Date.UTC(year, month - 1, 1))
  const offset = (first.getUTCDay() + 6) % 7 // Senin = 0
  const cells: MonthCell[] = []
  for (let i = 0; i < 42; i++) {
    const d = new Date(Date.UTC(year, month - 1, 1 - offset + i))
    cells.push({
      key: `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`,
      day: d.getUTCDate(),
      inMonth: d.getUTCMonth() === month - 1,
    })
  }
  return cells
}

export function greeting(input: Date | string | number, tz: string = WIB_TZ): string {
  const h = tzParts(input, tz).hour
  if (h < 11) return 'Selamat pagi'
  if (h < 15) return 'Selamat siang'
  if (h < 18) return 'Selamat sore'
  return 'Selamat malam'
}

// ── Angka ───────────────────────────────────────────────────────────────────
const nf = new Intl.NumberFormat('id-ID')
const nf1 = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 })
const rp = new Intl.NumberFormat('id-ID', {
  style: 'currency',
  currency: 'IDR',
  maximumFractionDigits: 0,
})

export const fmtNumber = (n: number) => nf.format(n)
export const fmtRupiah = (n: number) => rp.format(n)
export function fmtRupiahCompact(n: number): string {
  const abs = Math.abs(n)
  if (abs >= 1_000_000_000) return `Rp ${nf1.format(n / 1_000_000_000)} M`
  if (abs >= 1_000_000) return `Rp ${nf1.format(n / 1_000_000)} jt`
  if (abs >= 1_000) return `Rp ${nf1.format(n / 1_000)} rb`
  return `Rp ${nf.format(n)}`
}

export function fmtKpi(value: number, unit: KpiUnit): string {
  switch (unit) {
    case 'rupiah':
      return fmtRupiahCompact(value)
    case 'hari':
      return `${nf1.format(value)} hari`
    case 'persen':
      return `${nf1.format(value)}%`
    case 'rating':
      return `${nf1.format(value)} / 5`
    default:
      return nf.format(value)
  }
}

// ── Umur & SLA ──────────────────────────────────────────────────────────────
export function ageHours(since: string, now: number): number {
  return Math.max(0, (now - new Date(since).getTime()) / 3_600_000)
}
export function fmtAge(hours: number): string {
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))} menit`
  if (hours < 24) return `${Math.floor(hours)} jam`
  const days = Math.floor(hours / 24)
  const rest = Math.floor(hours - days * 24)
  if (days >= 7 || rest === 0) return `${days} hari`
  return `${days} hari ${rest} jam`
}
export type SlaState = 'ok' | 'warn' | 'late' | 'none'
export function slaState(hours: number, slaJam?: number | null): SlaState {
  if (!slaJam) return 'none'
  if (hours > slaJam) return 'late'
  if (hours > slaJam * 0.75) return 'warn'
  return 'ok'
}
/** Format "baru saja / 5 menit lalu / 3 jam lalu / 2 hari lalu". */
export function fmtAgo(iso: string, now: number): string {
  const h = ageHours(iso, now)
  if (h < 1 / 12) return 'baru saja'
  return `${fmtAge(h)} lalu`
}

export const cn = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' ')
