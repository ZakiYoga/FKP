import { useState, type DragEvent, type ReactNode } from 'react'
import { ArrowLeft, ArrowRight, EyeOff, GripVertical, Maximize2 } from 'lucide-react'
import type { WidgetConfig } from '@/types/dashboard'
import { SIZE_CLASS, SIZE_LABEL } from '../constants'
import { cn } from '../lib/format'
import { allowedSizes, type LayoutItem } from './useDashboardLayout'

/**
 * Grid 12 kolom responsif dengan `grid-flow-dense`: widget mengisi celah
 * seperti susunan lego. Di mode edit, widget bisa diseret (desktop) atau
 * digeser dengan tombol (layar sentuh/keyboard), diubah ukurannya, atau
 * disembunyikan.
 */
export function WidgetGrid({
  items,
  cfgById,
  editing,
  renderWidget,
  onMove,
  onNudge,
  onCycleSize,
  onHide,
}: {
  items: LayoutItem[]
  cfgById: Map<string, WidgetConfig>
  editing: boolean
  renderWidget: (cfg: WidgetConfig) => ReactNode
  onMove: (id: string, beforeId: string | null) => void
  onNudge: (id: string, dir: -1 | 1) => void
  onCycleSize: (id: string) => void
  onHide: (id: string) => void
}) {
  const [dragId, setDragId] = useState<string | null>(null)
  const [overId, setOverId] = useState<string | null>(null)
  const visible = items.filter((i) => !i.hidden)

  const onDragStart = (e: DragEvent, id: string) => {
    setDragId(id)
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', id)
  }
  const onDrop = (e: DragEvent, id: string) => {
    e.preventDefault()
    if (dragId) onMove(dragId, id)
    setDragId(null)
    setOverId(null)
  }

  return (
    <div className="grid grid-flow-dense grid-cols-12 gap-4">
      {visible.map((item, idx) => {
        const cfg = cfgById.get(item.id)
        if (!cfg) return null
        const canResize = allowedSizes(cfg).length > 1
        return (
          <div
            key={item.id}
            className={cn('relative min-w-0', SIZE_CLASS[item.size], editing && 'rounded-xl outline-dashed outline-2 outline-offset-2 outline-gray-600', overId === item.id && dragId !== item.id && 'outline-teal-600', dragId === item.id && 'opacity-40')}
            draggable={editing}
            onDragStart={editing ? (e) => onDragStart(e, item.id) : undefined}
            onDragOver={editing ? (e) => { e.preventDefault(); setOverId(item.id) } : undefined}
            onDragLeave={editing ? () => setOverId((o) => (o === item.id ? null : o)) : undefined}
            onDrop={editing ? (e) => onDrop(e, item.id) : undefined}
            onDragEnd={() => { setDragId(null); setOverId(null) }}
          >
            {editing && (
              <div className="absolute inset-x-2 top-2 z-10 flex items-center justify-between gap-1 rounded-lg bg-gray-950 border border-gray-600 px-1.5 py-1 text-white shadow-sm">
                <span className="flex min-w-0 items-center gap-1 text-xs">
                  <GripVertical className="h-3.5 w-3.5 shrink-0 cursor-grab opacity-70" aria-hidden />
                  <span className="truncate">{cfg.type === 'stat' ? 'Angka' : cfg.title}</span>
                </span>
                <span className="flex shrink-0 items-center">
                  <ToolButton label={`Geser ${cfg.title} lebih awal`} disabled={idx === 0} onClick={() => onNudge(item.id, -1)}>
                    <ArrowLeft className="h-3.5 w-3.5" />
                  </ToolButton>
                  <ToolButton label={`Geser ${cfg.title} lebih akhir`} disabled={idx === visible.length - 1} onClick={() => onNudge(item.id, 1)}>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </ToolButton>
                  {canResize && (
                    <ToolButton label={`Ubah ukuran ${cfg.title}, sekarang ${SIZE_LABEL[item.size]}`} onClick={() => onCycleSize(item.id)}>
                      <Maximize2 className="h-3.5 w-3.5" />
                    </ToolButton>
                  )}
                  <ToolButton label={`Sembunyikan ${cfg.title}`} onClick={() => onHide(item.id)}>
                    <EyeOff className="h-3.5 w-3.5" />
                  </ToolButton>
                </span>
              </div>
            )}
            {/* Saat edit, isi widget tidak bisa diklik agar seret tidak memicu aksi. */}
            <div className={cn('h-full', editing && 'pointer-events-none select-none')}>{renderWidget(cfg)}</div>
          </div>
        )
      })}
    </div>
  )
}

function ToolButton({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="rounded p-1.5 hover:bg-gray-800/20 focus-visible:outline-2 focus-visible:outline-white disabled:opacity-30 disabled:hover:bg-transparent"
    >
      {children}
    </button>
  )
}
