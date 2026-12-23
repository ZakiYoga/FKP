import { useCallback, useEffect, useMemo, useState } from 'react'
import type { DashboardRole, WidgetConfig, WidgetSize } from '@/types/dashboard'
import { DEFAULT_SIZES, LAYOUT_VERSION, SIZE_ORDER } from '../constants'

export interface LayoutItem {
  id: string
  size: WidgetSize
  hidden: boolean
}

const storageKey = (role: DashboardRole) => `fkp.dashboard.layout.v${LAYOUT_VERSION}.${role}`

export const allowedSizes = (cfg: WidgetConfig): WidgetSize[] => cfg.sizes ?? DEFAULT_SIZES[cfg.type]

function defaultsOf(defaults: WidgetConfig[]): LayoutItem[] {
  return defaults.map((d) => ({ id: d.id, size: d.size, hidden: false }))
}

/** Gabungkan layout tersimpan dengan default: buang id usang, tambah widget baru. */
function reconcile(saved: unknown, defaults: WidgetConfig[]): LayoutItem[] {
  const base = defaultsOf(defaults)
  if (!Array.isArray(saved)) return base
  const byId = new Map(defaults.map((d) => [d.id, d]))
  const out: LayoutItem[] = []
  const seen = new Set<string>()
  for (const raw of saved as Partial<LayoutItem>[]) {
    const cfg = raw?.id ? byId.get(raw.id) : undefined
    if (!cfg || seen.has(cfg.id)) continue
    seen.add(cfg.id)
    const size = SIZE_ORDER.includes(raw.size as WidgetSize) && allowedSizes(cfg).includes(raw.size as WidgetSize) ? (raw.size as WidgetSize) : cfg.size
    out.push({ id: cfg.id, size, hidden: raw.hidden === true })
  }
  for (const b of base) if (!seen.has(b.id)) out.push(b)
  return out
}

function read(role: DashboardRole | null, defaults: WidgetConfig[]): LayoutItem[] {
  if (!role) return []
  try {
    const raw = localStorage.getItem(storageKey(role))
    return reconcile(raw ? JSON.parse(raw) : null, defaults)
  } catch {
    return defaultsOf(defaults)
  }
}

/**
 * Layout dashboard per role: urutan, ukuran, dan widget tersembunyi.
 * Disimpan di localStorage. Ganti ke endpoint preferensi user bila ingin
 * layout ikut ke perangkat lain.
 */
export function useDashboardLayout(role: DashboardRole | null, defaults: WidgetConfig[]) {
  const [state, setState] = useState<{ role: DashboardRole | null; items: LayoutItem[] }>(() => ({ role, items: read(role, defaults) }))
  // Ganti role (mis. pratinjau) -> muat layout role itu.
  if (state.role !== role) setState({ role, items: read(role, defaults) })
  const items = state.items

  useEffect(() => {
    if (!role) return
    try {
      localStorage.setItem(storageKey(role), JSON.stringify(items))
    } catch {
      /* diabaikan */
    }
  }, [role, items])

  const update = useCallback((fn: (prev: LayoutItem[]) => LayoutItem[]) => setState((s) => ({ ...s, items: fn(s.items) })), [])

  const cfgById = useMemo(() => new Map(defaults.map((d) => [d.id, d])), [defaults])

  return {
    items,
    cfgById,
    /** Pindahkan `id` ke posisi sebelum `beforeId` (null = paling akhir). */
    move: (id: string, beforeId: string | null) =>
      update((prev) => {
        if (id === beforeId) return prev
        const item = prev.find((p) => p.id === id)
        if (!item) return prev
        const rest = prev.filter((p) => p.id !== id)
        const idx = beforeId ? rest.findIndex((p) => p.id === beforeId) : rest.length
        rest.splice(idx < 0 ? rest.length : idx, 0, item)
        return rest
      }),
    /** Geser satu langkah di antara widget yang terlihat (untuk layar sentuh/keyboard). */
    nudge: (id: string, dir: -1 | 1) =>
      update((prev) => {
        const vis = prev.filter((p) => !p.hidden)
        const i = vis.findIndex((p) => p.id === id)
        const target = vis[i + dir]
        if (i < 0 || !target) return prev
        const next = [...prev]
        const a = next.findIndex((p) => p.id === id)
        const b = next.findIndex((p) => p.id === target.id)
        ;[next[a], next[b]] = [next[b], next[a]]
        return next
      }),
    cycleSize: (id: string) =>
      update((prev) =>
        prev.map((p) => {
          const cfg = cfgById.get(id)
          if (p.id !== id || !cfg) return p
          const sizes = allowedSizes(cfg)
          return { ...p, size: sizes[(sizes.indexOf(p.size) + 1) % sizes.length] }
        }),
      ),
    setHidden: (id: string, hidden: boolean) =>
      update((prev) => {
        const item = prev.find((p) => p.id === id)
        if (!item) return prev
        // yang dipulihkan ditaruh paling akhir supaya terlihat jelas
        return hidden ? prev.map((p) => (p.id === id ? { ...p, hidden } : p)) : [...prev.filter((p) => p.id !== id), { ...item, hidden: false }]
      }),
    reset: () => update(() => defaultsOf(defaults)),
  }
}
