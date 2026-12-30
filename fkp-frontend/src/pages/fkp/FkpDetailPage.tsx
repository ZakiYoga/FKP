import { useParams, useNavigate } from 'react-router-dom'
import {
  ArrowLeft, FileText, CheckCircle2, AlertTriangle, XCircle, Plus,
  Package, Paperclip, Building2,
} from 'lucide-react'
import { useState } from 'react'
import { useFkpDetail, useSubmitFkp, useProducts } from '@/hooks/useFkp'
import { StatusBadge } from '@/components/ui/Badge'
import { PageLoader } from '@/components/ui/Spinner'
import PageHeader from '@/components/ui/PageHeader'
import { formatDateTime } from '@/lib/utils'
import { useAuthStore, useKodeRole } from '@/store/authStore'
import { FKP_STATUS_LABEL, JALUR_LABEL } from '@/types'
import type { FkpStatusKey } from '@/types'
import InfoRow from '@/components/fkp/InfoRow'
import CatatanItem from '@/components/fkp/FkpItemCatatan'
import FkpItemCard from '@/components/fkp/FkpItemCard'
import { SampleShipmentSection } from '@/components/SampleShipmentSection'
import { useCanWriteFkp } from '@/hooks/useCanWriteFkp'
import { AuthenticatedImage } from '@/components/AuthenticatedImage'
import { openAuthenticatedFile } from '@/hooks/useAuthenticatedImage'
import { PcsActionPanel } from '@/components/fkp-pcs/PcsActionPanel'
import { kelompokFkp } from '@/lib/kemasan'
import { hitungFlags, type ModalTipe } from './detail/fkpDetailRules'
import { QrTriggerCard, QrCodeModal } from './detail/FkpQrCard'
import { FkpActionCard } from './detail/FkpActionCard'
import { FkpResolusiSection } from './detail/FkpResolusiSection'
import { ApprovalDialogs } from './detail/dialogs/ApprovalDialogs'
import { InvestigasiResolusiDialogs } from './detail/dialogs/InvestigasiResolusiDialogs'
import { FulfillmentDialogs } from './detail/dialogs/FulfillmentDialogs'

