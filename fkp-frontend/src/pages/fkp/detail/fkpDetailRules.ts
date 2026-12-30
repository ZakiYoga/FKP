/* eslint-disable @typescript-eslint/no-explicit-any */
// Aturan alur FkpDetailPage — fungsi murni, tanpa React/API, bisa dites.
// Setiap turunan yang mencerminkan backend diberi komentar fungsi BE padanannya.

import type { FkpDetail, FkpItem } from '@/types'
import { SAMPLE_STATUS_TERMINAL } from '@/types'
import type { useProducts } from '@/hooks/useFkp'
import type { useKodeRole } from '@/store/authStore'
import { hitungTotalQtyJalur, BATAS_QTY_DIREKTUR } from '@/lib/fkpUtils'
import { cekCampurKemasan } from '@/lib/kemasan'
import { LAB_QC_STATUSES, LAB_QC_EDIT_ROLES } from '@/constants/labQc'

// ── Tipe ─────────────────────────────────────────────────────────────────────

export type ModalTipe =
  | 'submit' | 'apsm_review' | 'admin_ho_review'
  | 'rsm_investigasi_ok' | 'rsm_investigasi_tolak'
  | 'qc_investigasi'
  | 'qc_catatan_paralel'
  | 'buat_resolusi'
  | 'request_resolusi_approval'
  | 'rsm_resolusi_ok' | 'rsm_resolusi_tolak'
  | 'rsm_final_ok' | 'rsm_final_tolak'
  | 'direktur_ok' | 'direktur_tolak'
  | 'set_qty_disetujui'
  | 'teruskan_warehouse'
  | 'lengkapi_qty_sj'
  | 'lengkapi_rekening'
  | 'terbitkan_invoice'
  | 'proses_finance' | 'sj_ship'
  | 'revision' | 'reject' | 'close'
  | 'qr_code'
  | 'upload_ba_signed'
  | 'upload_invoice_penjualan'
  | 'isi_penanganan_fisik'

export type QcItemResult = {
  persentase_disetujui_qc: string
  catatan_qc: string
  alasan_penolakan: string
}

export type KodeRole = ReturnType<typeof useKodeRole>
export type Product = NonNullable<ReturnType<typeof useProducts>['data']>[number]

/** Pembuka modal. `sj_ship` membawa id Surat Jalan lewat payload. */
export type OnOpen = (tipe: ModalTipe, payload?: { sjId?: string }) => void

/** Props yang sama untuk semua kelompok dialog. Dialog hanya merender modal miliknya. */
export type DialogGroupProps = {
  fkp: FkpDetail
  modal: ModalTipe | null
  onClose: () => void
  flags: FkpFlags
  products: Product[]
  sjId?: string | null
}

// ── hitungFlags ──────────────────────────────────────────────────────────────

