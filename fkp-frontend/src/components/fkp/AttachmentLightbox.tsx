import { useCallback, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { ActionIcon, Button, CloseButton, Loader, Modal } from '@mantine/core'
import type { FkpAttachment } from '@/types'
import { useAuthStore } from '@/store/authStore'
import {
  useAuthenticatedImage,
  downloadAuthenticatedFile,
} from '@/hooks/useAuthenticatedImage'
import { AuthenticatedImage } from '@/components/AuthenticatedImage'
import { ZoomableImage } from './ZoomableImage'
import { ChevronLeft, ChevronRight } from 'lucide-react'

// ─── Tipe Dokumen Labels ──────────────────────────────────────────────────────
const TIPE_DOKUMEN_LABEL: Record<string, string> = {
  foto_produk: 'Foto Produk',
  foto_kemasan: 'Foto Kemasan',
  foto_label: 'Foto Label',
  foto_batch: 'Foto Batch / Kode Produksi',
  foto_kerusakan: 'Foto Kerusakan',
  foto_benda_asing: 'Foto Benda Asing',
  foto_expired: 'Foto Tanggal Kadaluarsa',
  foto_sample: 'Foto Sample Keluhan',
  foto_pengiriman: 'Foto Pengiriman',
  nota_pembelian: 'Nota / Faktur Pembelian',
  surat_jalan: 'Surat Jalan',
  bukti_pembayaran: 'Bukti Pembayaran',
  invoice_penjualan: 'Invoice Penjualan',
  lainnya: 'Dokumen Lainnya',
}

function getTipeLabel(tipe: string | null | undefined): string {
  if (!tipe) return 'Dokumen'
  return TIPE_DOKUMEN_LABEL[tipe] ?? tipe.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase())
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

// Jenis pratinjau ditentukan dari ekstensi nama file.
type JenisFile = 'gambar' | 'pdf' | 'video'

function jenisFile(att: FkpAttachment): JenisFile {
  if (/\.pdf$/i.test(att.nama_file)) return 'pdf'
  if (/\.(mp4|mov)$/i.test(att.nama_file)) return 'video'
  return 'gambar'
}

// Thumbnail: gambar ditampilkan, PDF/video diwakili teks.
function Thumbnail({ att }: { att: FkpAttachment }) {
  const jenis = jenisFile(att)
  if (jenis === 'gambar') {
    return <AuthenticatedImage src={att.url} alt={att.nama_file} className="h-full w-full object-cover" />
  }
  return (
    <span className="flex h-full w-full items-center justify-center bg-gray-100 dark:bg-gray-700
                     text-[11px] font-semibold text-gray-600 dark:text-gray-200">
      {jenis === 'pdf' ? 'PDF' : 'Video'}
    </span>
  )
}

function InfoRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-gray-500 dark:text-gray-400">{label}</dt>
      <dd className="mt-0.5 text-sm break-words text-gray-900 dark:text-gray-100">{children}</dd>
    </div>
  )
}

// ─── Isi lightbox (di-mount ulang setiap modal dibuka) ────────────────────────
interface LightboxBodyProps {
  attachments: FkpAttachment[]
  initialIndex: number
  onClose: () => void
}