export function FkpDetailPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const kodeRole = useKodeRole()
  const token = useAuthStore((s) => s.token)

  const { data: fkp, isLoading, isError } = useFkpDetail(id)
  const { data: products = [] } = useProducts()
  const canWrite = useCanWriteFkp(fkp)
  const { mutate: submit, isPending: isSubmitting } = useSubmitFkp(id ?? '')

  // Halaman hanya tahu dialog mana yang terbuka; state form ada di dialog masing-masing.
  const [modal, setModal] = useState<ModalTipe | null>(null)
  const [sjId, setSjId] = useState<string | null>(null)
  const closeModal = () => setModal(null)
  const openModal = (tipe: ModalTipe, payload?: { sjId?: string }) => {
    setSjId(payload?.sjId ?? null)
    setModal(tipe)
  }

  // ── Guard ─────────────────────────────────────────────────────────────────
  if (isLoading) return <PageLoader />
  if (isError || !fkp) return (
    <div className="card card-body text-center py-12">
      <p className="text-red-500 font-medium">FKP tidak ditemukan.</p>
      <button onClick={() => navigate('/fkp')} className="btn-outline mt-4 mx-auto">
        <ArrowLeft className="w-4 h-4" /> Kembali
      </button>
    </div>
  )

  const flags = hitungFlags({ fkp, kodeRole, products, canWrite })
  const { isPcs, alasanTolakPcs } = flags

  // `?? []`: area_info/provinsi bisa tidak ada di response.
  const provinsiText = (fkp.area_info?.provinsi ?? [])
    .map((p) => p.nama_provinsi)
    .join(', ')

  // FKP jalur pcs tidak memakai tanda tangan: kirim langsung tanpa body. Selain itu buka
  // dialog ttd + password. (Backend yang menentukan; ini hanya agar pengguna tidak
  // diminta ttd yang pasti diabaikan.)
  const handleSubmitClick = () => {
    const pcs = fkp.jalur === 'pcs' || kelompokFkp(fkp.items) === 'pcs'
    if (pcs) submit()
    else openModal('submit')
  }

  const lampiranLepas = fkp.attachments.filter(
    (a) => !a.fkp_item_id && !a.sample_shipment_id && a.tipe_dokumen !== 'invoice_penjualan',
  )
  const dialogProps = { fkp, modal, onClose: closeModal, flags, products, sjId }

  return (
    <div className="mx-auto space-y-6 animate-fade-in">

      {/* ── Header ──────────────────────────────────────────────────────── */}
      <PageHeader
        title="Detail FKP"
        description={<span className="font-mono text-xs">{fkp.nomor_fkp}</span>}
        backButton={
          <button
            onClick={() => (window.history.length > 1 ? navigate(-1) : navigate('/fkp'))}
            className="btn-ghost btn-sm p-2 shrink-0"
            aria-label="Kembali"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
        }
        actions={
          <StatusBadge
            classname="flex w-fit flex-wrap rounded-md"
            status={fkp.status}
            jalur={fkp.jalur}
            pcsTahap={fkp.pcs_tahap}
          />
        }
      />

      {/* ── Banner need_revision ─────────────────────────────────────────── */}
      {fkp.status === 'need_revision' && (
        <div className="flex items-start gap-3 p-4 bg-red-50 border border-red-200 rounded-xl">
          <AlertTriangle className="w-5 h-5 text-red-500 shrink-0 mt-0.5" />
          <div>
            <p className="text-sm font-semibold text-red-800">FKP Perlu Diperbaiki</p>
            <p className="text-sm text-red-700 mt-0.5">Periksa catatan, perbaiki data/item, lalu submit kembali.</p>
          </div>
        </div>
      )}

      {/* ── Jalur pcs: ditolak APSM ───────────────────────────────────────── */}
      {isPcs && fkp.status === 'rejected' && (
        <div className="flex items-start gap-3 p-4 bg-red-50 border border-red-200 rounded-xl">
          <XCircle className="w-5 h-5 text-red-500 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="text-sm font-semibold text-red-800">FKP Ditolak oleh APSM</p>
            {alasanTolakPcs && <p className="text-sm text-red-700">Alasan: {alasanTolakPcs}</p>}
            <p className="text-sm text-red-700">
              FKP yang ditolak tidak dapat direvisi. Silakan buat FKP baru.
            </p>
            {['distributor', 'outlet', 'sc_spv'].includes(kodeRole) && (
              <button onClick={() => navigate('/fkp/baru')} className="btn-outline btn-sm mt-2">
                <Plus className="w-3.5 h-3.5" /> Buat FKP Baru
              </button>
            )}
          </div>
        </div>
      )}

      {/* ── Jalur pcs: selesai ────────────────────────────────────────────── */}
      {isPcs && fkp.status === 'closed' && (
        <div className="flex items-start gap-3 p-4 bg-emerald-50 border border-emerald-200 rounded-xl">
          <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
          <p className="text-sm text-emerald-800">
            Barang keluhan telah diganti oleh APSM
            {fkp.pcs_selesai_at && <> pada {formatDateTime(fkp.pcs_selesai_at)}</>}.
          </p>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">

        {/* ── Kiri ──────────────────────────────────────────────────────── */}
        <div className="lg:col-span-3 space-y-5 order-2 lg:order-1">
          <div className="card">
            <div className="card-header">
              <h2 className="font-semibold flex items-center gap-2">
                <Building2 className="w-4 h-4 text-secondary-700" /> Asal Pengajuan
              </h2>
            </div>
            <div className="card-body">
              <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm">
                {fkp.outlet_info && (
                  <>
                    <InfoRow label="Kode Outlet" value={fkp.outlet_info.kode_outlet ?? '-'} mono />
                    <InfoRow label="Outlet" value={fkp.outlet_info.nama_toko} />
                  </>
                )}
                {fkp.distributor_info && (
                  <>
                    <InfoRow label="Kode Distributor" value={fkp.distributor_info.kode_distributor ?? '-'} mono />
                    <InfoRow label="Distributor" value={fkp.distributor_info.nama_perusahaan} />
                  </>
                )}
                {fkp.area_info && (
                  <>
                    <InfoRow label="Kode Area" value={fkp.area_info.kode_area} mono />
                    {provinsiText && <InfoRow label="Provinsi" value={provinsiText} />}
                    <InfoRow label="Area" value={fkp.area_info.nama_area} />
                  </>
                )}
              </dl>
            </div>
          </div>

          {/* Info FKP */}
          <div className="card">
            <div className="card-header">
              <h2 className="font-semibold flex items-center gap-2">
                <FileText className="w-4 h-4 text-secondary-700" /> Info FKP
              </h2>
            </div>
            <div className="card-body space-y-4">
              <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm">
                <InfoRow label="Nomor FKP" value={fkp.nomor_fkp} mono />
                {fkp.jalur && <InfoRow label="Jalur" value={JALUR_LABEL[fkp.jalur]} />}
                {fkp.tanggal_pengajuan && <InfoRow label="Tgl Pengajuan" value={formatDateTime(fkp.tanggal_pengajuan)} />}
                {fkp.tanggal_selesai && <InfoRow label="Tgl Selesai" value={formatDateTime(fkp.tanggal_selesai)} />}
                {fkp.masa_penyelesaian_label && (
                  <InfoRow label="Masa Penyelesaian" value={fkp.masa_penyelesaian_label} />
                )}
              </dl>
              {fkp.catatan_distributor && (
                <div className="border-t border-gray-50">
                  <p className="text-xs font-medium text-gray-500 mb-1">Catatan Outlet/Distributor/SC/SPV</p>
                  <p className="text-sm text-gray-800 whitespace-pre-wrap">{fkp.catatan_distributor}</p>
                </div>
              )}
            </div>
          </div>

          {/* Items */}
          <div className="card">
            <div className="card-header">
              <div className="flex items-center justify-between">
                <h2 className="font-semibold flex items-center gap-2">
                  <Package className="w-4 h-4 text-secondary-700" /> Item Produk ({fkp.items.length})
                </h2>
              </div>
            </div>
            <div className="card-body space-y-4">
              {fkp.items.length === 0
                ? <p className="text-sm text-gray-400 text-center py-4">Belum ada item.</p>
                : fkp.items.map((item, idx) => (
                  <FkpItemCard
                    key={item.id} item={item} idx={idx} products={products}
                    attachments={fkp.attachments.filter((a) => a.fkp_item_id === item.id)}
                  />
                ))}
            </div>
          </div>

          {/* Sample Shipment — pengiriman sample fisik ke QC pusat. Selalu ditampilkan
              kecuali FKP masih draft (guard backend §4.3). */}
          {fkp.status !== 'draft' && !isPcs && (
            <SampleShipmentSection
              fkpId={fkp.id}
              fkpItems={fkp.items}
              fkpStatus={fkp.status}
              attachments={fkp.attachments}
            />
          )}

          {/* Catatan proses */}
          {(fkp.catatan_sc_spv || fkp.catatan_apsm || fkp.catatan_admin ||
            fkp.catatan_qc || fkp.catatan_rsm_investigasi ||
            fkp.catatan_rsm_resolusi || fkp.catatan_direktur) && (
              <div className="card">
                <div className="card-header"><h2 className="font-semibold text-gray-900">Catatan Proses</h2></div>
                <div className="card-body space-y-3">
                  <CatatanItem label="SC / SPV" value={fkp.catatan_sc_spv} />
                  <CatatanItem label="APSM" value={fkp.catatan_apsm} />
                  <CatatanItem label="Admin HO" value={fkp.catatan_admin} />
                  <CatatanItem label="QC" value={fkp.catatan_qc} />
                  <CatatanItem label="RSM (Investigasi)" value={fkp.catatan_rsm_investigasi} />
                  <CatatanItem label="RSM (Resolusi)" value={fkp.catatan_rsm_resolusi} />
                  <CatatanItem label="Direktur" value={fkp.catatan_direktur} />
                </div>
              </div>
            )}

          {/* Resolusi + daftar Surat Jalan */}
          <FkpResolusiSection fkp={fkp} flags={flags} onOpen={openModal} />

          {/* Lampiran di luar item dan sample */}
          {lampiranLepas.length > 0 && (
            <div className="card">
              <div className="card-header">
                <h2 className="font-semibold flex items-center gap-2">
                  <Paperclip className="w-4 h-4 text-secondary-700" />
                  Dokumen / Foto Lampiran ({lampiranLepas.length})
                </h2>
              </div>
              <div className="card-body">
                <div className="grid grid-cols-3 sm:grid-cols-4 gap-3">
                  {lampiranLepas.map((att) => (
                    <button
                      key={att.id}
                      type="button"
                      onClick={() => openAuthenticatedFile(att.url, token)}
                      className="aspect-square block"
                    >
                      <AuthenticatedImage
                        src={att.url}
                        alt={att.nama_file}
                        className="w-full h-full object-cover rounded-lg border border-gray-200 hover:opacity-90 transition-opacity"
                      />
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* ── Kanan: Aksi + QR + Riwayat ───────────────────────────────── */}
        <div className="grid-col-span-1 space-y-5 order-1 lg:order-2">

          {/* Jalur pcs: panel tunggal. Role non-APSM melihatnya read-only. */}
          {isPcs
            ? <PcsActionPanel fkp={fkp} />
            : (
              <FkpActionCard
                fkp={fkp}
                flags={flags}
                onOpen={openModal}
                onSubmitClick={handleSubmitClick}
                isSubmitting={isSubmitting}
              />
            )}

          <QrTriggerCard
            fkpId={fkp.id}
            nomorFkp={fkp.nomor_fkp}
            onClick={() => openModal('qr_code')}
          />

          {/* Riwayat Status */}
          <div className="card">
            <div className="card-header">
              <h2 className="font-semibold flex items-center gap-2">
                Riwayat Status
              </h2>
            </div>
            <div className="card-body">
              {fkp.status_logs.length === 0
                ? (
                  <p className="py-4 text-center text-sm text-gray-400 dark:text-gray-500">
                    Belum ada riwayat.
                  </p>
                )
                : (
                  <ol className="relative ml-2 space-y-4 border-l border-gray-100 dark:border-gray-700/50">
                    {[...fkp.status_logs].reverse().map((log) => (
                      <li key={log.id} className="pl-4">
                        <div className="absolute -left-1.5 h-3 w-3 rounded-full border-2 border-white bg-secondary-700 dark:border-gray-800" />
                        <p className="text-xs text-gray-400 dark:text-gray-500">
                          {formatDateTime(log.changed_at)}
                        </p>
                        <p className="mt-0.5 text-sm font-medium text-gray-800 dark:text-gray-100">
                          {log.status_lama && log.status_lama !== log.status_baru && (
                            <span className="text-gray-400 dark:text-gray-500">
                              {FKP_STATUS_LABEL[log.status_lama as FkpStatusKey] ?? log.status_lama} →{' '}
                            </span>
                          )}
                          <span className="text-brand-600 dark:text-brand-400">
                            {FKP_STATUS_LABEL[log.status_baru as FkpStatusKey] ?? log.status_baru}
                          </span>
                        </p>
                        {log.catatan && (
                          <p className="mt-1 rounded-sm bg-gray-50 px-2 py-1 text-xs text-gray-500 dark:bg-gray-700/50 dark:text-gray-300">
                            {log.catatan}
                          </p>
                        )}
                      </li>
                    ))}
                  </ol>
                )
              }
            </div>
          </div>
        </div>
      </div>

      {/* ══════════════ DIALOG ═════════════════════════════════════════════ */}
      <QrCodeModal
        isOpen={modal === 'qr_code'}
        onClose={closeModal}
        fkpId={fkp.id}
        nomorFkp={fkp.nomor_fkp}
      />
      <ApprovalDialogs {...dialogProps} />
      <InvestigasiResolusiDialogs {...dialogProps} />
      <FulfillmentDialogs {...dialogProps} />
    </div>
  )
}