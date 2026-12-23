// Format tanggal untuk halaman Lab QC (tanpa dependensi tambahan).

const WIB = 'Asia/Jakarta'
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/

function toDate(value: string): { dt: Date; timeZone: string } | null {
  // "YYYY-MM-DD" dibaca sebagai tanggal kalender (UTC) agar tidak bergeser sehari;
  // datetime ISO dikonversi ke WIB.
  const dateOnly = DATE_ONLY.test(value)
  const dt = new Date(dateOnly ? `${value}T00:00:00Z` : value)
  if (Number.isNaN(dt.getTime())) return null
  return { dt, timeZone: dateOnly ? 'UTC' : WIB }
}

/** "12 Mei 2026" */
export function formatTanggal(value?: string | null): string {
  if (!value) return '-'
  const r = toDate(value)
  if (!r) return '-'
  return new Intl.DateTimeFormat('id-ID', {
    day: 'numeric', month: 'long', year: 'numeric', timeZone: r.timeZone,
  }).format(r.dt)
}

/** "Selasa, 12 Mei 2026" */
export function formatHariTanggal(value?: string | null): string {
  if (!value) return '-'
  const r = toDate(value)
  if (!r) return '-'
  return new Intl.DateTimeFormat('id-ID', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: r.timeZone,
  }).format(r.dt)
}

/** 7 -> "7 hari"; kosong -> "-" */
export function formatUmur(hari?: number | null): string {
  return hari === null || hari === undefined ? '-' : `${hari} hari`
}

/**
 * Nilai untuk <input type="date"> ("YYYY-MM-DD"). Datetime ISO dikonversi ke tanggal kalender
 * WIB (jangan pakai toISOString: di WIB tanggal bisa mundur sehari). Kosong/tidak valid -> "".
 */
export function toDateInputWib(value?: string | null): string {
  if (!value) return ''
  if (DATE_ONLY.test(value)) return value
  const dt = new Date(value)
  if (Number.isNaN(dt.getTime())) return ''
  // Locale en-CA menghasilkan "YYYY-MM-DD".
  return new Intl.DateTimeFormat('en-CA', {
    year: 'numeric', month: '2-digit', day: '2-digit', timeZone: WIB,
  }).format(dt)
}