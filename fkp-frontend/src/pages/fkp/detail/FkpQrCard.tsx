import { useState, useRef, useCallback } from 'react'
import { QRCodeCanvas } from 'qrcode.react'
import { QrCode, Download, Copy, Check, ExternalLink } from 'lucide-react'
import { Modal } from '@/components/ui/Modal'
import { toast } from '@/lib/toast'

// ─── QR Code Modal Content ────────────────────────────────────────────────────

function QrCodeModalContent({
  fkpId,
  nomorFkp,
}: {
  fkpId: string
  nomorFkp: string
}) {
  const canvasRef = useRef<HTMLDivElement>(null)
  const [copied, setCopied] = useState(false)

  const trackingUrl = `${window.location.origin}/track/${fkpId}`

  const handleDownload = useCallback(() => {
    const canvas = canvasRef.current?.querySelector('canvas')
    if (!canvas) return

    // Buat canvas baru dengan padding + label nomor FKP di bawah
    const padding = 24
    const labelH = 44
    const off = document.createElement('canvas')
    off.width = canvas.width + padding * 2
    off.height = canvas.height + padding * 2 + labelH
    const ctx = off.getContext('2d')!

    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, off.width, off.height)
    ctx.drawImage(canvas, padding, padding)

    // Nomor FKP
    ctx.fillStyle = '#374151'
    ctx.font = 'bold 13px monospace'
    ctx.textAlign = 'center'
    ctx.fillText(nomorFkp, off.width / 2, canvas.height + padding + 22)

    // URL kecil di bawah nomor
    ctx.fillStyle = '#9ca3af'
    ctx.font = '10px monospace'
    ctx.fillText(trackingUrl, off.width / 2, canvas.height + padding + 38)

    const link = document.createElement('a')
    link.download = `QR-FKP-${nomorFkp.replace(/\//g, '-')}.png`
    link.href = off.toDataURL('image/png')
    link.click()
    toast.success('QR Code berhasil didownload.')
  }, [nomorFkp, trackingUrl])

  const handleCopy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(trackingUrl)
    } catch {
      const ta = document.createElement('textarea')
      ta.value = trackingUrl
      document.body.appendChild(ta)
      ta.select()
      document.execCommand('copy')
      document.body.removeChild(ta)
    }
    setCopied(true)
    toast.success('URL tracking disalin ke clipboard.')
    setTimeout(() => setCopied(false), 2500)
  }, [trackingUrl])

  return (
    <div className="flex flex-col items-center gap-5">
      {/* Info */}
      <p className="text-sm text-gray-500 text-center max-w-xs">
        Scan QR Code ini untuk memantau progres keluhan tanpa perlu login ke aplikasi.
      </p>

      {/* QR Canvas — bisa diklik untuk buka tracking di tab baru */}
      <a
        href={trackingUrl}
        target="_blank"
        rel="noreferrer"
        title="Buka halaman tracking publik"
        className="group relative block"
      >
        <div
          ref={canvasRef}
          className="p-4 bg-white border-2 border-gray-200 rounded-2xl shadow-sm
                     group-hover:border-brand-400 group-hover:shadow-md transition-all"
        >
          <QRCodeCanvas
            value={trackingUrl}
            size={220}
            level="M"
            includeMargin={false}
          />
        </div>
        {/* Hover overlay */}
        <div className="absolute inset-0 flex items-center justify-center
                        opacity-0 group-hover:opacity-100 transition-opacity rounded-2xl
                        bg-secondary-700/20">
          <span className="flex items-center gap-1.5 px-3 py-1.5 bg-brand-600 text-white
                           text-xs font-medium rounded-full shadow">
            <ExternalLink className="w-3.5 h-3.5" />
            Buka Tracking
          </span>
        </div>
      </a>

      {/* Label nomor FKP */}
      <p className="text-xs font-mono text-gray-400">{nomorFkp}</p>

      {/* URL preview */}
      <div className="w-full px-3 py-2 bg-gray-50 rounded-lg border border-gray-200">
        <p className="text-[11px] font-mono text-gray-500 break-all text-center">{trackingUrl}</p>
      </div>

      {/* Action buttons */}
      <div className="flex gap-3 w-full">
        <button
          onClick={handleDownload}
          className="flex-1 flex items-center justify-center gap-2
                     py-2.5 rounded-xl border border-gray-200 bg-white text-sm text-gray-700
                     hover:bg-gray-50 hover:border-gray-300 transition-all font-medium"
        >
          <Download className="w-4 h-4 text-gray-500" />
          Download PNG
        </button>
        <button
          onClick={handleCopy}
          className={`
            flex-1 flex items-center justify-center gap-2
            py-2.5 rounded-xl border text-sm font-medium transition-all
            ${copied
              ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
              : 'border-brand-300 bg-brand-50 text-brand-700 hover:bg-brand-100'
            }
          `}
        >
          {copied
            ? <><Check className="w-4 h-4" /> Tersalin!</>
            : <><Copy className="w-4 h-4" /> Salin URL</>
          }
        </button>
      </div>

      <p className="text-[11px] text-gray-400 text-center">
        Klik gambar QR untuk membuka halaman tracking publik di tab baru
      </p>
    </div>
  )
}

