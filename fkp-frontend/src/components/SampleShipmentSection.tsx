import { useState } from 'react'
import {
  Plus, Truck, PackageCheck, ClipboardCheck, FlaskConical, XCircle,
  Upload, Loader2, CheckCircle2, Ban,
} from 'lucide-react'
import { notifications } from '@mantine/notifications'
import {
  useSampleList, useCreateSample, useConfirmSampleDelivery, useReceiveSample,
  useForwardSampleToQc, useStartSampleReview, useExamineSample, useCancelSample,
  useUploadSampleDocument,
} from '@/hooks/useSample'
import { useKodeRole, useCurrentUser, useAuthStore } from '@/store/authStore'
import { Modal } from '@/components/ui/Modal'
import { Input } from '@/components/ui/Input'
import { Textarea } from '@/components/ui/Textarea'
import { Select } from '@/components/ui/Select'
import { AuthenticatedImage } from '@/components/AuthenticatedImage'
import { openAuthenticatedFile } from '@/hooks/useAuthenticatedImage'
import { TIPE_DOKUMEN_SAMPLE_OPTIONS } from '@/constants/fkpAttachment'
import {
  SAMPLE_STATUS_LABEL, SAMPLE_STATUS_FLOW, SAMPLE_STATUS_TERMINAL,
} from '@/types'
import type {
  FkpItem, FkpStatusKey, FkpAttachment, SampleShipment,
} from '@/types'
import { useProducts } from '@/hooks/useMasterData'
import { useNavigate } from 'react-router-dom'
import { LAB_QC_VIEW_ROLES } from '@/constants/labQc'

interface Props {
  fkpId: string
  fkpItems: FkpItem[]
  fkpStatus: FkpStatusKey
  attachments: FkpAttachment[]
}

// FKP hanya boleh menerima sample baru sebelum investigasi selesai — persis
// ALLOWED_FKP_STATUS_FOR_SAMPLE di backend (§4.3 dokumen rencana modul).
const STATUS_BOLEH_DAFTAR_SAMPLE: FkpStatusKey[] = [
  'submitted', 'apsm_reviewed', 'rsm_approval_investigasi', 'in_investigation',
]

type SampleModalTipe = 'create' | 'receive' | 'examine' | 'cancel' | 'upload' | null

const emptyCreateForm = {
  fkp_item_id: '', ekspedisi: '', nomor_resi: '', tanggal_kirim: '', catatan_pengirim: '', qty_sample: '1',
}
const emptyReceiveForm = { nomor_tanda_terima: '', catatan_warehouse: '' }
const emptyUploadForm = { tipeDokumen: TIPE_DOKUMEN_SAMPLE_OPTIONS[0].value, keterangan: '' }

