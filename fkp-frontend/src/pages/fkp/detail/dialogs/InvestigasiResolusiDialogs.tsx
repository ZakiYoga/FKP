import { useState } from 'react'
import { Modal } from '@/components/ui/Modal'
import { Textarea } from '@/components/ui/Textarea'
import { Select } from '@/components/ui/Select'
import { Input } from '@/components/ui/Input'
import { useDiscardConfirm, useHasChanged } from '@/hooks/useDiscardConfirm'
import { useSampleList } from '@/hooks/useSample'
import { fkpApi } from '@/api/fkp'
import { toast } from '@/lib/toast'
import { formatDateTime } from '@/lib/utils'
import { SAMPLE_STATUS_LABEL } from '@/types'
import type { FkpDetail, MetodePenangananFisik } from '@/types'
import { useFkpRunner } from '../useFkpRunner'
import {
  buildQcItemResults, hitungSampleBelumSelesai, namaProdukItem, qtyAwalItemDiterima,
  validasiQcPersentase,
  type DialogGroupProps, type FkpFlags, type Product, type QcItemResult,
} from '../fkpDetailRules'
import { ModalFooter } from './dialogShared'
import {
  PenangananFisikFields, METODE_PENANGANAN_OPTIONS, dariResolusi, kePayload, penangananValid,
} from '@/components/fkp/PenangananFisikFields'

type Base = { fkp: FkpDetail; onClose: () => void }

// ── Investigasi QC (selesaikan) dan catatan paralel (jalur RSM) ──────────────
function QcDialog({ fkp, products, tipe, onClose }: Base & {
  products: Product[]
  tipe: 'qc_investigasi' | 'qc_catatan_paralel'
}) {
  const { runAction, isConfirming } = useFkpRunner({ id: fkp.id, onClose })
  // Dipakai HANYA untuk gate peringatan — daftar lengkap ada di SampleShipmentSection.
  const { data: sampleList = [] } = useSampleList(fkp.id)
  const samplesBelumSelesai = hitungSampleBelumSelesai(sampleList)

  const [sumber, setSumber] = useState<'internal' | 'pelanggan'>('internal')
  const [qcResults, setQcResults] = useState<Record<string, QcItemResult>>({})
  const [catatan, setCatatan] = useState('')
  const dirty = useHasChanged([sumber, qcResults, catatan])
  const { requestClose, discardDialog } = useDiscardConfirm(dirty, onClose, isConfirming)
  const paralel = tipe === 'qc_catatan_paralel'

  const confirm = () => {
    const salah = validasiQcPersentase(fkp, qcResults, products)
    if (salah) { toast.error(salah); return }
    const payload = {
      sumber_ketidaksesuaian: sumber,
      catatan_qc: catatan || null,
      item_results: buildQcItemResults(fkp, qcResults),
    }
    // Jalur RSM: catatan paralel, tidak mengubah status FKP.
    return runAction(() => paralel
      ? fkpApi.qcCatatanParalel(fkp.id, payload)
      : fkpApi.qcInvestigasi(fkp.id, payload))
  }

  return (
    <>
      <Modal
        isOpen
        onClose={requestClose}
        title={paralel ? 'Catat Hasil Investigasi (Paralel)' : 'Selesaikan Investigasi QC'}
        size="md"
      >
        <div className="space-y-4 max-h-[70vh] overflow-y-auto pr-1">
          {!paralel && samplesBelumSelesai.length > 0 && (
            <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-700 space-y-1">
              <p className="font-semibold">⚠️ Masih ada {samplesBelumSelesai.length} sample yang belum selesai diperiksa:</p>
              <ul className="list-disc list-inside">
                {samplesBelumSelesai.map((s) => (
                  <li key={s.id}>
                    {namaProdukItem(products, fkp.items.find((it) => it.id === s.fkp_item_id))} — {SAMPLE_STATUS_LABEL[s.status]}
                  </li>
                ))}
              </ul>
              <p>Selesaikan pemeriksaan (status: examined) atau batalkan sample tersebut di kartu "Sample Shipment" sebelum investigasi bisa ditutup.</p>
            </div>
          )}
          <Select label="Sumber Ketidaksesuaian" required value={sumber}
            onChange={(e) => setSumber(e.target.value as 'internal' | 'pelanggan')}>
            <option value="internal">Internal — cacat dari produksi (keluhan valid)</option>
            <option value="pelanggan">External/Pelanggan — bukan cacat produksi</option>
          </Select>
          <div className="space-y-3">
            <p className="text-sm font-medium text-gray-700">Hasil per Item</p>
            <p className="text-xs text-gray-500">
              Ini rekomendasi/insight. Penolakan item resmi ditetapkan Admin HO lewat qty disetujui = 0.
            </p>
            {fkp.items.map((item) => {
              const r: QcItemResult = qcResults[item.id] ??
                { persentase_disetujui_qc: '', catatan_qc: '', alasan_penolakan: '' }
              const set = (patch: Partial<QcItemResult>) =>
                setQcResults((p) => ({ ...p, [item.id]: { ...r, ...patch } }))
              return (
                <div key={item.id} className="p-3 rounded-xl bg-gray-50 border border-gray-100 space-y-2">
                  <p className="text-sm font-semibold text-gray-800">{namaProdukItem(products, item)}</p>
                  <Input label="Rekomendasi % disetujui (0–100)" type="number" min={0} max={100}
                    value={r.persentase_disetujui_qc}
                    onChange={(e) => set({ persentase_disetujui_qc: e.target.value })} />
                  <Input label="Catatan QC item (opsional)" value={r.catatan_qc}
                    onChange={(e) => set({ catatan_qc: e.target.value })} />
                  <Input label="Alasan penolakan (opsional)" value={r.alasan_penolakan}
                    onChange={(e) => set({ alasan_penolakan: e.target.value })} />
                </div>
              )
            })}
          </div>
          <Textarea label="Catatan QC (opsional)" value={catatan}
            onChange={(e) => setCatatan(e.target.value)} rows={3} />
          <ModalFooter onCancel={requestClose} onConfirm={confirm}
            isLoading={isConfirming}
            disabled={!paralel && samplesBelumSelesai.length > 0}
            confirmLabel={paralel ? 'Simpan Catatan' : 'Simpan Hasil Investigasi'} />
        </div>
      </Modal>
      {discardDialog}
    </>
  )
}