// ─── QR Trigger Button — tampil di sidebar ────────────────────────────────────

export function QrTriggerCard({
  fkpId,
  nomorFkp,
  onClick,
}: {
  fkpId: string
  nomorFkp: string
  onClick: () => void
}) {
  const canvasRef = useRef<HTMLDivElement>(null)
  const trackingUrl = `${window.location.origin}/track/${fkpId}`

  return (
    <div className="card">
      <div className="card-header">
        <h2 className="font-semibold flex items-center gap-2">
          <QrCode className="w-4 h-4 text-secondary-700" />
          QR Tracking
        </h2>
      </div>
      <div className="card-body flex flex-col items-center gap-3">
        <p className="text-xs font-mono text-gray-400 text-center">{nomorFkp}</p>

        {/* QR preview kecil — klik buka modal */}
        <button
          onClick={onClick}
          className="group relative p-2.5 bg-white border border-gray-200 rounded-xl
                     hover:border-brand-400 hover:shadow-md transition-all"
          title="Klik untuk memperbesar"
        >
          {/* Canvas tersembunyi untuk referensi download di modal */}
          <div ref={canvasRef}>
            <QRCodeCanvas
              value={trackingUrl}
              size={120}
              level="M"
              includeMargin={false}
            />
          </div>
          {/* Hover overlay */}
          <div className="absolute inset-0 flex items-center justify-center rounded-xl
                          bg-black/30 opacity-0 group-hover:opacity-100 transition-opacity">
            <span className="text-white text-xs font-semibold">Lihat QR</span>
          </div>
        </button>

        {/* Tombol Download & Buka — langsung dari card kecil */}
        <div className="grid grid-cols-2 mt-3 items-stretch gap-2 w-full">
          <button
            type="button"
            onClick={onClick}
            className="btn-outline btn-sm w-full flex items-center justify-center gap-1.5 text-xs"
          >
            <Download className="w-3.5 h-3.5 shrink-0" />
            Download
          </button>
          <a
            href={trackingUrl}
            target="_blank"
            rel="noreferrer"
            className="btn-outline btn-sm w-full flex items-center justify-center gap-1.5 text-xs"
          >
            <ExternalLink className="w-3.5 h-3.5 shrink-0" />
            Tracking
          </a>
        </div>
      </div>
    </div>
  )
}

// ─── Modal QR — ukuran besar, konten download & copy ──────────────────────────

export function QrCodeModal({
  isOpen,
  onClose,
  fkpId,
  nomorFkp,
}: {
  isOpen: boolean
  onClose: () => void
  fkpId: string
  nomorFkp: string
}) {
  return (
    <Modal isOpen={isOpen} onClose={onClose} title="QR Code Tracking FKP" size="sm">
      <QrCodeModalContent fkpId={fkpId} nomorFkp={nomorFkp} />
    </Modal>
  )
}