export function SampleShipmentSection({ fkpId, fkpItems, fkpStatus, attachments }: Props) {
  const navigate = useNavigate()
  const kodeRole = useKodeRole()
  const user = useCurrentUser()
  const token = useAuthStore((s) => s.token)

  const { data: samples = [], isLoading } = useSampleList(fkpId)
  const { mutateAsync: createSample, isPending: creating } = useCreateSample(fkpId)
  const { mutateAsync: confirmDelivery } = useConfirmSampleDelivery(fkpId)
  const { mutateAsync: receiveSample, isPending: receiving } = useReceiveSample(fkpId)
  const { mutateAsync: forwardToQc } = useForwardSampleToQc(fkpId)
  const { mutateAsync: startReview } = useStartSampleReview(fkpId)
  const { mutateAsync: examineSample, isPending: examining } = useExamineSample(fkpId)
  const { mutateAsync: cancelSample, isPending: cancelling } = useCancelSample(fkpId)
  const { mutateAsync: uploadDocument, isPending: uploading } = useUploadSampleDocument(fkpId)

  const [modal, setModal] = useState<SampleModalTipe>(null)
  const [activeSampleId, setActiveSampleId] = useState<string | null>(null)
  const [createForm, setCreateForm] = useState(emptyCreateForm)
  const [receiveForm, setReceiveForm] = useState(emptyReceiveForm)
  const [cancelForm, setCancelForm] = useState('')
  const [uploadForm, setUploadForm] = useState(emptyUploadForm)
  const [uploadFile, setUploadFile] = useState<File | null>(null)

  const { data: products = [] } = useProducts()
  const productNameMap = new Map(products.map((p) => [p.id, p.nama_produk]))

  const closeModal = () => { setModal(null); setActiveSampleId(null) }

  // ── Role gates — persis mapping "roles" di seeds/seed_permissions.py ──────
  // (bukan §11.2 dokumen rencana v3.0 yang sedikit berbeda — misal apsm TIDAK
  // termasuk sample.create/deliver_confirm di seed aktual, meski dokumen
  // rencana mencantumkannya. Ikuti seed aktual supaya tombol tidak menampilkan
  // aksi yang pasti akan 403.)
  const canCreate = ['outlet', 'distributor', 'sc_spv', 'superadmin'].includes(kodeRole)
    && STATUS_BOLEH_DAFTAR_SAMPLE.includes(fkpStatus)
  const canReceive = ['warehouse', 'superadmin'].includes(kodeRole)
  const canForwardQc = ['warehouse', 'superadmin'].includes(kodeRole)
  const canExamine = ['qc', 'superadmin'].includes(kodeRole)
  const canUploadDoc = ['warehouse', 'qc', 'admin_ho', 'superadmin'].includes(kodeRole)

  const canConfirmDelivery = (s: SampleShipment) =>
    kodeRole === 'superadmin' ||
    (['outlet', 'distributor', 'sc_spv'].includes(kodeRole) && s.sender_id === user?.id)

  // [CATATAN] Backend saat ini HANYA mengizinkan admin_ho/warehouse/superadmin
  // untuk cancel (permission "sample.cancel" di seed belum mencakup
  // outlet/distributor/sc_spv/apsm walau ada logic ownership-check untuk
  // mereka di sample_service.cancel_sample() — cabang itu currently tidak
  // pernah tercapai karena permission gate duluan menolak). Tombol di sini
  // sengaja mengikuti kondisi permission AKTUAL, bukan logic ownership yang
  // belum bisa dicapai, supaya tidak menampilkan tombol yang pasti 403.
  const canCancel = (s: SampleShipment) => {
    if (SAMPLE_STATUS_TERMINAL.includes(s.status)) return false
    if (['admin_ho', 'superadmin'].includes(kodeRole)) return true
    if (kodeRole === 'warehouse') return s.status === 'received_by_warehouse'
    return false
  }

  const itemName = (fkpItemId: string) => {
    const item = fkpItems.find((it) => it.id === fkpItemId)
    if (!item) return 'Produk'
    return productNameMap.get(item.product_id) ?? 'Produk'
  }

  // [FIX] Sisa kuota qty sample per item — cermin dari validasi backend
  // (create_sample_shipment): qty_sample kumulatif dari sample yang masih
  // AKTIF (bukan cancelled) untuk item yang sama tidak boleh melebihi
  // item.qty. Dipakai untuk menampilkan sisa kuota di dropdown & membatasi
  // input Qty Sample SEBELUM submit, supaya user tidak perlu gagal submit
  // dulu baru tahu batasnya (backend tetap jadi validasi otoritatif).
  const sisaKuota = (fkpItemId: string) => {
    const item = fkpItems.find((it) => it.id === fkpItemId)
    if (!item) return 0
    const terpakai = samples
      .filter((s) => s.fkp_item_id === fkpItemId && s.status !== 'cancelled')
      .reduce((total, s) => total + s.qty_sample, 0)
    return Math.max(item.qty - terpakai, 0)
  }

  const openReceiveModal = (sampleId: string) => {
    setActiveSampleId(sampleId)
    setReceiveForm(emptyReceiveForm)
    setModal('receive')
  }
  const openExamineModal = (sampleId: string) => {
    setActiveSampleId(sampleId)
    setModal('examine')
  }
  const openCancelModal = (sampleId: string) => {
    setActiveSampleId(sampleId)
    setCancelForm('')
    setModal('cancel')
  }
  const openUploadModal = (sampleId: string) => {
    setActiveSampleId(sampleId)
    setUploadForm(emptyUploadForm)
    setUploadFile(null)
    setModal('upload')
  }

  const handleCreate = async () => {
    if (
      !createForm.fkp_item_id ||
      !createForm.ekspedisi.trim() ||
      !createForm.nomor_resi.trim() ||
      !createForm.tanggal_kirim
    ) return

    // [FIX] sisaKuota() sebelumnya dihitung tapi tidak pernah benar-benar
    // dipakai untuk memvalidasi sebelum submit — akibatnya qty_sample yang
    // melebihi sisa kuota item (mis. item.qty=1, qty_sample=2) baru akan
    // ditolak backend (kalau backend-nya sudah ter-deploy dengan validasi
    // yang sama), sementara di FE tidak ada peringatan apa pun. Sekarang
    // dicek dulu di sini SEBELUM request dikirim, dengan pesan yang
    // mencerminkan validasi create_sample_shipment() di backend.
    const kuota = sisaKuota(createForm.fkp_item_id)
    const qty = Number(createForm.qty_sample)

    if (!qty || qty < 1) {
      notifications.show({ message: 'Qty sample wajib diisi minimal 1.', color: 'red' })
      return
    }
    if (kuota <= 0) {
      notifications.show({
        message: 'Item ini sudah tidak memiliki sisa kuota sample (seluruh qty sudah terpakai oleh sample aktif).',
        color: 'red',
      })
      return
    }
    if (qty > kuota) {
      notifications.show({
        message: `Qty sample (${qty}) melebihi qty item ini. Sisa produk keluhan saat ini: ${kuota}.`,
        color: 'red',
      })
      return
    }

    await createSample({
      fkp_item_id: createForm.fkp_item_id,
      ekspedisi: createForm.ekspedisi,
      nomor_resi: createForm.nomor_resi,
      tanggal_kirim: createForm.tanggal_kirim,
      catatan_pengirim: createForm.catatan_pengirim || null,
      qty_sample: qty,
    })
    setCreateForm(emptyCreateForm)
    closeModal()
  }

  const handleReceive = async () => {
    if (!activeSampleId || !receiveForm.nomor_tanda_terima.trim()) return
    await receiveSample({
      sampleId: activeSampleId,
      data: {
        nomor_tanda_terima: receiveForm.nomor_tanda_terima,
        catatan_warehouse: receiveForm.catatan_warehouse || null,
      },
    })
    closeModal()
  }

  const handleExamine = async () => {
    if (!activeSampleId) return
    await examineSample(activeSampleId)
    closeModal()
  }

  const handleCancel = async () => {
    if (!activeSampleId || !cancelForm.trim()) return
    await cancelSample({ sampleId: activeSampleId, data: { alasan_batal: cancelForm } })
    closeModal()
  }

  const handleUpload = async () => {
    if (!activeSampleId || !uploadFile) return
    await uploadDocument({
      sampleId: activeSampleId,
      file: uploadFile,
      tipeDokumen: uploadForm.tipeDokumen,
      keterangan: uploadForm.keterangan || null,
    })
    closeModal()
  }

  return (
    <div className="card">
      <div className="card-header flex items-center justify-between">
        <h2 className="font-semibold flex items-center gap-2">
          <Truck className="w-4 h-4 text-brand-500" />Daftar Sample Shipment ({samples.length})
        </h2>

        {canCreate && (
          <button
            className="btn-primary btn-sm"
            onClick={() => { setCreateForm(emptyCreateForm); setModal('create') }}
          >
            <Plus className="w-3.5 h-3.5" /> Daftarkan Sample
          </button>
        )}

      </div>
      <div className="card-body space-y-4">
        {isLoading && <p className="text-sm text-gray-500">Memuat...</p>}
        {!isLoading && samples.length === 0 && (
          <p className="text-sm text-gray-500">Belum ada sample yang didaftarkan.</p>
        )}
        {samples.map((s) => {
          const docs = attachments.filter((a) => a.sample_shipment_id === s.id)
          const stepIndex = SAMPLE_STATUS_FLOW.indexOf(s.status)
          return (
            <div key={s.id} className="p-3 rounded-xl border border-gray-200 space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div>
                  <p className="text-sm font-semibold text-gray-800">{itemName(s.fkp_item_id)}</p>
                  <p className="text-xs text-gray-500">
                    Qty: {s.qty_sample}{s.nomor_resi ? ` · Resi: ${s.nomor_resi}` : ''}
                    {s.ekspedisi ? ` · ${s.ekspedisi}` : ''}
                  </p>
                </div>
                <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs border ${s.status === 'cancelled'
                  ? 'bg-red-50 text-red-700 border-red-200'
                  : s.status === 'examined'
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-brand-50 text-brand-700 border-brand-200'
                  }`}>
                  {SAMPLE_STATUS_LABEL[s.status]}
                </span>
              </div>

              {/* Mini progress — hanya untuk alur normal, cancelled ditampilkan terpisah */}
              {s.status !== 'cancelled' && (
                <div className="flex items-center gap-1">
                  {SAMPLE_STATUS_FLOW.map((step, i) => (
                    <div key={step} className={`h-1.5 flex-1 rounded-full ${i <= stepIndex ? 'bg-brand-500' : 'bg-gray-150'}`} />
                  ))}
                </div>
              )}

              {s.status === 'cancelled' && s.alasan_batal && (
                <p className="text-xs text-red-600">Alasan pembatalan: {s.alasan_batal}</p>
              )}
              {s.nomor_tanda_terima && (
                <p className="text-xs text-gray-500">No. Tanda Terima: {s.nomor_tanda_terima}</p>
              )}
              {/* hasil_uji_id disaring null oleh backend untuk role di luar
                  ROLES_LIHAT_INVESTIGASI. Badge ini hanya tampil untuk
                  LAB_QC_VIEW_ROLES, jadi null di sini berarti hasil uji item
                  belum ada. */}
              {LAB_QC_VIEW_ROLES.includes(kodeRole) && s.status !== 'cancelled' && (
                s.hasil_uji_id ? (
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs border bg-emerald-50 text-emerald-700 border-emerald-200">
                    Hasil uji item tercatat
                  </span>
                ) : (
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs border bg-gray-50 text-gray-500 border-gray-200">
                    Belum ada hasil uji item
                  </span>
                )
              )}

              {docs.length > 0 && (
                <div className="grid grid-cols-4 sm:grid-cols-6 gap-2">
                  {docs.map((d) => (
                    <button key={d.id} type="button" onClick={() => openAuthenticatedFile(d.url, token)} className="aspect-square block">
                      <AuthenticatedImage src={d.url} alt={d.nama_file}
                        className="w-full h-full object-cover rounded-lg border border-gray-200 hover:opacity-90 transition-opacity" />
                    </button>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap gap-2 pt-1">
                {s.status === 'shipped' && canConfirmDelivery(s) && (
                  <button className="btn-outline btn-sm" onClick={() => confirmDelivery(s.id)}>
                    <PackageCheck className="w-3.5 h-3.5" /> Konfirmasi Terkirim
                  </button>
                )}
                {s.status === 'delivered' && canReceive && (
                  <button className="btn-outline btn-sm" onClick={() => openReceiveModal(s.id)}>
                    <PackageCheck className="w-3.5 h-3.5" /> Terima di Warehouse
                  </button>
                )}
                {s.status === 'received_by_warehouse' && canForwardQc && (
                  <button className="btn-outline btn-sm" onClick={() => forwardToQc(s.id)}>
                    <ClipboardCheck className="w-3.5 h-3.5" /> Serahkan ke QC
                  </button>
                )}
                {s.status === 'forwarded_to_qc' && canExamine && (
                  <button className="btn-outline btn-sm" onClick={() => startReview(s.id)}>
                    <FlaskConical className="w-3.5 h-3.5" /> Mulai Pemeriksaan
                  </button>
                )}
                {s.status === 'under_qc_review' && canExamine && (
                  <button className="btn-primary btn-sm" onClick={() => openExamineModal(s.id)}>
                    <CheckCircle2 className="w-3.5 h-3.5" /> Selesaikan Pemeriksaan
                  </button>
                )}
                {canUploadDoc && !SAMPLE_STATUS_TERMINAL.includes(s.status) && (
                  <button className="btn-outline btn-sm" onClick={() => openUploadModal(s.id)}>
                    <Upload className="w-3.5 h-3.5" /> Upload Dokumen
                  </button>
                )}
                {canCancel(s) && (
                  <button className="btn-danger btn-sm" onClick={() => openCancelModal(s.id)}>
                    <Ban className="w-3.5 h-3.5" /> Batalkan
                  </button>
                )}
              </div>
            </div>
          )
        })}
      </div>

      {/* ── Daftarkan Sample Baru ──────────────────────────────────────────── */}
      <Modal isOpen={modal === 'create'} onClose={closeModal} title="Buat Pengiriman Sample" size="md">
        <div className="space-y-4">
          <Select label="Item Produk" required placeholder="— Pilih item —"
            value={createForm.fkp_item_id}
            onChange={(e) => {
              const newItemId = e.target.value
              // [FIX] Saat item diganti, clamp qty_sample ke sisa kuota item
              // baru — supaya tidak ada nilai basi (mis. 5) yang nyangkut
              // dari item sebelumnya lalu lolos ke item lain yang kuotanya
              // lebih kecil.
              const kuotaBaru = newItemId ? sisaKuota(newItemId) : 1
              const qtySekarang = Number(createForm.qty_sample) || 1
              setCreateForm((p) => ({
                ...p,
                fkp_item_id: newItemId,
                qty_sample: String(Math.max(1, Math.min(qtySekarang, Math.max(kuotaBaru, 1)))),
              }))
            }}>
            {fkpItems.map((it) => {
              const nama = productNameMap.get(it.product_id) ?? 'Produk'
              const kuota = sisaKuota(it.id)
              return (
                <option key={it.id} value={it.id} disabled={kuota <= 0}>
                  {nama} (Sisa kuota: {kuota} dari {it.qty}{kuota <= 0 ? ' — kuota habis' : ''})
                </option>
              )
            })}
          </Select>
          <div className="grid grid-cols-2 gap-3">
            <Input label="Ekspedisi" required value={createForm.ekspedisi}
              onChange={(e) => setCreateForm((p) => ({ ...p, ekspedisi: e.target.value }))} />
            <Input label="No. Resi" required value={createForm.nomor_resi}
              onChange={(e) => setCreateForm((p) => ({ ...p, nomor_resi: e.target.value }))} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input label="Tanggal Kirim" type="date" required value={createForm.tanggal_kirim}
              onChange={(e) => setCreateForm((p) => ({ ...p, tanggal_kirim: e.target.value }))} />
            <Input
              label={`Qty Sample${createForm.fkp_item_id ? ` (maks. ${sisaKuota(createForm.fkp_item_id)})` : ''}`}
              type="number"
              min={1}
              max={createForm.fkp_item_id ? sisaKuota(createForm.fkp_item_id) : undefined}
              value={createForm.qty_sample}
              error={
                createForm.fkp_item_id && Number(createForm.qty_sample) > sisaKuota(createForm.fkp_item_id)
                  ? `Melebihi qty fkp item (${sisaKuota(createForm.fkp_item_id)}).`
                  : undefined
              }
              onChange={(e) => setCreateForm((p) => ({ ...p, qty_sample: e.target.value }))} />
          </div>
          <Textarea label="Catatan Pengirim (opsional)" rows={2} value={createForm.catatan_pengirim}
            onChange={(e) => setCreateForm((p) => ({ ...p, catatan_pengirim: e.target.value }))} />
          <div className="flex justify-end gap-2 pt-2">
            <button className="btn-outline" onClick={closeModal}>Batal</button>
            <button
              className="btn-primary"
              onClick={handleCreate}
              disabled={
                creating ||
                !createForm.fkp_item_id ||
                !createForm.ekspedisi.trim() ||
                !createForm.nomor_resi.trim() ||
                !createForm.tanggal_kirim ||
                !Number(createForm.qty_sample) ||
                Number(createForm.qty_sample) > sisaKuota(createForm.fkp_item_id)
              }
            >
              {creating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />} Buat Pengiriman Sample
            </button>
          </div>
        </div>
      </Modal>

      {/* ── Terima di Warehouse ──────────────────────────────────────────────── */}
      <Modal isOpen={modal === 'receive'} onClose={closeModal} title="Terima Sample di Warehouse" size="md">
        <div className="space-y-4">
          <Input label="Nomor Tanda Terima / Tanggal Diterima (dd/mm/yy)" required value={receiveForm.nomor_tanda_terima}
            onChange={(e) => setReceiveForm((p) => ({ ...p, nomor_tanda_terima: e.target.value }))} />
          <Textarea label="Catatan Warehouse (opsional)" rows={2} value={receiveForm.catatan_warehouse}
            onChange={(e) => setReceiveForm((p) => ({ ...p, catatan_warehouse: e.target.value }))} />
          <div className="flex justify-end gap-2 pt-2">
            <button className="btn-outline" onClick={closeModal}>Batal</button>
            <button className="btn-primary" onClick={handleReceive} disabled={receiving || !receiveForm.nomor_tanda_terima.trim()}>
              {receiving ? <Loader2 className="w-4 h-4 animate-spin" /> : <PackageCheck className="w-4 h-4" />} Terima
            </button>
          </div>
        </div>
      </Modal>

      {/* ── Selesaikan Pemeriksaan QC ──────────────────────────────────────────── */}
      <Modal isOpen={modal === 'examine'} onClose={closeModal} title="Selesaikan Pemeriksaan QC" size="md">
        <div className="space-y-4">
          <p className="text-sm text-gray-600">
            Sample ini akan ditandai selesai diperiksa dan ditautkan ke hasil uji item produknya.
            Hasil uji (kondisi fisik, aroma, warna, tekstur, kadar air, temuan lain) diisi di
            Lab Pemeriksaan QC.
          </p>
          <button
            type="button"
            className="btn-outline w-full"
            onClick={() => navigate(`/investigasi-qc/${fkpId}`)}
          >
            <FlaskConical className="w-4 h-4" /> Isi Hasil Uji di Lab QC
          </button>
          <div className="flex justify-end gap-2 pt-2">
            <button className="btn-outline" onClick={closeModal}>Batal</button>
            <button className="btn-primary" onClick={handleExamine} disabled={examining}>
              {examining ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />} Selesaikan
            </button>
          </div>
        </div>
      </Modal>

      {/* ── Batalkan Sample ──────────────────────────────────────────────────── */}
      <Modal isOpen={modal === 'cancel'} onClose={closeModal} title="Batalkan Pengiriman Sample" size="md">
        <div className="space-y-4">
          <Textarea label="Alasan Pembatalan" required rows={3} value={cancelForm}
            onChange={(e) => setCancelForm(e.target.value)}
            placeholder="Wajib diisi" />
          <div className="flex justify-end gap-2 pt-2">
            <button className="btn-outline" onClick={closeModal}>Tutup</button>
            <button className="btn-danger" onClick={handleCancel} disabled={cancelling || !cancelForm.trim()}>
              {cancelling ? <Loader2 className="w-4 h-4 animate-spin" /> : <XCircle className="w-4 h-4" />} Batalkan
            </button>
          </div>
        </div>
      </Modal>

      {/* ── Upload Dokumen Sample ──────────────────────────────────────────────── */}
      <Modal isOpen={modal === 'upload'} onClose={closeModal} title="Upload Dokumen Sample" size="md">
        <div className="space-y-4">
          <Select label="Tipe Dokumen" required value={uploadForm.tipeDokumen}
            onChange={(e) => setUploadForm((p) => ({ ...p, tipeDokumen: e.target.value }))}>
            {TIPE_DOKUMEN_SAMPLE_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </Select>
          <div>
            <label className="label">File</label>
            <input type="file" accept="image/*,.pdf"
              onChange={(e) => setUploadFile(e.target.files?.[0] ?? null)}
              className="input-base" />
          </div>
          <Input label="Keterangan (opsional)" value={uploadForm.keterangan}
            onChange={(e) => setUploadForm((p) => ({ ...p, keterangan: e.target.value }))} />
          <div className="flex justify-end gap-2 pt-2">
            <button className="btn-outline" onClick={closeModal}>Batal</button>
            <button className="btn-primary" onClick={handleUpload} disabled={uploading || !uploadFile}>
              {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />} Upload
            </button>
          </div>
        </div>
      </Modal>
    </div>
  )
}