// ── Buat / Edit Resolusi (juga dipakai mengisi qty disetujui di 'accepted') ──
function ResolusiDialog({ fkp, flags, products, onClose }: Base & { flags: FkpFlags; products: Product[] }) {
  const { runAction, isConfirming } = useFkpRunner({ id: fkp.id, onClose })
  const { tipeResolusiAktif, qtyTerkunci, itemsDiterima, hasResolusi, jalurRsm } = flags
  // Di status 'accepted' (tukar_barang) dialog ini mengisi qty disetujui, bukan resolusi.
  const modeQty = fkp.status === 'accepted' && tipeResolusiAktif === 'tukar_barang'

  const r = fkp.resolution
  const [tipeResolusi, setTipeResolusi] = useState(r?.tipe_resolusi ?? 'tukar_barang')
  const [resolusiForm, setResolusiForm] = useState({
    nilai_cashback: r ? String(r.nilai_cashback ?? '') : '',
    nama_bank: r?.nama_bank ?? '',
    nomor_rekening: r?.nomor_rekening ?? '',
    atas_nama: r?.atas_nama ?? '',
    nomor_nota_retur: r?.nomor_nota_retur ?? '',
    keterangan: r?.keterangan ?? '',
    tanggal_pemusnahan: r?.tanggal_pemusnahan ?? '',
    lokasi_pemusnahan: r?.lokasi_pemusnahan ?? '',
    metode_penanganan_fisik: (r?.metode_penanganan_fisik ?? '') as MetodePenangananFisik | '',
    detail_penanganan: r?.detail_penanganan ?? '',
    persentase_kompensasi_disetujui: r?.persentase_kompensasi_disetujui
      ? String(r.persentase_kompensasi_disetujui) : '',
  })
  const [itemQtyDisetujui, setItemQtyDisetujui] = useState<Record<string, string>>(
    () => (modeQty ? qtyAwalItemDiterima(fkp) : {}),
  )
  const dirty = useHasChanged([tipeResolusi, resolusiForm, itemQtyDisetujui])
  const { requestClose, discardDialog } = useDiscardConfirm(dirty, onClose, isConfirming)

  const confirm = () => {
    if (modeQty) {
      if (r?.diteruskan_ke_warehouse) {
        toast.error('Qty disetujui sudah dikunci — FKP sudah diteruskan ke Warehouse.')
        return
      }
      if (itemsDiterima.length === 0) { toast.error('Tidak ada item berstatus diterima.'); return }
      for (const item of itemsDiterima) {
        const qtyInput = Number(itemQtyDisetujui[item.id] ?? item.qty)
        if (qtyInput > item.qty) {
          toast.error(`Qty disetujui ${namaProdukItem(products, item)} (${qtyInput}) tidak boleh melebihi qty pengajuan (${item.qty}).`)
          return
        }
        if (!(qtyInput > 0)) {
          toast.error(`Qty disetujui ${namaProdukItem(products, item)} harus lebih dari 0.`)
          return
        }
      }
      return runAction(() => fkpApi.updateDetailResolusi(fkp.id, {
        item_qty_disetujui: itemsDiterima.map((item) => ({
          item_id: item.id,
          qty_disetujui: Number(itemQtyDisetujui[item.id] ?? item.qty),
        })),
      }))
    }
    if (!jalurRsm && !resolusiForm.metode_penanganan_fisik) {
      toast.error('Metode penanganan fisik wajib dipilih.')
      return
    }
    if (resolusiForm.metode_penanganan_fisik === 'dimusnahkan' && !resolusiForm.lokasi_pemusnahan.trim()) {
      toast.error('Lokasi pemusnahan wajib diisi.')
      return
    }
    const persen = Number(resolusiForm.persentase_kompensasi_disetujui)
    if (tipeResolusi === 'potong_tagihan' && !(persen > 0 && persen <= 100)) {
      toast.error('Persentase kompensasi harus lebih dari 0 dan maksimal 100.')
      return
    }
    return runAction(() => fkpApi.createResolusi(fkp.id, {
      tipe_resolusi: tipeResolusi,
      metode_penanganan_fisik: resolusiForm.metode_penanganan_fisik || null,
      detail_penanganan: resolusiForm.detail_penanganan || null,
      lokasi_pemusnahan: resolusiForm.lokasi_pemusnahan || null,
      tanggal_pemusnahan: resolusiForm.tanggal_pemusnahan || null,
      keterangan: resolusiForm.keterangan || null,
      persentase_kompensasi_disetujui:
        tipeResolusi === 'potong_tagihan' ? persen : null,
    }))
  }

  return (
    <>
      <Modal isOpen onClose={requestClose}
        title={
          modeQty
            ? (qtyTerkunci ? 'Qty Disetujui (Terkunci)' : 'Lengkapi Qty Disetujui')
            : hasResolusi
              ? 'Edit Resolusi'
              : 'Buat Resolusi'
        } size="md">
        <div className="space-y-4 max-h-[70vh] overflow-y-auto pr-1">
          {modeQty ? (
            qtyTerkunci ? (
              // ── Terkunci — sudah diteruskan ke Warehouse, tampil read-only ──
              <>
                <div className="p-3 bg-gray-50 border border-gray-200 rounded-lg text-xs text-gray-500">
                  🔒 Qty disetujui sudah dikunci — FKP ini sudah diteruskan ke Warehouse
                  {fkp.resolution?.tanggal_diteruskan_ke_warehouse &&
                    ` pada ${formatDateTime(fkp.resolution.tanggal_diteruskan_ke_warehouse)}`}.
                </div>
                {itemsDiterima.map((item) => (
                  <div key={item.id}
                    className="flex items-center justify-between gap-3 p-3 rounded-xl bg-gray-50 border border-gray-100">
                    <p className="text-xs font-semibold text-gray-700">
                      {namaProdukItem(products, item)}{' '}
                      <span className="text-gray-400 font-normal">(Qty keluhan: {item.qty})</span>
                    </p>
                    <p className="text-sm font-semibold text-gray-800 shrink-0">
                      {item.qty_disetujui ?? '-'} disetujui
                    </p>
                  </div>
                ))}
              </>
            ) : (
              // ── Fase 2: qty_disetujui saja — tipe_resolusi/metode sudah terkunci ──
              <>
                <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg text-xs text-blue-700">
                  📦 FKP sudah disetujui. Isi qty yang disetujui untuk diganti
                  per item sebelum diteruskan ke Warehouse.
                </div>
                {itemsDiterima.map((item) => (
                  <div key={item.id} className="p-3 rounded-xl bg-gray-50 border border-gray-100">
                    <p className="text-xs font-semibold text-gray-700 mb-1.5">
                      {namaProdukItem(products, item)}{' '}
                      <span className="text-gray-400 font-normal">(Qty keluhan: {item.qty})</span>
                    </p>
                    <Input label="Qty Disetujui" type="number" required max={item.qty} placeholder={String(item.qty)}
                      value={itemQtyDisetujui[item.id] ?? ''}
                      onChange={(e) => setItemQtyDisetujui((p) => ({ ...p, [item.id]: e.target.value }))} />
                    <p className="text-[11px] text-gray-400 mt-1">Maksimal {item.qty} (sesuai qty pengajuan).</p>
                  </div>
                ))}
                {itemsDiterima.length === 0 && (
                  <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-700">
                    ⚠️ Tidak ada item berstatus "diterima" (semua item ditolak).
                  </div>
                )}
              </>
            )
          ) : (
            // ── Fase 1: tipe_resolusi + metode_penanganan_fisik ──
            <>
              <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg text-xs text-blue-700">
                {jalurRsm
                  ? 'Tipe resolusi wajib. Penanganan fisik boleh diisi nanti oleh Admin HO atau RSM.'
                  : 'Isi metode penanganan fisik dan tipe resolusi. Keduanya bisa berbeda.'}
              </div>
              <Select label="Metode Penanganan Fisik Barang" required={!jalurRsm}
                value={resolusiForm.metode_penanganan_fisik}
                onChange={(e) => setResolusiForm(p => ({ ...p, metode_penanganan_fisik: e.target.value as MetodePenangananFisik }))}>
                <option value="">{jalurRsm ? 'Belum ditentukan' : '— Pilih metode —'}</option>
                {METODE_PENANGANAN_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </Select>
              {resolusiForm.metode_penanganan_fisik === 'dimusnahkan' && (
                <>
                  <Input label="Lokasi Pemusnahan" required placeholder="Gudang distributor / TPA / Insinerator..."
                    value={resolusiForm.lokasi_pemusnahan}
                    onChange={(e) => setResolusiForm(p => ({ ...p, lokasi_pemusnahan: e.target.value }))} />
                  <Input label="Tanggal Pemusnahan" type="date"
                    value={resolusiForm.tanggal_pemusnahan}
                    onChange={(e) => setResolusiForm(p => ({ ...p, tanggal_pemusnahan: e.target.value }))} />
                </>
              )}
              <Textarea
                label="Detail Penanganan"
                placeholder="Contoh: dibakar di lokasi distributor..."
                value={resolusiForm.detail_penanganan}
                onChange={(e) => setResolusiForm(p => ({ ...p, detail_penanganan: e.target.value }))}
              />
              <Select label="Tipe Kompensasi / Resolusi" required value={tipeResolusi}
                onChange={(e) => setTipeResolusi(e.target.value as typeof tipeResolusi)}>
                <option value="tukar_barang">Tukar Barang — kirim barang pengganti</option>
                <option value="potong_tagihan">Potong Tagihan / Cashback</option>
              </Select>
              {tipeResolusi === 'potong_tagihan' && (
                <>
                  <Input label="Persentase Kompensasi Disetujui (%)" required type="number"
                    placeholder="Contoh: 80 (artinya 80% dari nilai nota)"
                    value={resolusiForm.persentase_kompensasi_disetujui}
                    onChange={(e) => setResolusiForm(p => ({ ...p, persentase_kompensasi_disetujui: e.target.value }))} />
                  <div className="p-3 bg-gray-50 border border-gray-200 rounded-lg text-xs text-gray-500">
                    📋 Detail rekening dan nilai nota penjualan diisi setelah FKP disetujui.
                  </div>
                </>
              )}
              <Textarea label="Keterangan Tambahan" value={resolusiForm.keterangan}
                onChange={(e) => setResolusiForm(p => ({ ...p, keterangan: e.target.value }))} rows={3} />
            </>
          )}

          {modeQty && qtyTerkunci ? (
            <div className="flex justify-end pt-2">
              <button type="button" onClick={requestClose} className="btn-outline">Tutup</button>
            </div>
          ) : (
            <ModalFooter onCancel={requestClose} onConfirm={confirm} isLoading={isConfirming}
              confirmLabel={
                modeQty ? 'Simpan Qty Disetujui'
                  : hasResolusi ? 'Update Resolusi' : 'Simpan Resolusi'
              } />
          )}
        </div>
      </Modal>
      {discardDialog}
    </>
  )
}

// ── Ajukan resolusi ke RSM ───────────────────────────────────────────────────
function RequestResolusiApprovalDialog({ fkp, onClose }: Base) {
  const { runAction, isConfirming } = useFkpRunner({ id: fkp.id, onClose })
  const [catatan, setCatatan] = useState('')
  const { requestClose, discardDialog } = useDiscardConfirm(!!catatan.trim(), onClose, isConfirming)

  return (
    <>
      <Modal isOpen onClose={requestClose} title="Ajukan Resolusi ke RSM" size="sm">
        <div className="space-y-4">
          <p className="text-sm text-gray-600">
            Resolusi <strong>{fkp.resolution?.tipe_resolusi.replace(/_/g, ' ')}</strong> akan diajukan ke RSM.
          </p>
          <Textarea label="Catatan (opsional)" value={catatan}
            onChange={(e) => setCatatan(e.target.value)} rows={3} />
          <ModalFooter onCancel={requestClose}
            onConfirm={() => runAction(() => fkpApi.requestResolusiApproval(fkp.id, catatan || null))}
            isLoading={isConfirming} confirmLabel="Ajukan ke RSM" />
        </div>
      </Modal>
      {discardDialog}
    </>
  )
}

// ── Isi penanganan fisik terpisah (jalur RSM) ────────────────────────────────
function PenangananFisikDialog({ fkp, onClose }: Base) {
  const { runAction, isConfirming } = useFkpRunner({ id: fkp.id, onClose })
  const [awal] = useState(() => dariResolusi(fkp.resolution))
  const [fisik, setFisik] = useState(awal)
  const dirty = JSON.stringify(fisik) !== JSON.stringify(awal)
  const { requestClose, discardDialog } = useDiscardConfirm(dirty, onClose, isConfirming)

  const confirm = () => {
    const payload = kePayload(fisik)
    if (!payload) { toast.error('Pilih metode penanganan fisik.'); return }
    return runAction(() => fkpApi.isiPenangananFisik(fkp.id, payload))
  }

  return (
    <>
      <Modal isOpen onClose={requestClose} title="Penanganan Fisik" size="md">
        <div className="space-y-4">
          <PenangananFisikFields value={fisik} onChange={setFisik} disabled={isConfirming} />
          <ModalFooter onCancel={requestClose} onConfirm={confirm} isLoading={isConfirming}
            disabled={!fisik.metode || !penangananValid(fisik)} confirmLabel="Simpan" />
        </div>
      </Modal>
      {discardDialog}
    </>
  )
}

// ── Router kelompok ──────────────────────────────────────────────────────────
export function InvestigasiResolusiDialogs({ fkp, modal, onClose, flags, products }: DialogGroupProps) {
  switch (modal) {
    case 'qc_investigasi':
    case 'qc_catatan_paralel':
      return <QcDialog key={modal} fkp={fkp} products={products} tipe={modal} onClose={onClose} />
    case 'buat_resolusi':
      return <ResolusiDialog fkp={fkp} flags={flags} products={products} onClose={onClose} />
    case 'isi_penanganan_fisik':
      return <PenangananFisikDialog fkp={fkp} onClose={onClose} />
    case 'request_resolusi_approval':
      return <RequestResolusiApprovalDialog fkp={fkp} onClose={onClose} />
    default:
      return null
  }
}