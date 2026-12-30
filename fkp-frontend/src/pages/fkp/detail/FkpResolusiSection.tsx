import type { ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useSuratJalanList, warehouseKeys } from '@/hooks/useWarehouse'
import { openAuthenticatedFile } from '@/hooks/useAuthenticatedImage'
import { useAuthStore } from '@/store/authStore'
import { warehouseApi } from '@/api/warehouse'
import { financeApi } from '@/api/finance'
import { formatDateTime, formatRupiah } from '@/lib/utils'
import { TIPE_RESOLUSI_LABEL, METODE_PENANGANAN_LABEL, SURAT_JALAN_STATUS_LABEL } from '@/types'
import type { FkpDetail } from '@/types'
import InfoRow from '@/components/fkp/InfoRow'
import { useFkpRunner } from './useFkpRunner'
import type { FkpFlags, OnOpen } from './fkpDetailRules'

// Baris dokumen: judul + keterangan di kiri, aksi di kanan.
function BarisDokumen({ judul, keterangan, aksi }: {
  judul: string
  keterangan: string
  aksi?: ReactNode
}) {
  return (
    <div className="flex items-center justify-between gap-3 py-2">
      <div className="min-w-0">
        <p className="truncate text-sm font-medium text-gray-800 dark:text-gray-100">{judul}</p>
        <p className="text-xs text-gray-500 dark:text-gray-400">{keterangan}</p>
      </div>
      {aksi}
    </div>
  )
}

const boxDokumen = 'mt-4 border-t border-gray-100 pt-3 dark:border-gray-700'

// Info invoice potong_tagihan — dipakai di kartu Resolusi dan kartu Aksi.
export function InvoiceInfo({ fkp, flags }: { fkp: FkpDetail; flags: FkpFlags }) {
  const token = useAuthStore((s) => s.token)
  const { invoiceDoc } = flags
  if (!invoiceDoc) return null

  return (
    <div className={boxDokumen}>
      <BarisDokumen
        judul={`Invoice ${invoiceDoc.nomor_dokumen}`}
        keterangan={fkp.resolution?.tanggal_proses_finance
          ? 'Pembayaran sudah dikonfirmasi ditransfer'
          : 'Menunggu konfirmasi pembayaran'}
        aksi={(
          <button
            type="button"
            className="btn-outline btn-sm whitespace-nowrap"
            onClick={() => openAuthenticatedFile(financeApi.invoicePdfPath(fkp.id, invoiceDoc.id), token)}
          >
            Unduh PDF
          </button>
        )}
      />
    </div>
  )
}

// Status invoice penjualan (wajib untuk pakan ternak / limbah).
export function InvoicePenjualanInfo({ fkp }: { fkp: FkpDetail }) {
  const token = useAuthStore((s) => s.token)
  const metode = fkp.resolution?.metode_penanganan_fisik
  const files = fkp.attachments.filter((a) => a.tipe_dokumen === 'invoice_penjualan')
  const wajib = metode === 'dijual_pakan_ternak' || metode === 'dijual_limbah'
  if (!wajib && files.length === 0) return null

  return (
    <div className={boxDokumen}>
      <p className="text-xs font-medium text-gray-500 dark:text-gray-400">Invoice Penjualan</p>
      {files.length === 0
        ? <p className="py-2 text-sm text-gray-800 dark:text-gray-100">Belum diupload</p>
        : files.map((f) => (
          <BarisDokumen
            key={f.id}
            judul={f.nama_file}
            keterangan={`Diupload ${formatDateTime(f.uploaded_at)}`}
            aksi={(
              <button type="button" className="btn-outline btn-sm"
                onClick={() => openAuthenticatedFile(f.url, token)}>
                Buka
              </button>
            )}
          />
        ))}
    </div>
  )
}

