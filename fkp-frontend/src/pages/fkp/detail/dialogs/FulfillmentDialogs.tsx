import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Modal } from '@/components/ui/Modal'
import { Textarea } from '@/components/ui/Textarea'
import { Input } from '@/components/ui/Input'
import { AttachmentUploadModal } from '@/components/AttachmentUploadModal'
import { useDiscardConfirm, useHasChanged } from '@/hooks/useDiscardConfirm'
import { useSuratJalanList, warehouseKeys } from '@/hooks/useWarehouse'
import { fkpApi } from '@/api/fkp'
import { warehouseApi } from '@/api/warehouse'
import { financeApi } from '@/api/finance'
import { toast } from '@/lib/toast'
import { formatRupiah } from '@/lib/utils'
import type { FkpDetail } from '@/types'
import { useFkpRunner } from '../useFkpRunner'
import {
  hitungSisaKuota, namaProdukItem, qtyAwalItemDiterima,
  type DialogGroupProps, type FkpFlags, type Product,
} from '../fkpDetailRules'
import { ModalFooter } from '../dialogs/dialogShared'

type Base = { fkp: FkpDetail; onClose: () => void }

// ── tukar_barang: buat Surat Jalan (warehouse-only) ──────────────────────────
// Ini yang men-trigger accepted → in_process di backend (bukan buat_resolusi).
function SjDialog({ fkp, flags, products, onClose }: Base & { flags: FkpFlags; products: Product[] }) {
  const qc = useQueryClient()
  const { runAction, isConfirming } = useFkpRunner({ id: fkp.id, onClose })
  const { data: suratJalanList = [] } = useSuratJalanList(fkp.id)
  const { itemsDiterima } = flags

  const [itemQtyDisetujui, setItemQtyDisetujui] = useState<Record<string, string>>(() => qtyAwalItemDiterima(fkp))
  const [sjForm, setSjForm] = useState({
    nomor_surat_jalan: '', tanggal_surat_jalan: '', nama_penerima: '',
    alamat_penerima: '', telepon_penerima: '', ekspedisi: '',
    nomor_resi: '', tanggal_kirim: '', catatan: '',
  })
  const dirty = useHasChanged([itemQtyDisetujui, sjForm])
  const { requestClose, discardDialog } = useDiscardConfirm(dirty, onClose, isConfirming)
  const sisaKuotaItem = (itemId: string) => hitungSisaKuota(fkp, suratJalanList, itemId)

  const confirm = () => {
    if (!sjForm.nomor_surat_jalan.trim()) { toast.error('Nomor surat jalan wajib diisi.'); return }
    if (!sjForm.tanggal_surat_jalan) { toast.error('Tanggal surat jalan wajib diisi.'); return }
    if (!sjForm.nama_penerima.trim()) { toast.error('Nama penerima wajib diisi.'); return }
    if (!sjForm.alamat_penerima.trim()) { toast.error('Alamat penerima wajib diisi.'); return }
    if (!sjForm.telepon_penerima.trim()) { toast.error('Telepon penerima wajib diisi.'); return }
    if (!sjForm.ekspedisi.trim()) { toast.error('Ekspedisi wajib diisi.'); return }
    if (itemsDiterima.length === 0) { toast.error('Tidak ada item berstatus diterima untuk dikirim.'); return }

    const kirim: { item: (typeof itemsDiterima)[number]; qty: number }[] = []
    for (const item of itemsDiterima) {
      const raw = String(itemQtyDisetujui[item.id] ?? item.qty_disetujui ?? item.qty)
      const qty = Number(raw)
      if (!raw.trim() || !(qty >= 0)) {
        toast.error(`Qty ${namaProdukItem(products, item)} tidak valid. Isi 0 jika tidak dikirim.`)
        return
      }
      const sisa = sisaKuotaItem(item.id)
      if (sisa !== null && qty > sisa) {
        toast.error(`Qty ${namaProdukItem(products, item)} (${qty}) melebihi sisa kuota disetujui (${sisa}).`)
        return
      }
      // qty 0 = item tidak ikut di Surat Jalan ini (kirim bertahap)
      if (qty > 0) kirim.push({ item, qty })
    }
    if (kirim.length === 0) { toast.error('Minimal satu item dengan qty lebih dari 0.'); return }

    return runAction(async () => {
      // Qty hanya dikirim sebagai item Surat Jalan: warehouse tidak berizin menulis resolusi.
      await warehouseApi.create(fkp.id, {
        nomor_surat_jalan: sjForm.nomor_surat_jalan,
        tanggal_surat_jalan: sjForm.tanggal_surat_jalan,
        nama_penerima: sjForm.nama_penerima,
        alamat_penerima: sjForm.alamat_penerima,
        telepon_penerima: sjForm.telepon_penerima,
        ekspedisi: sjForm.ekspedisi,
        nomor_resi: sjForm.nomor_resi || null,
        tanggal_kirim: sjForm.tanggal_kirim || null,
        catatan: sjForm.catatan || null,
        items: kirim.map(({ item, qty }) => ({
          fkp_item_id: item.id,
          nama_produk: namaProdukItem(products, item),
          qty,
          satuan: item.jenis_kemasan ?? 'pcs',
        })),
      })
      qc.invalidateQueries({ queryKey: warehouseKeys.list(fkp.id) })
    }, 'Surat Jalan berhasil dibuat.')
  }

  return (
    <>
      <Modal isOpen onClose={requestClose} title="Buat Surat Jalan (Barang Pengganti)" size="lg">
        <div className="space-y-4">
          <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg text-xs text-blue-700">
            Mengirim Surat Jalan ini akan otomatis memindahkan FKP ke status "Diproses" — tidak perlu langkah konfirmasi terpisah.
          </div>
          {itemsDiterima.length > 0 && (
            <div className="space-y-2">
              <p className="text-sm font-medium text-gray-700">Qty Disetujui / Dikirim per Item</p>
              {itemsDiterima.map((item) => {
                const sisa = sisaKuotaItem(item.id)
                return (
                  <div key={item.id} className="p-3 rounded-xl bg-gray-50 border border-gray-100">
                    <p className="text-xs font-semibold text-gray-700 mb-1.5">
                      {namaProdukItem(products, item)}{' '}
                      <span className="text-gray-400 font-normal">(Qty keluhan: {item.qty})</span>
                    </p>
                    <Input
                      label="Qty Dikirim"
                      type="number"
                      required
                      min={0}
                      max={sisa !== null ? sisa : undefined}
                      placeholder={String(item.qty)}
                      value={itemQtyDisetujui[item.id] ?? ''}
                      onChange={(e) => setItemQtyDisetujui((p) => ({ ...p, [item.id]: e.target.value }))}
                    />
                    {sisa !== null && (
                      <p className={`text-[11px] mt-1 ${sisa <= 0 ? 'text-red-500' : 'text-gray-400'}`}>
                        Sisa kuota qty disetujui: {sisa}
                      </p>
                    )}
                  </div>
                )
              })}
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Input label="Nomor Surat Jalan" required value={sjForm.nomor_surat_jalan}
              onChange={(e) => setSjForm((p) => ({ ...p, nomor_surat_jalan: e.target.value }))} />
            <Input label="Tanggal Surat Jalan" type="date" required value={sjForm.tanggal_surat_jalan}
              onChange={(e) => setSjForm((p) => ({ ...p, tanggal_surat_jalan: e.target.value }))} />
          </div>
          <Input label="Nama Penerima" required value={sjForm.nama_penerima}
            onChange={(e) => setSjForm((p) => ({ ...p, nama_penerima: e.target.value }))} />
          <Textarea label="Alamat Penerima" required rows={2} value={sjForm.alamat_penerima}
            onChange={(e) => setSjForm((p) => ({ ...p, alamat_penerima: e.target.value }))} />
          <Input label="Telepon Penerima" required value={sjForm.telepon_penerima}
            onChange={(e) => setSjForm((p) => ({ ...p, telepon_penerima: e.target.value }))} />
          <div className="grid grid-cols-2 gap-3">
            <Input label="Ekspedisi" required value={sjForm.ekspedisi}
              onChange={(e) => setSjForm((p) => ({ ...p, ekspedisi: e.target.value }))} />
            <Input label="No. Resi" value={sjForm.nomor_resi}
              onChange={(e) => setSjForm((p) => ({ ...p, nomor_resi: e.target.value }))} />
          </div>
          <Textarea label="Catatan (opsional)" rows={2} value={sjForm.catatan}
            onChange={(e) => setSjForm((p) => ({ ...p, catatan: e.target.value }))} />
          <ModalFooter onCancel={requestClose} onConfirm={confirm}
            isLoading={isConfirming} confirmLabel="Buat Surat Jalan" />
        </div>
      </Modal>
      {discardDialog}
    </>
  )
}

// ── potong_tagihan: detail rekening (Fase 2, tidak trigger status) ───────────
function RekeningDialog({ fkp, onClose }: Base) {
  const { runAction, isConfirming } = useFkpRunner({ id: fkp.id, onClose })
  const r = fkp.resolution
  const [rekeningForm, setRekeningForm] = useState({
    nama_bank: r?.nama_bank ?? '',
    nomor_rekening: r?.nomor_rekening ?? '',
    atas_nama: r?.atas_nama ?? '',
    nomor_nota_retur: r?.nomor_nota_retur ?? '',
  })
  const dirty = useHasChanged(rekeningForm)
  const { requestClose, discardDialog } = useDiscardConfirm(dirty, onClose, isConfirming)

  const confirm = () => {
    if (!rekeningForm.nama_bank.trim() || !rekeningForm.nomor_rekening.trim() || !rekeningForm.atas_nama.trim()) {
      toast.error('Nama bank, nomor rekening, dan atas nama wajib diisi.'); return
    }
    return runAction(() => fkpApi.updateDetailResolusi(fkp.id, {
      nama_bank: rekeningForm.nama_bank,
      nomor_rekening: rekeningForm.nomor_rekening,
      atas_nama: rekeningForm.atas_nama,
      nomor_nota_retur: rekeningForm.nomor_nota_retur || null,
    }), 'Detail rekening berhasil disimpan.')
  }

  return (
    <>
      <Modal isOpen onClose={requestClose} title="Lengkapi Detail Rekening" size="md">
        <div className="space-y-4">
          {r?.persentase_kompensasi_disetujui != null && (
            <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg text-xs text-blue-700">
              📊 Persentase kompensasi disetujui: <strong>{r.persentase_kompensasi_disetujui}%</strong>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Input label="Nama Bank" required value={rekeningForm.nama_bank}
              onChange={(e) => setRekeningForm((p) => ({ ...p, nama_bank: e.target.value }))} />
            <Input label="No. Rekening" required value={rekeningForm.nomor_rekening}
              onChange={(e) => setRekeningForm((p) => ({ ...p, nomor_rekening: e.target.value }))} />
          </div>
          <Input label="Atas Nama" required value={rekeningForm.atas_nama}
            onChange={(e) => setRekeningForm((p) => ({ ...p, atas_nama: e.target.value }))} />
          <Input label="Nomor Nota Retur (opsional)" value={rekeningForm.nomor_nota_retur}
            onChange={(e) => setRekeningForm((p) => ({ ...p, nomor_nota_retur: e.target.value }))} />
          <ModalFooter onCancel={requestClose} onConfirm={confirm}
            isLoading={isConfirming} confirmLabel="Simpan Rekening" />
        </div>
      </Modal>
      {discardDialog}
    </>
  )
}

// ── potong_tagihan: terbitkan invoice (trigger accepted → in_process) ────────
function InvoiceDialog({ fkp, onClose }: Base) {
  const { runAction, isConfirming } = useFkpRunner({ id: fkp.id, onClose })
  const [invoiceForm, setInvoiceForm] = useState({ nomor_invoice: '', nilai_nota_penjualan: '', catatan: '' })
  const dirty = useHasChanged(invoiceForm)
  const { requestClose, discardDialog } = useDiscardConfirm(dirty, onClose, isConfirming)
  const persen = fkp.resolution?.persentase_kompensasi_disetujui

  const confirm = () => {
    if (!invoiceForm.nomor_invoice.trim()) { toast.error('Nomor invoice wajib diisi.'); return }
    if (!invoiceForm.nilai_nota_penjualan || Number(invoiceForm.nilai_nota_penjualan) <= 0) {
      toast.error('Nilai nota penjualan wajib diisi dan lebih dari 0.'); return
    }
    return runAction(() => financeApi.terbitkanInvoice(fkp.id, {
      nomor_invoice: invoiceForm.nomor_invoice,
      nilai_nota_penjualan: Number(invoiceForm.nilai_nota_penjualan),
      catatan: invoiceForm.catatan || null,
    }), 'Invoice berhasil diterbitkan.')
  }

  return (
    <>
      <Modal isOpen onClose={requestClose} title="Terbitkan Invoice Potong Tagihan" size="md">
        <div className="space-y-4">
          <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg text-xs text-blue-700">
            Menerbitkan invoice akan otomatis memindahkan FKP ke status "Diproses" dan menghasilkan PDF invoice.
          </div>
          <Input label="Nomor Invoice" required value={invoiceForm.nomor_invoice}
            onChange={(e) => setInvoiceForm((p) => ({ ...p, nomor_invoice: e.target.value }))} />
          <Input label="Nilai Nota Penjualan (Rp)" type="number" required
            value={invoiceForm.nilai_nota_penjualan}
            onChange={(e) => setInvoiceForm((p) => ({ ...p, nilai_nota_penjualan: e.target.value }))} />
          {invoiceForm.nilai_nota_penjualan && persen != null && (
            <div className="p-2 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-700">
              Nilai cashback: <strong>
                {formatRupiah((Number(invoiceForm.nilai_nota_penjualan) * persen) / 100)}
              </strong> ({persen}% × nilai nota)
            </div>
          )}
          <Textarea label="Catatan (opsional)" rows={2} value={invoiceForm.catatan}
            onChange={(e) => setInvoiceForm((p) => ({ ...p, catatan: e.target.value }))} />
          <ModalFooter onCancel={requestClose} onConfirm={confirm}
            isLoading={isConfirming} confirmLabel="Terbitkan Invoice" />
        </div>
      </Modal>
      {discardDialog}
    </>
  )
}

// ── potong_tagihan: konfirmasi pembayaran sudah ditransfer ───────────────────
function ProsesFinanceDialog({ fkp, onClose }: Base) {
  const { runAction, isConfirming } = useFkpRunner({ id: fkp.id, onClose })
  const [catatan, setCatatan] = useState('')
  const { requestClose, discardDialog } = useDiscardConfirm(!!catatan.trim(), onClose, isConfirming)

  return (
    <>
      <Modal isOpen onClose={requestClose} title="Konfirmasi Pembayaran" size="md">
        <div className="space-y-4">
          <div className="p-3 bg-gray-50 border border-gray-200 rounded-lg text-xs text-gray-600">
            Nilai cashback: <strong>{fkp.resolution?.nilai_cashback != null ? formatRupiah(fkp.resolution.nilai_cashback) : '-'}</strong>
          </div>
          <Textarea label="Catatan (opsional)" rows={2} value={catatan}
            onChange={(e) => setCatatan(e.target.value)} />
          <ModalFooter onCancel={requestClose}
            onConfirm={() => runAction(
              () => financeApi.prosesFinance(fkp.id, { catatan: catatan || null }),
              'Pembayaran berhasil dikonfirmasi.',
            )}
            isLoading={isConfirming} confirmLabel="Konfirmasi Sudah Ditransfer" />
        </div>
      </Modal>
      {discardDialog}
    </>
  )
}

// ── tukar_barang: handoff Admin HO → Warehouse (qty terkunci setelah ini) ────
function TeruskanWarehouseDialog({ fkp, onClose }: Base) {
  const { runAction, isConfirming } = useFkpRunner({ id: fkp.id, onClose })
  const [catatan, setCatatan] = useState('')
  const { requestClose, discardDialog } = useDiscardConfirm(!!catatan.trim(), onClose, isConfirming)

  return (
    <>
      <Modal isOpen onClose={requestClose} title="Teruskan ke Warehouse" size="sm">
        <div className="space-y-4">
          <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg text-xs text-blue-700">
            Qty disetujui akan dikunci setelah ini. Warehouse akan bisa membuat Surat Jalan.
          </div>
          <Textarea label="Catatan (opsional)" value={catatan}
            onChange={(e) => setCatatan(e.target.value)} rows={3} />
          <ModalFooter onCancel={requestClose}
            onConfirm={() => runAction(
              () => fkpApi.teruskanKeWarehouse(fkp.id, catatan || null),
              'FKP diteruskan ke Warehouse.',
            )}
            isLoading={isConfirming} confirmLabel="Teruskan ke Warehouse" />
        </div>
      </Modal>
      {discardDialog}
    </>
  )
}

// ── Surat Jalan existing: issued → shipped ───────────────────────────────────
function SjShipDialog({ fkp, sjId, onClose }: Base & { sjId?: string | null }) {
  const qc = useQueryClient()
  const { runAction, isConfirming } = useFkpRunner({ id: fkp.id, onClose })
  const [shipForm, setShipForm] = useState({ ekspedisi: '', nomor_resi: '', tanggal_kirim: '' })
  const dirty = useHasChanged(shipForm)
  const { requestClose, discardDialog } = useDiscardConfirm(dirty, onClose, isConfirming)

  const confirm = () => {
    if (!sjId) return
    return runAction(async () => {
      await warehouseApi.ship(fkp.id, sjId, {
        ekspedisi: shipForm.ekspedisi || null,
        nomor_resi: shipForm.nomor_resi || null,
        tanggal_kirim: shipForm.tanggal_kirim || null,
      })
      qc.invalidateQueries({ queryKey: warehouseKeys.list(fkp.id) })
    }, 'Surat Jalan ditandai dikirim.')
  }

  return (
    <>
      <Modal isOpen onClose={requestClose} title="Tandai Surat Jalan Dikirim" size="md">
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Input label="Ekspedisi (opsional)" value={shipForm.ekspedisi}
              onChange={(e) => setShipForm((p) => ({ ...p, ekspedisi: e.target.value }))} />
            <Input label="No. Resi (opsional)" value={shipForm.nomor_resi}
              onChange={(e) => setShipForm((p) => ({ ...p, nomor_resi: e.target.value }))} />
          </div>
          <Input label="Tanggal Kirim (opsional)" type="date" value={shipForm.tanggal_kirim}
            onChange={(e) => setShipForm((p) => ({ ...p, tanggal_kirim: e.target.value }))} />
          <ModalFooter onCancel={requestClose} onConfirm={confirm}
            isLoading={isConfirming} confirmLabel="Tandai Dikirim" />
        </div>
      </Modal>
      {discardDialog}
    </>
  )
}

// ── Upload Berita Acara Pemusnahan bertanda tangan ───────────────────────────
function UploadBaDialog({ fkp, onClose }: Base) {
  const { runAction, isConfirming } = useFkpRunner({ id: fkp.id, onClose })
  // BE: close_fkp() — tipe BA mengikuti tipe_resolusi.
  const potongTagihan = fkp.resolution?.tipe_resolusi === 'potong_tagihan'
  const jenisBa = potongTagihan ? 'Pemusnahan' : 'Pemusnahan & Tukar Barang'

  return (
    <AttachmentUploadModal
      isOpen
      onClose={isConfirming ? () => { } : onClose}
      onUpload={(file, tipeDokumen) => runAction(
        () => fkpApi.uploadAttachment(fkp.id, file, null, tipeDokumen),
        'Berita Acara berhasil diupload.',
      )}
      isUploading={isConfirming}
      lockedTipeDokumen={potongTagihan
        ? 'berita_acara_pemusnahan'
        : 'berita_acara_pemusnahan_tukar_barang'}
      title="Upload Berita Acara Bertanda Tangan"
      helperText={`Upload foto/scan atau file PDF Berita Acara ${jenisBa} yang sudah ditandatangani semua pihak terkait.`}
    />
  )
}

// ── Upload invoice penjualan (pakan ternak / limbah) ─────────────────────────
function UploadInvoicePenjualanDialog({ fkp, onClose }: Base) {
  const { runAction, isConfirming } = useFkpRunner({ id: fkp.id, onClose })

  return (
    <AttachmentUploadModal
      isOpen
      onClose={isConfirming ? () => { } : onClose}
      onUpload={(file, tipeDokumen) => runAction(
        () => fkpApi.uploadAttachment(fkp.id, file, null, tipeDokumen),
        'Invoice penjualan berhasil diupload.',
      )}
      isUploading={isConfirming}
      lockedTipeDokumen="invoice_penjualan"
      title="Upload Invoice Penjualan"
      helperText="Upload foto/scan atau PDF invoice penjualan (pakan ternak / limbah)."
    />
  )
}

// ── Router kelompok ──────────────────────────────────────────────────────────
export function FulfillmentDialogs({ fkp, modal, onClose, flags, products, sjId }: DialogGroupProps) {
  switch (modal) {
    case 'lengkapi_qty_sj': return <SjDialog fkp={fkp} flags={flags} products={products} onClose={onClose} />
    case 'lengkapi_rekening': return <RekeningDialog fkp={fkp} onClose={onClose} />
    case 'terbitkan_invoice': return <InvoiceDialog fkp={fkp} onClose={onClose} />
    case 'proses_finance': return <ProsesFinanceDialog fkp={fkp} onClose={onClose} />
    case 'teruskan_warehouse': return <TeruskanWarehouseDialog fkp={fkp} onClose={onClose} />
    case 'sj_ship': return <SjShipDialog fkp={fkp} sjId={sjId} onClose={onClose} />
    case 'upload_ba_signed': return <UploadBaDialog fkp={fkp} onClose={onClose} />
    case 'upload_invoice_penjualan': return <UploadInvoicePenjualanDialog fkp={fkp} onClose={onClose} />
    default: return null
  }
}