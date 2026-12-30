
import { useNavigate } from 'react-router-dom'
import {
  CheckCircle2, Loader2, Send, AlertTriangle, XCircle, Edit2,
  Package, Truck, Banknote, FileText, FlaskConical,
} from 'lucide-react'
import { useKodeRole } from '@/store/authStore'
import { formatDateTime } from '@/lib/utils'
import { BATAS_QTY_DIREKTUR } from '@/lib/fkpUtils'
import { TIPE_RESOLUSI_LABEL } from '@/types'
import type { FkpDetail, TipeResolusi } from '@/types'
import { BeritaAcaraCard } from './BeritaAcaraCard'
import { InvoiceInfo } from './FkpResolusiSection'
import type { FkpFlags, OnOpen } from './fkpDetailRules'

// Kartu Aksi: HANYA memilih tombol. Tidak memanggil API — klik memanggil onOpen(modal),
// pemanggilan API ada di dialog (kecuali submit pcs tanpa dialog, lewat onSubmitClick).
export function FkpActionCard({
  fkp, flags, onOpen, onSubmitClick, isSubmitting,
}: {
  fkp: FkpDetail
  flags: FkpFlags
  onOpen: OnOpen
  onSubmitClick: () => void
  isSubmitting: boolean
}) {
  const navigate = useNavigate()
  const kodeRole = useKodeRole()
  const {
    canEdit, campurKemasan, totalQtyKlaim, jalurRsm, tipeResolusiAktif, hasResolusi,
    canCreateResolusi, canEditResolusi, bisaBukaLabQc, bisaQcCatatanParalel,
    butuhBaPemusnahan, rekeningTerisi, invoiceDoc, bisaBuatSj, bisaKelolaInvoice,
    itemsDiterima, semuaQtyDisetujuiTerisi, qtyTerkunci, hasAnyAction,
  } = flags

  if (!hasAnyAction) return null

  return (
    <div className="card">
      <div className="card-header"><h2 className="font-semibold">Aksi</h2></div>
      <div className="card-body space-y-2">

        {fkp.status === 'submitted' && kodeRole === 'apsm' && (
          <>
            <button className="btn-primary w-full" onClick={() => onOpen('apsm_review')}>
              Review & Teruskan ke Admin HO
            </button>
            <button className="btn-outline w-full" onClick={() => onOpen('revision')}>
              <AlertTriangle className="w-4 h-4" /> Minta Revisi
            </button>
          </>
        )}

        {fkp.status === 'apsm_reviewed' && kodeRole === 'admin_ho' && (
          <>
            {jalurRsm ? (
              <>
                {!hasResolusi && (
                  <>
                    <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-700">
                      Total klaim {totalQtyKlaim} (≤ {BATAS_QTY_DIREKTUR}). Buat resolusi
                      terlebih dahulu sebelum meneruskan ke RSM.
                    </div>
                    <button className="btn-primary w-full" onClick={() => onOpen('buat_resolusi')}>
                      <FileText className="w-4 h-4" /> Buat Resolusi
                    </button>
                  </>
                )}
                {hasResolusi && canEditResolusi && (
                  <button className="btn-outline w-full" onClick={() => onOpen('buat_resolusi')}>
                    <Edit2 className="w-4 h-4" /> Edit Resolusi
                  </button>
                )}
              </>
            ) : (
              <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg text-xs text-blue-700">
                Total klaim {totalQtyKlaim} (&gt; {BATAS_QTY_DIREKTUR}). FKP diteruskan ke RSM untuk
                persetujuan investigasi. Resolusi dibuat setelah investigasi QC selesai.
              </div>
            )}
            <button
              className="btn-primary w-full"
              disabled={jalurRsm && !hasResolusi}
              title={jalurRsm && !hasResolusi ? 'Buat resolusi terlebih dahulu' : undefined}
              onClick={() => onOpen('admin_ho_review')}
            >
              Teruskan ke RSM
            </button>
            <button className="btn-outline w-full" onClick={() => onOpen('revision')}>
              <AlertTriangle className="w-4 h-4" /> Minta Revisi ke APSM
            </button>
            <button className="btn-danger w-full" onClick={() => onOpen('reject')}>
              <XCircle className="w-4 h-4" /> Tolak FKP
            </button>
          </>
        )}

        {fkp.status === 'rsm_approval_investigasi' && kodeRole === 'rsm' && (
          <>
            <button className="btn-primary w-full flex flex-col" onClick={() => onOpen('rsm_investigasi_ok')}>
              <span className="flex items-center gap-1 justify-center">
                Setujui Pengajuan
              </span>
              <span className="text-xs text-gray-200">(Mulai Investigasi QC)</span>
            </button>
            <button className="btn-outline w-full" onClick={() => onOpen('revision')}>
              <AlertTriangle className="w-4 h-4" /> Kembalikan ke APSM
            </button>
            <button className="btn-danger w-full" onClick={() => onOpen('rsm_investigasi_tolak')}>
              <XCircle className="w-4 h-4" /> Tolak FKP
            </button>
          </>
        )}

        {fkp.status === 'rsm_approval_final' && kodeRole === 'admin_ho' && canCreateResolusi && (
          <>
            <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-700">
              Resolusi belum dibuat. RSM tidak bisa menyetujui sebelum resolusi ada.
            </div>
            <button className="btn-primary w-full" onClick={() => onOpen('buat_resolusi')}>
              <FileText className="w-4 h-4" /> Buat Resolusi
            </button>
          </>
        )}

        {fkp.status === 'rsm_approval_final' && kodeRole === 'rsm' && (
          <>
            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-700">
              Total klaim {totalQtyKlaim} zak/ball/karton (≤ {BATAS_QTY_DIREKTUR}). Silakan approve untuk persetujuan penggantian barang FKP.
            </div>
            <button
              className="btn-primary w-full"
              disabled={!hasResolusi}
              title={!hasResolusi ? 'Resolusi belum dibuat Admin HO' : undefined}
              onClick={() => onOpen('rsm_final_ok')}
            >
              Setujui — Terima FKP
            </button>
            <button className="btn-outline w-full" onClick={() => onOpen('revision')}>
              <AlertTriangle className="w-4 h-4" /> Kembalikan ke APSM
            </button>
            <button className="btn-danger w-full" onClick={() => onOpen('rsm_final_tolak')}>
              <XCircle className="w-4 h-4" /> Tolak FKP
            </button>
          </>
        )}

        {bisaBukaLabQc && (
          <button
            className="btn-outline w-full"
            onClick={() => navigate(`/investigasi-qc/${fkp.id}`)}
          >
            <FlaskConical className="w-4 h-4" /> Kunjungi Lab Pemeriksaan QC
          </button>
        )}

        {fkp.status === 'in_investigation' && kodeRole === 'qc' && (
          <button className="btn-primary w-full" onClick={() => onOpen('qc_investigasi')}>
            <CheckCircle2 className="w-4 h-4" /> Selesaikan Investigasi
          </button>
        )}

        {bisaQcCatatanParalel && (
          <button className="btn-outline w-full" onClick={() => onOpen('qc_catatan_paralel')}>
            <FileText className="w-4 h-4" /> Catat Hasil Investigasi (Paralel)
          </button>
        )}

        {fkp.status === 'investigated' && kodeRole === 'admin_ho' && (
          <>
            {canCreateResolusi && (
              <>
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-700">
                  Buat resolusi terlebih dahulu sebelum mengajukan ke RSM.
                </div>
                <button className="btn-primary w-full" onClick={() => onOpen('buat_resolusi')}>
                  <FileText className="w-4 h-4" /> Buat Resolusi
                </button>
              </>
            )}
            {hasResolusi && (
              <>
                <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-700">
                  Resolusi sudah dibuat. Ajukan ke RSM untuk persetujuan.
                </div>
                {canEditResolusi && (
                  <button className="btn-outline w-full" onClick={() => onOpen('buat_resolusi')}>
                    <Edit2 className="w-4 h-4" /> Edit Resolusi
                  </button>
                )}
                <button className="btn-primary w-full" onClick={() => onOpen('request_resolusi_approval')}>
                  Ajukan Resolusi ke RSM
                </button>
                <button className="btn-danger w-full" onClick={() => onOpen('reject')}>
                  <XCircle className="w-4 h-4" /> Tolak FKP
                </button>
              </>
            )}
          </>
        )}

        {fkp.status === 'rsm_approval_resolusi' && kodeRole === 'rsm' && (
          <>
            <div className="p-3 rounded-lg text-xs border bg-amber-50 border-amber-200 text-amber-700">
              Total klaim {totalQtyKlaim} zak/ball/karton (&gt; {BATAS_QTY_DIREKTUR}) — setelah ini
              FKP menunggu persetujuan Direktur.
            </div>
            <button className="btn-primary w-full" onClick={() => onOpen('rsm_resolusi_ok')}>
              Setujui Resolusi → Ke Direktur
            </button>
            <button className="btn-outline w-full" onClick={() => onOpen('revision')}>
              <AlertTriangle className="w-4 h-4" /> Kembalikan — Minta Perbaikan Resolusi
            </button>
            <button className="btn-danger w-full" onClick={() => onOpen('rsm_resolusi_tolak')}>
              <XCircle className="w-4 h-4" /> Tolak FKP
            </button>
          </>
        )}

        {fkp.status === 'direktur_approval' && kodeRole === 'direktur' && (
          <>
            <button className="btn-primary w-full" onClick={() => onOpen('direktur_ok')}>
              <CheckCircle2 className="w-4 h-4" /> Setujui FKP
            </button>
            <button className="btn-danger w-full" onClick={() => onOpen('direktur_tolak')}>
              <XCircle className="w-4 h-4" /> Tolak FKP
            </button>
          </>
        )}

        {fkp.status === 'accepted' && (
          <>
            <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg text-xs text-blue-700">
              FKP {fkp.approved_by_direktur ? 'disetujui Direktur' : 'disetujui MSM'} — resolusi: {hasResolusi ? (TIPE_RESOLUSI_LABEL[tipeResolusiAktif as TipeResolusi] ?? '-') : 'Belum dibuat'}
            </div>

            {/* tukar_barang — alur handoff: Admin HO isi qty →
                Teruskan ke Warehouse (qty terkunci) → Warehouse buat SJ */}
            {tipeResolusiAktif === 'tukar_barang' && ['admin_ho', 'superadmin'].includes(kodeRole) &&
              (qtyTerkunci || !semuaQtyDisetujuiTerisi) && (
                <button className="btn-outline w-full" onClick={() => onOpen('buat_resolusi')}>
                  <Package className="w-4 h-4" />
                  {qtyTerkunci ? 'Lihat Qty Disetujui' : 'Lengkapi Qty Disetujui'}
                </button>
              )}

            {tipeResolusiAktif === 'tukar_barang' &&
              ['admin_ho', 'superadmin'].includes(kodeRole) &&
              !qtyTerkunci && (
                <button
                  className="btn-primary w-full"
                  disabled={!semuaQtyDisetujuiTerisi}
                  title={
                    itemsDiterima.length === 0
                      ? 'Belum ada item berstatus "diterima" yang bisa dikirim'
                      : !semuaQtyDisetujuiTerisi
                        ? 'Lengkapi qty disetujui semua item terlebih dahulu'
                        : undefined
                  }
                  onClick={() => onOpen('teruskan_warehouse')}
                >
                  <Send className="w-4 h-4" /> Teruskan ke Warehouse
                </button>
              )}

            {tipeResolusiAktif === 'tukar_barang' && !qtyTerkunci &&
              !['admin_ho', 'superadmin'].includes(kodeRole) && (
                <div className="text-xs text-slate-500">Menunggu Admin HO meneruskan ke Warehouse.</div>
              )}

            {tipeResolusiAktif === 'tukar_barang' && qtyTerkunci && (
              <div className="text-xs text-green-700">
                Sudah diteruskan ke Warehouse
                {fkp.resolution?.tanggal_diteruskan_ke_warehouse &&
                  ` (${formatDateTime(fkp.resolution.tanggal_diteruskan_ke_warehouse)})`}
              </div>
            )}

            {/* Surat Jalan: warehouse-only, setelah diteruskan Admin HO. */}
            {tipeResolusiAktif === 'tukar_barang' && qtyTerkunci && bisaBuatSj && (
              <button className="btn-primary w-full" onClick={() => onOpen('lengkapi_qty_sj')}>
                <Truck className="w-4 h-4" /> Buat Surat Jalan
              </button>
            )}

            {tipeResolusiAktif === 'tukar_barang' && qtyTerkunci && !bisaBuatSj && (
              <div className="text-xs text-slate-500">Menunggu Warehouse membuat Surat Jalan.</div>
            )}

            {/* potong_tagihan: detail rekening (Admin HO) → terbitkan invoice (Finance/Admin HO).
                Menerbitkan invoice yang men-trigger accepted → in_process. */}
            {tipeResolusiAktif === 'potong_tagihan' && !invoiceDoc && (
              <>
                {['admin_ho', 'superadmin'].includes(kodeRole) && (
                  <button className="btn-outline w-full" onClick={() => onOpen('lengkapi_rekening')}>
                    <Banknote className="w-4 h-4" />
                    {rekeningTerisi ? 'Ubah Detail Rekening' : 'Lengkapi Detail Rekening'}
                  </button>
                )}
                {bisaKelolaInvoice && (
                  <button
                    className="btn-primary w-full"
                    disabled={!rekeningTerisi}
                    title={!rekeningTerisi ? 'Detail rekening belum lengkap' : undefined}
                    onClick={() => onOpen('terbitkan_invoice')}
                  >
                    <FileText className="w-4 h-4" /> Terbitkan Invoice
                  </button>
                )}
                {!rekeningTerisi && (
                  <div className="text-xs text-slate-500">Menunggu Admin HO melengkapi detail rekening.</div>
                )}
              </>
            )}

            {/* potong_tagihan: info invoice yang sudah diterbitkan */}
            {tipeResolusiAktif === 'potong_tagihan' && invoiceDoc && (
              <InvoiceInfo fkp={fkp} flags={flags} />
            )}

            {/* Berita Acara Pemusnahan — 2 tahap: draft lalu upload TTD */}
            {fkp.resolution?.metode_penanganan_fisik === 'dimusnahkan' && (
              <BeritaAcaraCard fkp={fkp} flags={flags} onOpen={onOpen} />
            )}
          </>
        )}

        {fkp.status === 'in_process' && (
          <>
            {/* {butuhBaPemusnahan && (
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-700">
                Barang ditandai "Dimusnahkan" — upload dokumen "Berita Acara
                Pemusnahan & Tukar Barang" kapan saja sebelum FKP ini ditutup.
              </div>
            )} */}

            {/* tukar_barang: kelola Surat Jalan yang sudah ada — lihat kartu "Surat Jalan" di kolom utama */}
            {tipeResolusiAktif === 'tukar_barang' && (
              <div className="text-xs text-slate-500">Kelola status Surat Jalan di kartu "Surat Jalan (Barang Pengganti)" di bawah.</div>
            )}

            {/* potong_tagihan: konfirmasi pembayaran sudah ditransfer */}
            {tipeResolusiAktif === 'potong_tagihan' && !fkp.resolution?.diproses_finance && bisaKelolaInvoice && (
              <button className="btn-primary w-full" onClick={() => onOpen('proses_finance')}>
                <Banknote className="w-4 h-4" /> Konfirmasi Pembayaran Ditransfer
              </button>
            )}
            {tipeResolusiAktif === 'potong_tagihan' && fkp.resolution?.diproses_finance && (
              <div className="text-xs text-green-700">Pembayaran sudah dikonfirmasi ditransfer.</div>
            )}
            {butuhBaPemusnahan && (
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-700">
                Barang ditandai "Dimusnahkan" — upload dokumen Berita
                Acara bertanda tangan (lihat kartu di bawah) sebelum FKP
                ini bisa ditutup.
              </div>
            )}
            {fkp.resolution?.metode_penanganan_fisik === 'dimusnahkan' && (
              <BeritaAcaraCard fkp={fkp} flags={flags} onOpen={onOpen} />
            )}
            {(kodeRole === 'admin_ho' || kodeRole === 'superadmin') && (
              <button
                className="btn-outline w-full"
                onClick={() => onOpen('close')}
                disabled={butuhBaPemusnahan}
                title={butuhBaPemusnahan ? 'Upload BA bertanda tangan dulu sebelum menutup FKP' : undefined}
              >
                <CheckCircle2 className="w-4 h-4" /> Tutup FKP (Selesai)
              </button>
            )}
          </>
        )}

        {canEdit && (
          <>
            {campurKemasan && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 space-y-1">
                <p>{campurKemasan.pesan}</p>
                <p><b>Item pcs:</b> {campurKemasan.itemPcs.join(', ')}</p>
                <p><b>Item zak/ball/karton:</b> {campurKemasan.itemNon.join(', ')}</p>
              </div>
            )}
            <button
              onClick={onSubmitClick}
              disabled={isSubmitting || !!campurKemasan}
              title={campurKemasan ? 'Pisahkan item pcs dan zak/ball/karton ke FKP berbeda' : undefined}
              className="btn-primary w-full"
            >
              {isSubmitting
                ? <><Loader2 className="w-4 h-4 animate-spin" /> Memproses...</>
                : <><Send className="w-4 h-4" /> Submit FKP</>}
            </button>
            <button onClick={() => navigate(`/fkp/${fkp.id}/edit`)} className="btn-outline w-full">
              <Edit2 className="w-4 h-4" /> Edit FKP
            </button>
          </>
        )}

        {['rejected', 'closed'].includes(fkp.status) && (
          <p className="text-sm text-gray-400 text-center py-2">
            FKP sudah {fkp.status === 'closed' ? 'ditutup' : 'ditolak'}.
          </p>
        )}
      </div>
    </div>
  )
}
