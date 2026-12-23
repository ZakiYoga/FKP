import { MONTH_SHORT, dayKey } from './format'

/** Rentang tanggal kalender WIB, inklusif, format 'YYYY-MM-DD'. */
export interface Periode {
  dari: string
  sampai: string
}

/** Batas panjang rentang. Dijaga di FE (UI) dan BE (422) agar agregasi tetap ringan. */
export const MAX_PERIOD_DAYS = 92

export type PresetKey = 'hari_ini' | '7_hari' | '30_hari' | '90_hari' | 'bulan_ini' | 'bulan_lalu'
export type PeriodChoice = PresetKey | 'kustom'

export const PRESETS: { key: PresetKey; label: string }[] = [
  { key: 'hari_ini', label: 'Hari ini' },
  { key: '7_hari', label: '7 hari terakhir' },
  { key: '30_hari', label: '30 hari terakhir' },
  { key: '90_hari', label: '90 hari terakhir' },
  { key: 'bulan_ini', label: 'Bulan ini' },
  { key: 'bulan_lalu', label: 'Bulan lalu' },
]
export const DEFAULT_PRESET: PresetKey = '30_hari'

const pad = (n: number) => String(n).padStart(2, '0')
const parse = (key: string): [number, number, number] => {
  const [y, m, d] = key.split('-').map(Number)
  return [y, m, d]
}
const utc = (key: string) => Date.UTC(...(([y, m, d]) => [y, m - 1, d] as [number, number, number])(parse(key)))

export function addDays(key: string, n: number): string {
  const [y, m, d] = parse(key)
  const t = new Date(Date.UTC(y, m - 1, d + n))
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`
}
export const daysInclusive = (dari: string, sampai: string) => Math.round((utc(sampai) - utc(dari)) / 86_400_000) + 1

export function listDays(dari: string, sampai: string): string[] {
  const n = daysInclusive(dari, sampai)
  return Array.from({ length: Math.max(0, n) }, (_, i) => addDays(dari, i))
}

export function resolvePreset(key: PresetKey, now: number = Date.now()): Periode {
  const today = dayKey(now)
  switch (key) {
    case 'hari_ini':
      return { dari: today, sampai: today }
    case '7_hari':
      return { dari: addDays(today, -6), sampai: today }
    case '90_hari':
      return { dari: addDays(today, -89), sampai: today }
    case 'bulan_ini':
      return { dari: `${today.slice(0, 8)}01`, sampai: today }
    case 'bulan_lalu': {
      const first = `${today.slice(0, 8)}01`
      const last = addDays(first, -1)
      return { dari: `${last.slice(0, 8)}01`, sampai: last }
    }
    default:
      return { dari: addDays(today, -29), sampai: today }
  }
}

/** Periode pembanding: panjang sama, berakhir sehari sebelum `dari`. */
export function previousPeriod(p: Periode): Periode {
  const n = daysInclusive(p.dari, p.sampai)
  return { dari: addDays(p.dari, -n), sampai: addDays(p.dari, -1) }
}

export const DAY_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/
export function validatePeriod(p: Periode): string | null {
  if (!DAY_RE.test(p.dari) || !DAY_RE.test(p.sampai)) return 'Format tanggal harus YYYY-MM-DD.'
  if (p.dari > p.sampai) return 'Tanggal awal tidak boleh setelah tanggal akhir.'
  if (daysInclusive(p.dari, p.sampai) > MAX_PERIOD_DAYS) return `Rentang maksimal ${MAX_PERIOD_DAYS} hari.`
  return null
}

export const inRange = (iso: string | null | undefined, p: Periode): boolean => {
  if (!iso) return false
  const k = dayKey(iso)
  return k >= p.dari && k <= p.sampai
}

export function fmtShort(key: string, withYear = false): string {
  const [y, m, d] = parse(key)
  return `${d} ${MONTH_SHORT[m - 1]}${withYear ? ` ${y}` : ''}`
}
export function periodLabel(p: Periode): string {
  if (p.dari === p.sampai) return fmtShort(p.dari, true)
  const sameYear = p.dari.slice(0, 4) === p.sampai.slice(0, 4)
  return `${fmtShort(p.dari, !sameYear)} sampai ${fmtShort(p.sampai, true)}`
}

// ── Penyimpanan pilihan (per perangkat) ─────────────────────────────────────
const STORE = 'fkp.dashboard.period.v1'
export interface PeriodState {
  choice: PeriodChoice
  periode: Periode
}
export function loadPeriod(now: number = Date.now()): PeriodState {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE) ?? 'null') as { choice?: string; periode?: Periode } | null
    if (raw?.choice === 'kustom' && raw.periode && !validatePeriod(raw.periode)) return { choice: 'kustom', periode: raw.periode }
    const preset = PRESETS.find((p) => p.key === raw?.choice)
    // preset dihitung ulang tiap hari agar "30 hari terakhir" selalu relatif ke hari ini
    if (preset) return { choice: preset.key, periode: resolvePreset(preset.key, now) }
  } catch {
    /* abaikan */
  }
  return { choice: DEFAULT_PRESET, periode: resolvePreset(DEFAULT_PRESET, now) }
}
export function savePeriod(s: PeriodState) {
  try {
    localStorage.setItem(STORE, JSON.stringify(s))
  } catch {
    /* abaikan */
  }
}