export function FkpResolusiSection({
  fkp, flags, onOpen,
}: { fkp: FkpDetail; flags: FkpFlags; onOpen: OnOpen }) {
  const token = useAuthStore((s) => s.token)
  const qc = useQueryClient()
  const { runAction, isConfirming } = useFkpRunner({ id: fkp.id })
  const { data: suratJalanList = [] } = useSuratJalanList(fkp.id)
  const {
    tipeResolusiAktif, resolusiTerkunci, canEditResolusi, bisaKelolaSj, bisaBuatSj,
    canIsiPenangananFisik, canUploadInvoicePenjualan,
  } = flags
  const res = fkp.resolution

  const jalankanSj = (aksi: () => Promise<unknown>, pesan: string) =>
    runAction(async () => {
      await aksi()
      await qc.invalidateQueries({ queryKey: warehouseKeys.list(fkp.id) })
    }, pesan)

  return (
    <>
      {/* Resolusi */}
      {res && (
        <div className="card">
          <div className="card-header">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-semibold">
                Resolusi yang Diusulkan
                {resolusiTerkunci && (
                  <span className="ml-2 text-xs font-normal text-gray-500 dark:text-gray-400">Terkunci</span>
                )}
              </h2>
              <div className="flex flex-wrap gap-2">
                {canUploadInvoicePenjualan && (
                  <button onClick={() => onOpen('upload_invoice_penjualan')} className="btn-outline btn-sm">
                    Upload Invoice Penjualan
                  </button>
                )}
                {canIsiPenangananFisik && (
                  <button onClick={() => onOpen('isi_penanganan_fisik')} className="btn-outline btn-sm">
                    {res.metode_penanganan_fisik ? 'Ubah' : 'Isi'} Penanganan Fisik
                  </button>
                )}
                {canEditResolusi && (
                  <button onClick={() => onOpen('buat_resolusi')} className="btn-outline btn-sm">
                    Edit Resolusi
                  </button>
                )}
              </div>
            </div>
          </div>
          <div className="card-body">
            <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm">
              <InfoRow label="Tipe Kompensasi" value={TIPE_RESOLUSI_LABEL[res.tipe_resolusi] ?? res.tipe_resolusi} />
              <InfoRow label="Penanganan Fisik" value={res.metode_penanganan_fisik
                ? METODE_PENANGANAN_LABEL[res.metode_penanganan_fisik] ?? res.metode_penanganan_fisik
                : 'Belum ditentukan'} />
              {res.detail_penanganan && <InfoRow label="Detail Penanganan" value={res.detail_penanganan} />}
              {res.persentase_kompensasi_disetujui != null && (
                <InfoRow label="Persentase Kompensasi" value={`${res.persentase_kompensasi_disetujui}%`} />
              )}
              {res.nilai_nota_penjualan != null && (
                <InfoRow label="Nilai Nota Penjualan" value={formatRupiah(res.nilai_nota_penjualan)} />
              )}
              {res.nilai_cashback != null && (
                <InfoRow label="Nilai Cashback" value={formatRupiah(res.nilai_cashback)} />
              )}
              {res.nama_bank && <InfoRow label="Bank" value={res.nama_bank} />}
              {res.nomor_rekening && <InfoRow label="No. Rekening" value={res.nomor_rekening} mono />}
              {res.atas_nama && <InfoRow label="Atas Nama" value={res.atas_nama} />}
              {res.nomor_do && <InfoRow label="Nomor DO" value={res.nomor_do} mono />}
              {res.ekspedisi && <InfoRow label="Ekspedisi" value={res.ekspedisi} />}
              {res.resi_pengiriman && <InfoRow label="No. Resi" value={res.resi_pengiriman} mono />}
              {res.lokasi_pemusnahan && <InfoRow label="Lokasi Pemusnahan" value={res.lokasi_pemusnahan} />}
              {res.diteruskan_ke_warehouse && (
                <InfoRow
                  label="Diteruskan ke Warehouse"
                  value={res.tanggal_diteruskan_ke_warehouse
                    ? formatDateTime(res.tanggal_diteruskan_ke_warehouse)
                    : 'Ya'}
                />
              )}
              {res.keterangan && (
                <div className="col-span-2">
                  <p className="mb-1 text-xs font-medium text-gray-500 dark:text-gray-400">Keterangan</p>
                  <p className="text-sm text-gray-800 dark:text-gray-100">{res.keterangan}</p>
                </div>
              )}
            </dl>

            {tipeResolusiAktif === 'potong_tagihan' && <InvoiceInfo fkp={fkp} flags={flags} />}
            <InvoicePenjualanInfo fkp={fkp} />
          </div>
        </div>
      )}

      {/* tukar_barang: daftar Surat Jalan (barang pengganti) */}
      {tipeResolusiAktif === 'tukar_barang' && ['accepted', 'in_process', 'closed'].includes(fkp.status) && (
        <div className="card">
          <div className="card-header">
            <h2 className="font-semibold">Surat Jalan (Barang Pengganti) ({suratJalanList.length})</h2>
          </div>
          <div className="card-body space-y-3">
            {suratJalanList.length === 0 && (
              <p className="text-sm text-gray-500 dark:text-gray-400">Belum ada Surat Jalan dibuat.</p>
            )}
            {suratJalanList.map((sj) => (
              <div key={sj.id} className="space-y-2 rounded-lg border border-gray-200 p-3 dark:border-gray-700">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-gray-800 dark:text-gray-100">{sj.nomor_surat_jalan}</p>
                    <p className="text-xs text-gray-500 dark:text-gray-400">
                      {sj.nama_penerima} · {formatDateTime(sj.tanggal_surat_jalan)}
                    </p>
                  </div>
                  <span className="text-xs text-gray-600 dark:text-gray-300">
                    {SURAT_JALAN_STATUS_LABEL[sj.status]}
                  </span>
                </div>
                <ul className="list-inside list-disc text-xs text-gray-600 dark:text-gray-300">
                  {sj.items.map((it) => (
                    <li key={it.id}>{it.nama_produk} — {it.qty} {it.satuan}</li>
                  ))}
                </ul>
                {bisaKelolaSj && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {sj.status === 'draft' && (
                      <button
                        type="button"
                        className="btn-primary btn-sm"
                        disabled={isConfirming}
                        onClick={() => jalankanSj(
                          () => warehouseApi.issue(fkp.id, sj.id),
                          'Surat Jalan berhasil diterbitkan.',
                        )}
                      >
                        Terbitkan (Download PDF)
                      </button>
                    )}
                    {sj.status === 'issued' && (
                      <button className="btn-primary btn-sm" onClick={() => onOpen('sj_ship', { sjId: sj.id })}>
                        Tandai Dikirim
                      </button>
                    )}
                    {sj.status === 'shipped' && (
                      <button
                        type="button"
                        className="btn-primary btn-sm"
                        disabled={isConfirming}
                        onClick={() => jalankanSj(
                          () => warehouseApi.confirmDelivery(fkp.id, sj.id),
                          'Penerimaan Surat Jalan dikonfirmasi.',
                        )}
                      >
                        Konfirmasi Diterima
                      </button>
                    )}
                    {sj.url_pdf && (
                      <button
                        className="btn-outline btn-sm"
                        onClick={() => openAuthenticatedFile(warehouseApi.pdfPath(fkp.id, sj.id), token)}
                      >
                        PDF
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))}
            {fkp.status === 'in_process' && bisaBuatSj && (
              <button className="btn-outline w-full" onClick={() => onOpen('lengkapi_qty_sj')}>
                Tambah Surat Jalan (Kirim Bertahap)
              </button>
            )}
          </div>
        </div>
      )}
    </>
  )
}