function LightboxBody({ attachments, initialIndex, onClose }: LightboxBodyProps) {
  const [currentIndex, setCurrentIndex] = useState(initialIndex)
  const current = attachments[currentIndex]
  const token = useAuthStore((s) => s.token)
  const { src, isLoading, error } = useAuthenticatedImage(current?.url)
  const total = attachments.length
  const hasMultiple = total > 1

  const step = useCallback(
    (delta: number) => setCurrentIndex((i) => (i + delta + total) % total),
    [total],
  )

  useEffect(() => {
    if (!hasMultiple) return
    const handleKey = (e: KeyboardEvent) => {
      // Di dalam video, tombol panah dipakai untuk maju/mundur durasi.
      if (e.target instanceof HTMLVideoElement) return
      if (e.key === 'ArrowLeft') step(-1)
      if (e.key === 'ArrowRight') step(1)
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [hasMultiple, step])

  if (!current) return null
  const jenis = jenisFile(current)

  return (
    <div className="flex flex-col lg:flex-row lg:h-[76vh] bg-white dark:bg-gray-800">
      {/* Kiri: foto */}
      <div className="relative flex-1 min-h-[55vh] lg:min-h-0 bg-gray-100 dark:bg-gray-900">
        {isLoading && (
          <div className="absolute inset-0 flex items-center justify-center">
            <Loader color="gray" />
          </div>
        )}

        {!isLoading && error && (
          <div className="absolute inset-0 flex items-center justify-center px-8 text-center">
            <p className="text-sm text-gray-600 dark:text-gray-300">Gagal memuat file</p>
          </div>
        )}

        {!isLoading && !error && src && (
          jenis === 'pdf' ? (
            <iframe key={current.id} src={src} title={current.nama_file} className="absolute inset-0 h-full w-full" />
          ) : jenis === 'video' ? (
            <div className="absolute inset-0 flex items-center justify-center">
              <video key={current.id} src={src} controls className="max-h-full max-w-full" />
            </div>
          ) : (
            <ZoomableImage key={current.id} src={src} alt={current.nama_file} />
          )
        )}
      </div>

      {/* Kanan: informasi */}
      <aside className="w-full lg:w-72 flex flex-col min-h-0 border-t lg:border-t-0 lg:border-l
                        border-gray-200 dark:border-gray-700">
        <div className="flex items-center justify-between px-5 py-3">
          <h2 className="text-sm font-semibold text-gray-900 dark:text-white">Detail lampiran</h2>
          <CloseButton onClick={onClose} aria-label="Tutup" />
        </div>

        <dl className="flex-1 overflow-y-auto px-5 py-2 space-y-3">
          <InfoRow label="Nama file">{current.nama_file}</InfoRow>
          {current.ukuran_bytes ? (
            <InfoRow label="Ukuran">{formatFileSize(current.ukuran_bytes)}</InfoRow>
          ) : null}
          <InfoRow label="Diunggah">
            {new Date(current.uploaded_at).toLocaleString('id-ID', {
              day: '2-digit', month: 'short', year: 'numeric',
              hour: '2-digit', minute: '2-digit',
            })}
          </InfoRow>
          <InfoRow label="Tipe dokumen">{getTipeLabel(current.tipe_dokumen)}</InfoRow>
          {current.keterangan && <InfoRow label="Keterangan">{current.keterangan}</InfoRow>}
        </dl>

        {hasMultiple && (
          <div className="px-5 py-3 border-t border-gray-200 dark:border-gray-700">
            <div className="flex gap-1.5 overflow-x-auto p-0.5">
              {attachments.map((att, idx) => (
                <button
                  key={att.id}
                  type="button"
                  onClick={() => setCurrentIndex(idx)}
                  aria-label={`Lihat lampiran ${idx + 1}`}
                  aria-current={idx === currentIndex}
                  title={getTipeLabel(att.tipe_dokumen)}
                  className={`w-10 h-10 shrink-0 overflow-hidden rounded-md border-2
                              ${idx === currentIndex
                      ? 'border-gray-900 dark:border-white'
                      : 'border-transparent opacity-60 hover:opacity-100'}`}
                >
                  <Thumbnail att={att} />
                </button>
              ))}
            </div>
            <div className="flex items-center justify-between mb-2">
              <ActionIcon
                variant="subtle"
                color="gray"
                size="md"
                onClick={() => step(-1)}
                aria-label="Sebelumnya"
                title="Sebelumnya"
              >
                <ChevronLeft size={18} />
              </ActionIcon>

              <span className="text-xs tabular-nums text-gray-500 dark:text-gray-400">
                {currentIndex + 1} / {total}
              </span>

              <ActionIcon
                variant="subtle"
                color="gray"
                size="md"
                onClick={() => step(1)}
                aria-label="Berikutnya"
                title="Berikutnya"
              >
                <ChevronRight size={18} />
              </ActionIcon>
            </div>
          </div>
        )}

        <div className="px-5 py-3 border-t border-gray-200 dark:border-gray-700">
          <Button fullWidth onClick={() => downloadAuthenticatedFile(current.url, token, current.nama_file)}>
            Unduh
          </Button>
        </div>
      </aside>
    </div>
  )
}

// ─── AttachmentLightbox ───────────────────────────────────────────────────────
interface AttachmentLightboxProps {
  attachments: FkpAttachment[]
  initialIndex?: number
  isOpen: boolean
  onClose: () => void
}

export function AttachmentLightbox({ attachments, initialIndex = 0, isOpen, onClose }: AttachmentLightboxProps) {
  return (
    <Modal.Root opened={isOpen} onClose={onClose} size="56rem" centered>
      <Modal.Overlay backgroundOpacity={0.8} />
      <Modal.Content aria-label="Detail lampiran" radius="md">
        <Modal.Body p={0}>
          <LightboxBody attachments={attachments} initialIndex={initialIndex} onClose={onClose} />
        </Modal.Body>
      </Modal.Content>
    </Modal.Root>
  )
}

// ─── AttachmentGrid — thumbnail grid dengan trigger lightbox ─────────────────
interface AttachmentGridProps {
  attachments: FkpAttachment[]
  cols?: 3 | 4 | 5
}

const COL_CLASS = { 3: 'grid-cols-3', 4: 'grid-cols-4', 5: 'grid-cols-5' } as const

export function AttachmentGrid({ attachments, cols = 4 }: AttachmentGridProps) {
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null)
  const [lastIndex, setLastIndex] = useState(0) // dipertahankan selama animasi tutup

  return (
    <>
      <div className={`grid ${COL_CLASS[cols]} gap-2`}>
        {attachments.map((att, idx) => (
          <button
            key={att.id}
            type="button"
            onClick={() => { setLastIndex(idx); setSelectedIndex(idx) }}
            className="group flex flex-col gap-1 text-left rounded-md
                       focus-visible:outline-2 focus-visible:outline-gray-500"
            title={getTipeLabel(att.tipe_dokumen)}
          >
            <div className="aspect-square overflow-hidden rounded-md border border-gray-200 dark:border-gray-700
                            group-hover:border-gray-400 dark:group-hover:border-gray-500">
              <Thumbnail att={att} />
            </div>
            {att.tipe_dokumen && (
              <span className="w-full truncate text-[11px] text-center font-medium text-gray-700 dark:text-gray-100">
                {getTipeLabel(att.tipe_dokumen)}
              </span>
            )}
            {att.keterangan && (
              <span className="w-full truncate text-[11px] text-center text-gray-500 dark:text-gray-400">
                {att.keterangan}
              </span>
            )}
          </button>
        ))}
      </div>

      <AttachmentLightbox
        attachments={attachments}
        initialIndex={lastIndex}
        isOpen={selectedIndex !== null}
        onClose={() => setSelectedIndex(null)}
      />
    </>
  )
}