export function hitungFlags({
  fkp, kodeRole, products, canWrite,
}: {
  fkp: FkpDetail
  kodeRole: KodeRole
  products: Product[]
  canWrite: boolean
}) {
  const canEdit = canWrite && (fkp.status === 'draft' || fkp.status === 'need_revision')

  // Jalur pcs
  const isPcs = fkp.jalur === 'pcs'
  const alasanTolakPcs =
    isPcs && fkp.status === 'rejected'
      ? ([...fkp.status_logs].reverse().find((l) => l.status_baru === 'rejected')?.catatan ?? null)
      : null
  // Campur kemasan pcs vs zak/ball/karton (draft hasil edit bisa saja campuran)
  const campurKemasan = cekCampurKemasan(
    fkp.items,
    Object.fromEntries(products.map((p) => [p.id, p.nama_produk])),
  )

  const totalQtyKlaim = hitungTotalQtyJalur(fkp.items, products)
  // BE: admin_ho_review(). Di 'apsm_reviewed' jalur dihitung dari qty.
  const jalurRsm = fkp.jalur && fkp.status !== 'apsm_reviewed'
    ? fkp.jalur === 'approval_rsm'
    : totalQtyKlaim <= BATAS_QTY_DIREKTUR
  const tipeResolusiAktif = fkp.resolution?.tipe_resolusi
  const metodeFisik = fkp.resolution?.metode_penanganan_fisik

  // BE: buat_resolusi()
  const hasResolusi = !!fkp.resolution
  const statusBuatResolusiRsm =
    jalurRsm && ['apsm_reviewed', 'rsm_approval_final'].includes(fkp.status)
  const canCreateResolusi =
    kodeRole === 'admin_ho' &&
    !fkp.resolution &&
    (fkp.status === 'investigated' || statusBuatResolusiRsm)
  const canEditResolusi =
    kodeRole === 'admin_ho' &&
    !!fkp.resolution &&
    (['investigated', 'rsm_approval_resolusi'].includes(fkp.status) ||
      (jalurRsm && fkp.status === 'apsm_reviewed'))
  // BE: rsm_approve_final() dan sesudahnya — resolusi tidak boleh diubah lagi
  const resolusiTerkunci =
    !!fkp.resolution &&
    ['rsm_approval_final', 'direktur_approval', 'accepted', 'in_process', 'closed', 'rejected']
      .includes(fkp.status)

  const bisaBukaLabQc =
    LAB_QC_EDIT_ROLES.includes(kodeRole) &&
    !isPcs &&
    LAB_QC_STATUSES.includes(fkp.status)
  const bisaQcCatatanParalel =
    kodeRole === 'qc' &&
    jalurRsm &&
    ['rsm_approval_final', 'accepted', 'in_process'].includes(fkp.status)

  // Berita Acara, rekening, invoice
  // BE: close_fkp() — tipe BA bertanda tangan mengikuti tipe_resolusi.
  const tipeBaSigned = tipeResolusiAktif === 'potong_tagihan'
    ? 'berita_acara_pemusnahan'
    : 'berita_acara_pemusnahan_tukar_barang'
  const butuhBaPemusnahan =
    metodeFisik === 'dimusnahkan' &&
    !fkp.attachments.some((a) => a.tipe_dokumen === tipeBaSigned)
  const baDraft = fkp.documents?.find((d) => d.tipe_dokumen === 'berita_acara_pemusnahan') ?? null
  const baSigned = fkp.attachments.filter((a) => a.tipe_dokumen === tipeBaSigned)
  const rekeningTerisi = !!(fkp.resolution?.nama_bank && fkp.resolution?.nomor_rekening && fkp.resolution?.atas_nama)
  const invoiceDoc = fkp.documents?.find((d) => d.tipe_dokumen === 'invoice_potong_tagihan') ?? null

  // BE: close_fkp() — jual pakan ternak / limbah wajib punya invoice penjualan.
  const butuhInvoicePenjualan =
    (metodeFisik === 'dijual_pakan_ternak' || metodeFisik === 'dijual_limbah') &&
    !fkp.attachments.some((a) => a.tipe_dokumen === 'invoice_penjualan')
  // Tetap tampil setelah upload pertama, supaya bisa menambah/mengganti file.
  const canUploadInvoicePenjualan =
    ['admin_ho', 'superadmin'].includes(kodeRole) &&
    ['accepted', 'in_process'].includes(fkp.status) &&
    (metodeFisik === 'dijual_pakan_ternak' || metodeFisik === 'dijual_limbah')

  // Mengelola SJ yang sudah ada (issue / ship / confirm) — admin_ho tetap boleh.
  const bisaKelolaSj = ['admin_ho', 'warehouse', 'superadmin'].includes(kodeRole)
  // CREATE Surat Jalan: warehouse-only (permission warehouse.surat_jalan.create dicabut dari admin_ho).
  const bisaBuatSj = ['warehouse', 'superadmin'].includes(kodeRole)
  const bisaKelolaInvoice = ['admin_ho', 'finance', 'superadmin'].includes(kodeRole)

  const itemsDiterima = fkp.items.filter((item) => item.status_item === 'diterima')
  // .every() pada array kosong = true — tanpa cek panjang, tombol "Teruskan ke Warehouse"
  // ikut aktif padahal tidak ada item yang bisa dikirim.
  const semuaQtyDisetujuiTerisi =
    itemsDiterima.length > 0 && itemsDiterima.every((item) => item.qty_disetujui != null)
  // BE: teruskan_ke_warehouse() — qty terkunci begitu FKP diteruskan ke Warehouse.
  const qtyTerkunci = !!fkp.resolution?.diteruskan_ke_warehouse

  // BE: isi_penanganan_fisik() — hanya jalur RSM, sampai sebelum closed.
  const canIsiPenangananFisik =
    ['admin_ho', 'rsm', 'superadmin'].includes(kodeRole) &&
    !isPcs && hasResolusi &&
    [
      'apsm_reviewed', 'rsm_approval_final', 'investigated', 'rsm_approval_resolusi',
      'direktur_approval', 'accepted', 'in_process',
    ].includes(fkp.status)

  const hasAnyAction =
    canEdit ||
    (fkp.status === 'submitted' && kodeRole === 'apsm') ||
    (fkp.status === 'apsm_reviewed' && kodeRole === 'admin_ho') ||
    (fkp.status === 'rsm_approval_investigasi' && kodeRole === 'rsm') ||
    (fkp.status === 'rsm_approval_final' && kodeRole === 'admin_ho' && canCreateResolusi) ||
    (fkp.status === 'rsm_approval_final' && kodeRole === 'rsm') ||
    (fkp.status === 'in_investigation' && kodeRole === 'qc') ||
    (fkp.status === 'investigated' && kodeRole === 'admin_ho') ||
    (fkp.status === 'rsm_approval_resolusi' && kodeRole === 'rsm') ||
    (fkp.status === 'direktur_approval' && kodeRole === 'direktur') ||
    canCreateResolusi ||
    bisaQcCatatanParalel ||
    bisaBukaLabQc ||
    (fkp.status === 'accepted' && (bisaKelolaSj || bisaKelolaInvoice)) ||
    (fkp.status === 'in_process' && (kodeRole === 'admin_ho' || kodeRole === 'superadmin' || bisaKelolaSj || bisaKelolaInvoice))

  return {
    canEdit, isPcs, alasanTolakPcs, campurKemasan, totalQtyKlaim, jalurRsm, tipeResolusiAktif,
    hasResolusi, statusBuatResolusiRsm, canCreateResolusi, canEditResolusi, resolusiTerkunci,
    bisaBukaLabQc, bisaQcCatatanParalel, butuhBaPemusnahan, baDraft, baSigned, rekeningTerisi,
    invoiceDoc, bisaKelolaSj, bisaBuatSj, bisaKelolaInvoice, itemsDiterima,
    semuaQtyDisetujuiTerisi, qtyTerkunci, hasAnyAction,
    canIsiPenangananFisik, butuhInvoicePenjualan, canUploadInvoicePenjualan,
  }
}

