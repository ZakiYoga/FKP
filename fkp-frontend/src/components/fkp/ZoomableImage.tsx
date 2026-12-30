import { useCallback, useEffect, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import { Button } from '@mantine/core'

const MIN_SCALE = 1
const MAX_SCALE = 5
const STEP = 1.25

type View = { scale: number; x: number; y: number }
type Point = { x: number; y: number }

const INITIAL_VIEW: View = { scale: 1, x: 0, y: 0 }

interface ZoomableImageProps {
  src: string
  alt: string
}

// Beri `key` unik per lampiran agar zoom & posisi kembali ke awal saat ganti gambar.
export function ZoomableImage({ src, alt }: ZoomableImageProps) {
  const [stage, setStage] = useState<HTMLDivElement | null>(null)
  const imgRef = useRef<HTMLImageElement>(null)
  const pointers = useRef(new Map<number, Point>())
  const [view, setView] = useState<View>(INITIAL_VIEW)
  const [dragging, setDragging] = useState(false)

  // Jaga agar gambar tidak bisa digeser keluar dari area tampilan.
  const clamp = useCallback(
    ({ scale, x, y }: View): View => {
      const img = imgRef.current
      const s = Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale))
      if (!img || !stage) return { scale: s, x: 0, y: 0 }
      const maxX = Math.max(0, (img.offsetWidth * s - stage.clientWidth) / 2)
      const maxY = Math.max(0, (img.offsetHeight * s - stage.clientHeight) / 2)
      return {
        scale: s,
        x: Math.min(maxX, Math.max(-maxX, x)),
        y: Math.min(maxY, Math.max(-maxY, y)),
      }
    },
    [stage],
  )

  // Posisi kursor relatif terhadap titik tengah area gambar.
  const fromCenter = useCallback(
    (clientX: number, clientY: number): Point => {
      if (!stage) return { x: 0, y: 0 }
      const rect = stage.getBoundingClientRect()
      return {
        x: clientX - rect.left - rect.width / 2,
        y: clientY - rect.top - rect.height / 2,
      }
    },
    [stage],
  )

  // Zoom dengan titik `origin` tetap berada di tempatnya.
  const zoomBy = useCallback(
    (factor: number, origin: Point = { x: 0, y: 0 }) => {
      setView((v) => {
        const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, v.scale * factor))
        const ratio = scale / v.scale
        return clamp({
          scale,
          x: origin.x - (origin.x - v.x) * ratio,
          y: origin.y - (origin.y - v.y) * ratio,
        })
      })
    },
    [clamp],
  )

  const reset = useCallback(() => setView(INITIAL_VIEW), [])

  // Listener manual karena onWheel milik React bersifat passive (preventDefault tidak jalan).
  useEffect(() => {
    if (!stage) return
    const handleWheel = (e: WheelEvent) => {
      e.preventDefault()
      zoomBy(Math.exp(-e.deltaY * 0.002), fromCenter(e.clientX, e.clientY))
    }
    stage.addEventListener('wheel', handleWheel, { passive: false })
    const observer = new ResizeObserver(() => setView((v) => clamp(v)))
    observer.observe(stage)
    return () => {
      stage.removeEventListener('wheel', handleWheel)
      observer.disconnect()
    }
  }, [stage, zoomBy, fromCenter, clamp])

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return // biarkan zoom bawaan browser
      if (e.key === '+' || e.key === '=') zoomBy(STEP)
      if (e.key === '-') zoomBy(1 / STEP)
      if (e.key === '0') reset()
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [zoomBy, reset])

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    setDragging(true)
  }

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const prev = pointers.current.get(e.pointerId)
    if (!prev) return
    const next = { x: e.clientX, y: e.clientY }
    const other = [...pointers.current].find(([id]) => id !== e.pointerId)?.[1]
    pointers.current.set(e.pointerId, next)

    if (other) {
      // Pinch dua jari
      const before = Math.hypot(prev.x - other.x, prev.y - other.y)
      const after = Math.hypot(next.x - other.x, next.y - other.y)
      if (before > 0) {
        zoomBy(after / before, fromCenter((next.x + other.x) / 2, (next.y + other.y) / 2))
      }
      return
    }

    setView((v) => clamp({ ...v, x: v.x + next.x - prev.x, y: v.y + next.y - prev.y }))
  }

  const handlePointerEnd = (e: ReactPointerEvent<HTMLDivElement>) => {
    pointers.current.delete(e.pointerId)
    if (pointers.current.size === 0) setDragging(false)
  }

  const isZoomed = view.scale > MIN_SCALE

  return (
    <div className="absolute inset-0 flex flex-col">
      <div
        ref={setStage}
        className={`relative flex-1 min-h-0 flex items-center justify-center overflow-hidden
                    select-none touch-none
                    ${dragging && isZoomed ? 'cursor-grabbing' : isZoomed ? 'cursor-grab' : 'cursor-zoom-in'}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        onDoubleClick={(e) =>
          isZoomed ? reset() : zoomBy(2.5, fromCenter(e.clientX, e.clientY))
        }
      >
        <img
          ref={imgRef}
          src={src}
          alt={alt}
          draggable={false}
          className={`max-w-full max-h-full object-contain will-change-transform
                      ${dragging ? '' : 'transition-transform duration-150 motion-reduce:transition-none'}`}
          style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}
        />
      </div>

      <div className="flex items-center justify-center gap-1 py-2 border-t border-gray-200 dark:border-gray-700">
        <Button
          variant="subtle" color="gray" size="compact-md" aria-label="Perkecil"
          disabled={!isZoomed} onClick={() => zoomBy(1 / STEP)}
        >
          −
        </Button>
        <span className="w-14 text-center text-xs tabular-nums text-gray-600 dark:text-gray-300">
          {Math.round(view.scale * 100)}%
        </span>
        <Button
          variant="subtle" color="gray" size="compact-md" aria-label="Perbesar"
          disabled={view.scale >= MAX_SCALE} onClick={() => zoomBy(STEP)}
        >
          +
        </Button>
        <Button variant="subtle" color="gray" size="compact-sm" disabled={!isZoomed} onClick={reset}>
          Reset
        </Button>
      </div>
    </div>
  )
}
