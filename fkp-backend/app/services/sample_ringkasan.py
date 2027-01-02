"""
Satu-satunya tempat aturan "barang FKP dikirim ke SPP". Dihitung dari sample
shipment, tidak disimpan di BAPKP. Fungsi murni (tanpa DB) agar mudah diuji.

  tidak    : belum ada yang diterima warehouse
  seluruh  : kemasan UTUH yang diterima >= qty keluhan, untuk semua item
  sebagian : selain itu (sampel dan/atau sebagian kemasan)
"""
from app.models.fkp import SampleStatus
from app.models.sample import JenisKiriman
from app.schemas.bapkp import RingkasanPengiriman

STATUS_DITERIMA = {
    SampleStatus.RECEIVED_BY_WAREHOUSE, SampleStatus.FORWARDED_TO_QC,
    SampleStatus.UNDER_QC_REVIEW, SampleStatus.EXAMINED,
}
STATUS_DI_JALAN = {SampleStatus.SHIPPED, SampleStatus.DELIVERED}


def _diterima(s) -> int:
    if s.status not in STATUS_DITERIMA:
        return 0
    return s.qty_sample if s.qty_diterima is None else s.qty_diterima


def ringkas_pengiriman(items, shipments) -> tuple[RingkasanPengiriman, dict]:
    """
    items     : FkpItem dengan relasi product sudah dimuat
    shipments : semua SampleShipment milik FKP
    return    : (ringkasan FKP, {item_id: {"ada_kiriman", "dalam_pengiriman"}})
    """
    aktif = [s for s in shipments if s.status != SampleStatus.CANCELLED]
    per_item, rincian, utuh_lengkap, total = {}, [], [], 0

    for item in items:
        milik = [s for s in aktif if s.fkp_item_id == item.id]
        utuh = sum(_diterima(s) for s in milik if s.jenis_kiriman == JenisKiriman.UTUH)
        sampel = sum(_diterima(s) for s in milik if s.jenis_kiriman == JenisKiriman.SAMPEL)
        total += utuh + sampel
        utuh_lengkap.append(utuh >= item.qty)
        per_item[item.id] = {
            "ada_kiriman": bool(milik),
            "dalam_pengiriman": not (utuh + sampel) and any(s.status in STATUS_DI_JALAN for s in milik),
        }

        bagian = []
        if utuh:
            bagian.append(f"utuh {utuh}/{item.qty} {item.jenis_kemasan or ''}".strip())
        if sampel:
            bagian.append(f"sampel {sampel}")
        if bagian:
            nama = f"{item.product.nama_produk}: " if len(items) > 1 and item.product else ""
            rincian.append(nama + ", ".join(bagian))

    if not total:
        status = "tidak"
    elif utuh_lengkap and all(utuh_lengkap):
        status = "seluruh"
    else:
        status = "sebagian"

    hitung = lambda syarat: sum(1 for s in aktif if syarat(s))
    peringatan = [
        f"{n} kiriman {teks}" for n, teks in (
            (hitung(lambda s: s.status in STATUS_DI_JALAN), "masih dalam pengiriman."),
            (hitung(lambda s: s.status == SampleStatus.RECEIVED_BY_WAREHOUSE), "di warehouse, belum diserahkan ke QC."),
            (hitung(lambda s: s.status in STATUS_DITERIMA and _diterima(s) < s.qty_sample), "diterima kurang dari yang dikirim."),
        ) if n
    ]

    return RingkasanPengiriman(
        status=status, rincian="; ".join(rincian) or None, peringatan=peringatan,
    ), per_item