export type FkpFlags = ReturnType<typeof hitungFlags>

// ── Helper yang butuh data tambahan (Surat Jalan / sample) ───────────────────

type SjLike = {
  status: string
  items: Array<{ fkp_item_id?: string | null; qty: number }>
}

/** Sisa kuota qty disetujui per item (null = belum ada qty disetujui). */
export function hitungSisaKuota(fkp: FkpDetail, suratJalanList: SjLike[], itemId: string): number | null {
  const item = fkp.items.find((it) => it.id === itemId)
  if (!item || item.qty_disetujui == null) return null
  const sudahTerkirim = suratJalanList.reduce(
    (sum, sj) =>
      sum + sj.items
        .filter((it) => it.fkp_item_id === itemId)
        .reduce((s, it) => s + it.qty, 0),
    0,
  )
  return item.qty_disetujui - sudahTerkirim
}

/** Peringatan/penghalang saat Tutup FKP. Validasi final ada di close_fkp() (BE). */
export function hitungCloseInfo(fkp: FkpDetail, flags: FkpFlags, suratJalanList: SjLike[]) {
  const closeWarnings: string[] = []
  const closeBlockers: string[] = []
  if (!fkp.resolution?.metode_penanganan_fisik) {
    closeBlockers.push('Penanganan fisik belum diisi (Admin HO atau RSM).')
  }
  if (flags.butuhInvoicePenjualan) {
    closeBlockers.push('Invoice penjualan belum diupload.')
  }
  if (flags.butuhBaPemusnahan) {
    const jenisBa = flags.tipeResolusiAktif === 'potong_tagihan'
      ? 'Pemusnahan'
      : 'Pemusnahan & Tukar Barang'
    closeBlockers.push(`Berita Acara ${jenisBa} yang sudah ditandatangani wajib diupload sebelum FKP ditutup.`)
  }
  if (flags.tipeResolusiAktif === 'tukar_barang') {
    const belumDelivered = suratJalanList.filter((sj) => sj.status !== 'delivered')
    if (belumDelivered.length > 0) {
      closeWarnings.push(`Ada ${belumDelivered.length} Surat Jalan yang belum berstatus "Diterima".`)
    }
  }
  if (flags.tipeResolusiAktif === 'potong_tagihan' && !fkp.resolution?.diproses_finance) {
    closeWarnings.push('Pembayaran cashback belum dikonfirmasi sudah ditransfer.')
  }
  return { closeWarnings, closeBlockers }
}

