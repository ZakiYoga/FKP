import { FileText, Download, FileDown, Upload } from 'lucide-react'
import { fkpApi } from '@/api/fkp'
import { useAuthStore, useKodeRole } from '@/store/authStore'
import { openAuthenticatedFile } from '@/hooks/useAuthenticatedImage'
import { AuthenticatedImage } from '@/components/AuthenticatedImage'
import { formatDateTime } from '@/lib/utils'
import type { FkpDetail } from '@/types'
import { useFkpRunner } from './useFkpRunner'
import type { FkpFlags, OnOpen } from './fkpDetailRules'

// Berita Acara Pemusnahan — 2 tahap: draft lalu upload TTD.
// Dirender di dalam kartu Aksi (status 'accepted', metode 'dimusnahkan').
export function BeritaAcaraCard({
  fkp, flags, onOpen,
}: { fkp: FkpDetail; flags: FkpFlags; onOpen: OnOpen }) {
  const kodeRole = useKodeRole()
  const token = useAuthStore((s) => s.token)
  const { runAction } = useFkpRunner({ id: fkp.id })
  const { baDraft, baSigned } = flags

  return (
    <div className="card">
      <div className="card-header">
        <h2 className="font-semibold flex items-center gap-2">
          <FileText className="w-4 h-4 text-secondary-700" /> Berita Acara Pemusnahan
        </h2>
      </div>
      <div className="card-body space-y-4">

        <div className="space-y-2">
          <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">
            1. Draft — untuk diprint & ditandatangani
          </p>
          {baDraft ? (
            <div className="flex items-start flex-col gap-3 p-3 bg-gray-50 border border-gray-200 rounded-lg">
              <div className="text-xs text-gray-700">
                <p className="font-semibold">📄 {baDraft.nomor_dokumen}</p>
                <p className="text-gray-400">Dibuat {formatDateTime(baDraft.created_at)}</p>
              </div>
              <div className="flex gap-2">
                <button
                  className="btn-outline btn-sm flex items-center gap-1.5"
                  onClick={() => openAuthenticatedFile(fkpApi.beritaAcaraPdfPath(fkp.id), token)}
                >
                  <Download className="w-3.5 h-3.5" /> Download
                </button>
                {['admin_ho', 'superadmin'].includes(kodeRole) && (
                  <button
                    className="btn-outline btn-sm"
                    onClick={() => runAction(() => fkpApi.generateBeritaAcara(fkp.id))}
                  >
                    Generate Ulang
                  </button>
                )}
              </div>
            </div>
          ) : (
            <>
              <p className="text-xs text-amber-600">Draft belum dibuat.</p>
              {['admin_ho', 'superadmin'].includes(kodeRole) && (
                <button
                  className="btn-outline w-full"
                  onClick={() => runAction(() => fkpApi.generateBeritaAcara(fkp.id))}
                >
                  <FileText className="w-4 h-4" /> Generate Draft Berita Acara
                </button>
              )}
            </>
          )}
        </div>

        <div className="space-y-2 pt-2 border-t border-gray-100">
          <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">
            2. Upload hasil tanda tangan
          </p>
          {baSigned.length === 0 ? (
            <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-700">
              ⚠️ Belum ada bukti tanda tangan diupload. Ini wajib ada sebelum FKP bisa ditutup.
            </div>
          ) : (
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-3">
              {baSigned.map((att) => (
                <button
                  key={att.id}
                  type="button"
                  onClick={() => openAuthenticatedFile(att.url, token)}
                  className="aspect-square block"
                >
                  {att.tipe_file === 'image' ? (
                    <AuthenticatedImage
                      src={att.url}
                      alt={att.nama_file}
                      className="w-full h-full object-cover rounded-lg border border-gray-200 hover:opacity-90 transition-opacity"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center gap-1 rounded-lg border border-gray-200 bg-gray-50 hover:bg-gray-100 transition-colors">
                      <FileDown className="w-6 h-6 text-red-400" />
                      <span className="text-[10px] text-gray-500 px-1 truncate w-full text-center">{att.nama_file}</span>
                    </div>
                  )}
                </button>
              ))}
            </div>
          )}
          {['admin_ho', 'warehouse', 'superadmin'].includes(kodeRole) && (
            <button
              className="btn-primary w-full"
              onClick={() => onOpen('upload_ba_signed')}
            >
              <Upload className="w-4 h-4" /> Upload Berita Acara Bertanda Tangan
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
