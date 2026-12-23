import { useEffect, useRef, useState } from 'react'
import { Eraser } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  KANVAS_LEBAR,
  KANVAS_TINGGI,
  SKALA_PIKSEL,
  dataUrlMuatDiBatas,
  goresanCukup,
  jarak,
  keKoordinatKanvas,
  type Titik,
} from '@/lib/signatureCanvas'

interface SignaturePadProps {
  /** dataUrl PNG transparan (tinta gelap), atau null bila kosong / belum cukup. */
  onChange: (dataUrl: string | null) => void
  disabled?: boolean
  className?: string
}

const WARNA_TINTA = '#111827'

/**
 * Kanvas tanda tangan. Menghasilkan PNG TRANSPARAN bertinta gelap (tanpa latar putih
 * yang dilukis); panel putih hanya efek CSS agar tinta terlihat di tema gelap.
 * Pointer Events (mouse, sentuh, stylus); touch-action: none mencegah layar ikut bergulir.
 * Mengosongkan dari luar: remount dengan `key` baru (lihat useSignatureSigner.padKey).
 */
export function SignaturePad({ onChange, disabled = false, className }: SignaturePadProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const drawing = useRef(false)
  const last = useRef<Titik | null>(null)
  const prevMid = useRef<Titik | null>(null)
  const panjang = useRef(0)
  const [kosong, setKosong] = useState(true)
  const [petunjuk, setPetunjuk] = useState<string | null>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    const g = canvas?.getContext('2d')
    if (!canvas || !g) return
    canvas.width = KANVAS_LEBAR * SKALA_PIKSEL
    canvas.height = KANVAS_TINGGI * SKALA_PIKSEL
    g.scale(SKALA_PIKSEL, SKALA_PIKSEL)
    g.lineCap = 'round'
    g.lineJoin = 'round'
    g.lineWidth = 2.4
    g.strokeStyle = WARNA_TINTA
    g.fillStyle = WARNA_TINTA
  }, [])

  const titik = (e: React.PointerEvent<HTMLCanvasElement>): Titik =>
    keKoordinatKanvas(e.clientX, e.clientY, e.currentTarget.getBoundingClientRect())

  const kosongkan = () => {
    const canvas = canvasRef.current
    const g = canvas?.getContext('2d')
    if (!canvas || !g) return
    g.save()
    g.setTransform(1, 0, 0, 1, 0, 0)
    g.clearRect(0, 0, canvas.width, canvas.height)
    g.restore()
    panjang.current = 0
    last.current = null
    prevMid.current = null
    setKosong(true)
    setPetunjuk(null)
  }

  const handleClear = () => {
    kosongkan()
    onChange(null)
  }

  const handleDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (disabled) return
    const g = canvasRef.current?.getContext('2d')
    if (!g) return
    e.currentTarget.setPointerCapture(e.pointerId)
    const p = titik(e)
    drawing.current = true
    last.current = p
    prevMid.current = p
    setPetunjuk(null)
    g.beginPath()
    g.arc(p.x, p.y, 1.2, 0, Math.PI * 2)
    g.fill()
  }

  const handleMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current || disabled) return
    const g = canvasRef.current?.getContext('2d')
    const a = last.current
    const m0 = prevMid.current
    if (!g || !a || !m0) return
    const p = titik(e)
    const mid = { x: (a.x + p.x) / 2, y: (a.y + p.y) / 2 }
    g.beginPath()
    g.moveTo(m0.x, m0.y)
    g.quadraticCurveTo(a.x, a.y, mid.x, mid.y)
    g.stroke()
    panjang.current += jarak(a, p)
    prevMid.current = mid
    last.current = p
  }

  const handleUp = () => {
    if (!drawing.current) return
    drawing.current = false
    last.current = null
    prevMid.current = null
    const canvas = canvasRef.current
    if (!canvas) return

    if (!goresanCukup(panjang.current)) {
      // sentuhan tak sengaja / goresan terlalu pendek: buang
      kosongkan()
      setPetunjuk('Goresan terlalu pendek. Gambar tanda tangan Anda di area ini.')
      onChange(null)
      return
    }
    const dataUrl = canvas.toDataURL('image/png')
    if (!dataUrlMuatDiBatas(dataUrl)) {
      kosongkan()
      setPetunjuk('Gambar terlalu rumit (melebihi 200 KB). Hapus dan buat tanda tangan lebih sederhana.')
      onChange(null)
      return
    }
    setKosong(false)
    onChange(dataUrl)
  }

  return (
    <div className={cn('space-y-1.5', className)}>
      <div
        className={cn(
          'relative overflow-hidden rounded-lg border border-gray-300 bg-white dark:border-gray-600',
          disabled && 'opacity-60',
        )}
      >
        <canvas
          ref={canvasRef}
          role="img"
          aria-label="Area menggambar tanda tangan. Gunakan mouse, jari, atau stylus."
          className={cn('block h-auto w-full', disabled ? 'cursor-not-allowed' : 'cursor-crosshair')}
          style={{ aspectRatio: `${KANVAS_LEBAR} / ${KANVAS_TINGGI}`, touchAction: 'none' }}
          onPointerDown={handleDown}
          onPointerMove={handleMove}
          onPointerUp={handleUp}
          onPointerCancel={handleUp}
        />
        {kosong && (
          <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-gray-400">
            Tanda tangan di sini
          </span>
        )}
        <div className="pointer-events-none absolute inset-x-6 bottom-8 border-b border-dashed border-gray-300" />
      </div>
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-gray-500 dark:text-gray-400" role={petunjuk ? 'alert' : undefined}>
          {petunjuk ?? 'Gambar dengan mouse, jari, atau stylus.'}
        </p>
        <button
          type="button"
          className="btn-ghost btn-sm"
          onClick={handleClear}
          disabled={disabled || kosong}
        >
          <Eraser size={14} aria-hidden="true" /> Hapus
        </button>
      </div>
    </div>
  )
}
