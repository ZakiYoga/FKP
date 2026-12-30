import { JENIS_KEMASAN_OPTIONS } from '@/schemas/itemFKPSchema'
import { AttachmentGrid } from '@/components/fkp/AttachmentLightbox'
import { Trash2 } from 'lucide-react'
import { formatDate } from '@/lib/utils'
import type { FkpAttachment as FkpAttType, FkpItem, Product } from '@/types'
import {
  REKOMENDASI_PENANGANAN_LABEL,
  REKOMENDASI_KOMPENSASI_LABEL,
  JENIS_KELUHAN_LABEL,
} from '@/types'
import InfoRow from './InfoRow'

function FkpItemCard({ item, idx, canDelete, onDelete, attachments, products }: {
  item: FkpItem
  idx: number
  canDelete?: boolean
  onDelete?: () => void
  attachments: FkpAttType[]
  products: Product[]
}) {
  const produk = products.find(p => p.id === item.product_id)
  const namaProduk = produk?.nama_produk ?? 'Produk'
  const rawKemasan = item.jenis_kemasan ?? produk?.jenis_kemasan ?? null
  const labelKemasan = rawKemasan
    ? JENIS_KEMASAN_OPTIONS.find(o => o.value === rawKemasan)?.label ?? rawKemasan
    : null

  return (
    <div className="p-4 rounded-xl border border-gray-100 dark:border-gray-700 bg-white dark:bg-gray-800 shadow-2xs space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div className="flex w-full border-gray-100 dark:border-gray-700 items-center border-b pb-4 gap-3">
          <div className="w-7 h-7 rounded-full dark:text-secondary-100 text-secondary-900 dark:bg-secondary-700 bg-secondary-300 text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">{idx + 1}</div>
          <div>
            <p className="text-sm font-semibold text-gray-800 dark:text-gray-100">{namaProduk}</p>
            {produk && <p className="text-xs text-gray-400 dark:text-gray-500 font-mono">{produk.kode_produk}</p>}
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
              Jenis Keluhan : {JENIS_KELUHAN_LABEL[item.jenis_keluhan] ?? item.jenis_keluhan}
            </p>
          </div>
        </div>
        {canDelete && (
          <button type="button" onClick={onDelete}
            className="p-1.5 text-gray-400 dark:text-gray-500 hover:text-red-500 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg transition-colors shrink-0">
            <Trash2 className="w-4 h-4" />
          </button>
        )}
      </div>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
        {item.qty !== undefined && item.qty !== null && <InfoRow label="Qty" value={item.qty} />}
        {labelKemasan && <InfoRow label="Kemasan" value={labelKemasan} className="capitalize" />}
        {item.batch_number && <InfoRow label="Batch" value={item.batch_number} mono />}
        {item.expired_date && <InfoRow label="Expired" value={formatDate(item.expired_date)} />}
      </dl>

      {item.deskripsi_keluhan && (
        <div className="flex gap-1 border-b border-gray-100 dark:border-gray-700 pb-4">
          <div className="text-xs text-gray-600 dark:text-gray-300">
            <h1 className="text-xs font-medium text-gray-800 dark:text-gray-100 mb-1">Deskripsi Keluhan : </h1>
            <p className="first-letter:uppercase">
              {item.deskripsi_keluhan}
            </p>
          </div>
        </div>
      )}

      {/* ── Rekomendasi APSM ──────────────────────────────── */}
      {(item.rekomendasi_penanganan_apsm || item.rekomendasi_kompensasi_apsm
        || item.catatan_apsm || item.persentase_disetujui_apsm != null) && (
          <div className=" border-gray-100 dark:border-gray-700 space-y-1.5">
            <p className="text-xs font-semibold text-gray-400 dark:text-gray-500 uppercase tracking-wide">
              Rekomendasi APSM
            </p>
            {item.rekomendasi_penanganan_apsm && (
              <div className="flex items-center gap-2 text-xs">
                <span className="text-gray-500 dark:text-gray-400 w-28 shrink-0">Penanganan fisik</span>
                <span className="font-medium text-gray-800 dark:text-gray-100">
                  {REKOMENDASI_PENANGANAN_LABEL[item.rekomendasi_penanganan_apsm]
                    ?? item.rekomendasi_penanganan_apsm}
                </span>
              </div>
            )}
            {item.rekomendasi_kompensasi_apsm && (
              <div className="flex items-center gap-2 text-xs">
                <span className="text-gray-500 dark:text-gray-400 w-28 shrink-0">Kompensasi</span>
                <span className="font-medium text-gray-800 dark:text-gray-100">
                  {REKOMENDASI_KOMPENSASI_LABEL[item.rekomendasi_kompensasi_apsm]
                    ?? item.rekomendasi_kompensasi_apsm}
                </span>
              </div>
            )}
            {item.persentase_disetujui_apsm != null && (
              <div className="flex items-center gap-2 text-xs">
                <span className="text-gray-500 dark:text-gray-400 w-28 shrink-0">% Disetujui</span>
                <span className="font-medium text-gray-800 dark:text-gray-100">{item.persentase_disetujui_apsm}%</span>
              </div>
            )}
            {item.catatan_apsm && (
              <p className="text-xs text-gray-500 dark:text-gray-400 bg-gray-50 dark:bg-gray-700/50 rounded-sm px-2 py-1 mt-1">
                {item.catatan_apsm}
              </p>
            )}
          </div>
        )}

      {/* ── Rekomendasi Admin HO ──────────────────────────── */}
      {(item.rekomendasi_penanganan_admin_ho || item.rekomendasi_kompensasi_admin_ho
        || item.catatan_admin_ho || item.persentase_disetujui_admin_ho != null) && (
          <div className="mt-3 pt-3 border-t border-gray-100 dark:border-gray-700 space-y-1.5">
            <p className="text-xs font-semibold text-gray-400 dark:text-gray-500 uppercase tracking-wide">
              Rekomendasi Admin HO
            </p>
            {item.rekomendasi_penanganan_admin_ho && (
              <div className="flex items-center gap-2 text-xs">
                <span className="text-gray-500 dark:text-gray-400 w-28 shrink-0">Penanganan fisik</span>
                <span className="font-medium text-gray-800 dark:text-gray-100">
                  {REKOMENDASI_PENANGANAN_LABEL[item.rekomendasi_penanganan_admin_ho]
                    ?? item.rekomendasi_penanganan_admin_ho}
                </span>
              </div>
            )}
            {item.rekomendasi_kompensasi_admin_ho && (
              <div className="flex items-center gap-2 text-xs">
                <span className="text-gray-500 dark:text-gray-400 w-28 shrink-0">Kompensasi</span>
                <span className="font-medium text-gray-800 dark:text-gray-100">
                  {REKOMENDASI_KOMPENSASI_LABEL[item.rekomendasi_kompensasi_admin_ho]
                    ?? item.rekomendasi_kompensasi_admin_ho}
                </span>
              </div>
            )}
            {item.persentase_disetujui_admin_ho != null && (
              <div className="flex items-center gap-2 text-xs">
                <span className="text-gray-500 dark:text-gray-400 w-28 shrink-0">% Disetujui</span>
                <span className="font-medium text-gray-800 dark:text-gray-100">{item.persentase_disetujui_admin_ho}%</span>
              </div>
            )}
            {item.catatan_admin_ho && (
              <p className="text-xs text-gray-500 dark:text-gray-400 bg-gray-50 dark:bg-gray-700/50 rounded-sm px-2 py-1 mt-1">
                {item.catatan_admin_ho}
              </p>
            )}
          </div>
        )}

      {/* ── Lampiran foto dari pengaju ───────────────────── */}
      {attachments.length > 0 && (
        <div className="mt-3 pt-3 border-t border-gray-100 dark:border-gray-700 space-y-1.5">
          <p className="text-xs font-semibold text-gray-400 dark:text-gray-500 uppercase tracking-wide">
            Lampiran Foto Keluhan
          </p>
          <AttachmentGrid attachments={attachments} cols={3} />
        </div>
      )}

      {/* ── Hasil QC ─────────────────────────────────────── */}
      {(item.persentase_disetujui_qc != null || item.catatan_qc || item.alasan_penolakan) && (
        <div className="mt-3 pt-3 border-t border-gray-100 dark:border-gray-700 space-y-1.5">
          <p className="text-xs font-semibold text-gray-400 dark:text-gray-500 uppercase tracking-wide">
            Hasil Investigasi QC
          </p>
          {/* rekomendasi QC, bukan keputusan akhir */}
          {item.persentase_disetujui_qc != null && (
            <div className="flex items-center gap-2 text-xs">
              <span className="text-gray-500 dark:text-gray-400 w-28 shrink-0">% Rekomendasi QC</span>
              <span className="font-medium text-gray-800 dark:text-gray-100">{item.persentase_disetujui_qc}%</span>
            </div>
          )}
          {item.alasan_penolakan && (
            <p className="text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-900/20 rounded-sm px-2 py-1">
              {item.status_item === 'ditolak' && 'Ditolak QC: '}{item.alasan_penolakan}
            </p>
          )}
          {item.catatan_qc && (
            <p className="text-xs text-gray-500 dark:text-gray-400 bg-gray-50 dark:bg-gray-700/50 rounded-sm px-2 py-1">
              {item.catatan_qc}
            </p>
          )}
        </div>
      )}

      {item.status_item === 'ditolak' && item.alasan_penolakan && (
        <p className="text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-900/20 rounded-sm px-2 py-1.5">
          Ditolak QC: {item.alasan_penolakan}
        </p>
      )}
    </div>
  )
}

export default FkpItemCard