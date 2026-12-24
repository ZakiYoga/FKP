import { useEffect, useState } from 'react'
import { Clock3, Watch } from 'lucide-react'
import { TONE_HEX } from '../constants'
import { ZONES, fmtClock, fmtDateLong, tzParts, type ZoneKey } from '../lib/format'
import { WidgetShell } from './shared'

const STORE = 'fkp.dashboard.clock.v1'
type Variant = 'digital' | 'analog'

function load(): { zone: ZoneKey; variant: Variant } {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE) ?? '{}')
    return {
      zone: ZONES.some((z) => z.key === raw.zone) ? raw.zone : 'WIB',
      variant: raw.variant === 'analog' ? 'analog' : 'digital',
    }
  } catch {
    return { zone: 'WIB', variant: 'digital' }
  }
}

/** Jam dan tanggal ala widget desktop. Klik label zona untuk ganti WIB/WITA/WIT. */
export function ClockCard() {
  const [{ zone, variant }, setPref] = useState(load)
  const [now, setNow] = useState(() => new Date())
  const tz = ZONES.find((z) => z.key === zone)!.tz

  useEffect(() => {
    const tick = () => setNow(new Date())
    const id = setInterval(tick, 1000)
    return () => clearInterval(id)
  }, [])
  useEffect(() => {
    try {
      localStorage.setItem(STORE, JSON.stringify({ zone, variant }))
    } catch {
      /* storage penuh / diblokir: abaikan */
    }
  }, [zone, variant])

  const nextZone = () => setPref((p) => ({ ...p, zone: ZONES[(ZONES.findIndex((z) => z.key === p.zone) + 1) % ZONES.length].key }))
  const toggleVariant = () => setPref((p) => ({ ...p, variant: p.variant === 'digital' ? 'analog' : 'digital' }))

  return (
    <WidgetShell
      className="justify-center"
      bodyClassName="flex items-center"
    >
      <div className="flex w-full items-center py-1 gap-4 relative">
        <div className="absolute top-0 right-0">
          <button
            type="button"
            onClick={toggleVariant}
            aria-label={variant === 'digital' ? 'Tampilkan jam analog' : 'Tampilkan jam digital'}
            className="rounded-md p-1.5 text-muted hover:bg-subtle hover:text-content focus-visible:outline-2 focus-visible:outline-teal-400"
          >
            {variant === 'digital' ? <Watch className="h-4 w-4" aria-hidden /> : <Clock3 className="h-4 w-4" aria-hidden />}
          </button>
        </div> 
        {variant === 'analog' && <AnalogFace now={now} tz={tz} />}
        <div className="min-w-0">
          <p className="flex items-baseline gap-1.5 tabular-nums text-content" aria-label={`Pukul ${fmtClock(now, tz)} ${zone}`}>
            <span className="text-4xl font-semibold leading-none">{fmtClock(now, tz)}</span>
            <span className="text-base text-muted">{String(tzParts(now, tz).second).padStart(2, '0')}</span>
          </p>
          <p className="mt-1.5 truncate text-sm text-muted">{fmtDateLong(now, tz)}</p>
          <button
            type="button"
            onClick={nextZone}
            title="Ganti zona waktu"
            className="mt-1 rounded-md bg-subtle px-1.5 py-0.5 text-xs font-medium text-muted hover:bg-subtle focus-visible:outline-2 focus-visible:outline-teal-400"
          >
            {zone}
          </button>
        </div>
      </div>
    </WidgetShell>
  )
}

function AnalogFace({ now, tz }: { now: Date; tz: string }) {
  const p = tzParts(now, tz)
  const h = ((p.hour % 12) + p.minute / 60) * 30
  const m = (p.minute + p.second / 60) * 6
  const s = p.second * 6
  const hand = (deg: number, len: number, w: number, color: string) => (
    <line x1="50" y1="50" x2="50" y2={50 - len} stroke={color} strokeWidth={w} strokeLinecap="round" transform={`rotate(${deg} 50 50)`} />
  )
  return (
    <svg viewBox="0 0 100 100" className="h-24 w-24 shrink-0" role="img" aria-label="Jam analog">
      <circle cx="50" cy="50" r="46" fill="var(--app-surface, var(--mantine-color-default))" stroke="var(--mantine-color-default-border)" strokeWidth="2" />
      {Array.from({ length: 12 }, (_, i) => (
        <line key={i} x1="50" y1="8" x2="50" y2={i % 3 === 0 ? 15 : 12} stroke="var(--mantine-color-dimmed)" strokeWidth={i % 3 === 0 ? 2 : 1} transform={`rotate(${i * 30} 50 50)`} />
      ))}
      {hand(h, 24, 3.5, "var(--mantine-color-dimmed)")}
      {hand(m, 34, 2.5, "var(--mantine-color-dimmed)")}
      {hand(s, 38, 1, TONE_HEX.teal)}
      <circle cx="50" cy="50" r="2.5" fill="var(--mantine-color-default-border)" />
    </svg>
  )
}
