import { CheckCircle2, Edit2, Download, Truck, Plus } from 'lucide-react'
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

// Info invoice potong_tagihan — dipakai di kartu Resolusi dan kartu Aksi.
export function InvoiceInfo({ fkp, flags }: { fkp: FkpDetail; flags: FkpFlags }) {
  const token = useAuthStore((s) => s.token)
  const { invoiceDoc } = flags
  if (!invoiceDoc) return null
  return (
    <div className="mt-4 p-3 bg-emerald-50 border border-emerald-200 rounded-lg">
      <div className="flex items-center justify-between gap-3">
        <div className="text-xs text-emerald-800">
          <p className="font-semibold">📄 Invoice {invoiceDoc.nomor_dokumen}</p>
          <p className="text-emerald-600">
            {fkp.resolution?.tanggal_proses_finance
              ? 'Pembayaran sudah dikonfirmasi ditransfer'
              : 'Menunggu konfirmasi pembayaran'}
          </p>
        </div>
        <button
          type="button"
          className="btn-outline btn-sm flex items-center gap-1.5 whitespace-nowrap"
          onClick={() => openAuthenticatedFile(financeApi.invoicePdfPath(fkp.id, invoiceDoc.id), token)}
        >
          <Download className="w-3.5 h-3.5" /> Unduh PDF
        </button>
      </div>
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
  const { tipeResolusiAktif, resolusiTerkunci, canEditResolusi, bisaKelolaSj, bisaBuatSj, canIsiPenangananFisik } = flags
  const res = fkp.resolution

  return (
    <>
      {/* Resolusi */}
      {res && (
        <div className="card border-l-4 border-l-emerald-400">
          <div className="card-header">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-500" /> Resolusi yang Diusulkan
                {resolusiTerkunci && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full
                         text-xs bg-gray-100 text-gray-500 border border-gray-200">
                    🔒 Terkunci
                  </span>
                )}
              </h2>
              <div className="flex gap-2">
                {canIsiPenangananFisik && (
                  <button onClick={() => onOpen('isi_penanganan_fisik')} className="btn-outline btn-sm">
                    {res.metode_penanganan_fisik ? 'Ubah' : 'Isi'} Penanganan Fisik
                  </button>
                )}
                {canEditResolusi && (
                <button onClick={() => onOpen('buat_resolusi')} className="btn-outline btn-sm flex items-center gap-1.5">
                  <Edit2 className="w-3.5 h-3.5" /> Edit Resolusi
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
              {res.nilai_cashback && <InfoRow label="Nilai Cashback" value={formatRupiah(res.nilai_cashback)} />}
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
                  <p className="text-xs font-medium text-gray-500 mb-1">Keterangan</p>
                  <p className="text-sm text-gray-800">{res.keterangan}</p>
                </div>
              )}
            </dl>

            {/* potong_tagihan: info invoice yang sudah diterbitkan */}
            {tipeResolusiAktif === 'potong_tagihan' && <InvoiceInfo fkp={fkp} flags={flags} />}
          </div>
        </div>
      )}

      {/* tukar_barang: daftar Surat Jalan (barang pengganti) */}
      {tipeResolusiAktif === 'tukar_barang' && ['accepted', 'in_process', 'closed'].includes(fkp.status) && (
        <div className="card">
          <div className="card-header">
            <h2 className="font-semibold flex items-center gap-2">
              <Truck className="w-4 h-4 text-secondary-700" /> Surat Jalan (Barang Pengganti) ({suratJalanList.length})
            </h2>
          </div>
          <div className="card-body space-y-3">
            {suratJalanList.length === 0 && (
              <p className="text-sm text-gray-500">Belum ada Surat Jalan dibuat.</p>
            )}
            {suratJalanList.map((sj) => (
              <div key={sj.id} className="p-3 rounded-xl border border-gray-200 space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div>
                    <p className="text-sm font-semibold text-gray-800">{sj.nomor_surat_jalan}</p>
                    <p className="text-xs text-gray-500">
                      {sj.nama_penerima} · {formatDateTime(sj.tanggal_surat_jalan)}
                    </p>
                  </div>
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs bg-brand-50 text-brand-700 border border-brand-200">
                    {SURAT_JALAN_STATUS_LABEL[sj.status]}
                  </span>
                </div>
                <ul className="text-xs text-gray-600 list-disc list-inside">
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
                        onClick={() => runAction(async () => {
                          await warehouseApi.issue(fkp.id, sj.id)
                          await qc.invalidateQueries({ queryKey: warehouseKeys.list(fkp.id) })
                        })}
                      >
                        Terbitkan (Generate PDF)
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
                        onClick={() => runAction(async () => {
                          await warehouseApi.confirmDelivery(fkp.id, sj.id)
                          await qc.invalidateQueries({ queryKey: warehouseKeys.list(fkp.id) })
                        })}
                      >
                        Konfirmasi Diterima
                      </button>
                    )}
                    {sj.url_pdf && (
                      <button
                        className="btn-outline btn-sm flex items-center gap-1.5"
                        onClick={() => openAuthenticatedFile(warehouseApi.pdfPath(fkp.id, sj.id), token)}
                      >
                        <Download className="w-3.5 h-3.5" /> PDF
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))}
            {fkp.status === 'in_process' && bisaBuatSj && (
              <button className="btn-outline w-full" onClick={() => onOpen('lengkapi_qty_sj')}>
                <Plus className="w-4 h-4" /> Tambah Surat Jalan (Kirim Bertahap)
              </button>
            )}
          </div>
        </div>
      )}
    </>
  )
}