/** Sample AKTIF (non-terminal) — cermin gate qc_investigasi() di BE. */
export function hitungSampleBelumSelesai<T extends { status: any }>(samples: T[]): T[] {
  return samples.filter((s) => !SAMPLE_STATUS_TERMINAL.includes(s.status))
}

// ── Helper form ──────────────────────────────────────────────────────────────

export const namaProdukItem = (products: Product[], item?: FkpItem) =>
  (item && products.find((p) => p.id === item.product_id)?.nama_produk) ?? 'Produk'

/** Nilai awal qty disetujui per item 'diterima': qty_disetujui kalau ada, kalau tidak qty pengajuan. */
export function qtyAwalItemDiterima(fkp: FkpDetail): Record<string, string> {
  const initial: Record<string, string> = {}
  fkp.items
    .filter((item) => item.status_item === 'diterima')
    .forEach((item) => {
      initial[item.id] = item.qty_disetujui ? String(item.qty_disetujui) : String(item.qty)
    })
  return initial
}

export function buildQcItemResults(fkp: FkpDetail, qcResults: Record<string, QcItemResult>) {
  return fkp.items.map((item) => {
    const r = qcResults[item.id]
    return {
      item_id: item.id,
      persentase_disetujui_qc:
        r && r.persentase_disetujui_qc !== '' ? Number(r.persentase_disetujui_qc) : null,
      catatan_qc: r?.catatan_qc || null,
      alasan_penolakan: r?.alasan_penolakan || null,
    }
  })
}

export function validasiQcPersentase(
  fkp: FkpDetail, qcResults: Record<string, QcItemResult>, products: Product[],
): string | null {
  for (const item of fkp.items) {
    const v = qcResults[item.id]?.persentase_disetujui_qc
    if (v === undefined || v === '') continue
    const n = Number(v)
    if (Number.isNaN(n) || n < 0 || n > 100) {
      return `Persentase ${namaProdukItem(products, item)} harus antara 0 dan 100.`
    }
  }
  return null
}

// ── Qty disetujui saat approval RSM (tukar_barang) ──
export type QtyRsm = { qty: string; alasan: string }

export function qtyAwalRsm(fkp: FkpDetail): Record<string, QtyRsm> {
  return Object.fromEntries(fkp.items.map((i) => [i.id, {
    qty: String(i.qty_disetujui ?? i.qty),
    alasan: i.qty_disetujui === 0 ? (i.alasan_penolakan ?? '') : '',
  }]))
}

export function validasiQtyRsm(
  fkp: FkpDetail, nilai: Record<string, QtyRsm>, products: Product[],
): string | null {
  for (const item of fkp.items) {
    const { qty, alasan } = nilai[item.id]
    const n = Number(qty)
    const nama = namaProdukItem(products, item)
    if (!qty.trim() || !Number.isInteger(n) || n < 0 || n > item.qty) {
      return `Qty ${nama} harus 0 sampai ${item.qty}.`
    }
    if (n === 0 && !alasan.trim()) return `Alasan penolakan ${nama} wajib diisi.`
  }
  if (fkp.items.every((i) => Number(nilai[i.id].qty) === 0)) {
    return 'Semua item bernilai 0. Gunakan tombol Tolak FKP.'
  }
  return null
}

export function buildQtyRsm(fkp: FkpDetail, nilai: Record<string, QtyRsm>) {
  return fkp.items.map((item) => {
    const n = Number(nilai[item.id].qty)
    return {
      item_id: item.id,
      qty_disetujui: n,
      alasan_penolakan: n === 0 ? nilai[item.id].alasan.trim() : null,
    }
  })
}