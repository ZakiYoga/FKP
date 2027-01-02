"""
app/services/bapkp_service.py

Business logic untuk BAPKP (Berita Acara Pemeriksaan Keluhan Pelanggan,
SPP/QC/FORM/25).

CATATAN PENAMAAN: project ini SUDAH punya app/services/berita_acara_pdf_service.py
dengan `build_berita_acara_context()` untuk dokumen BEDA (SPP/QC/FORM 26).
Modul ini memakai `bapkp_service` / `build_bapkp_context()`.

  1. get_bapkp_draft()     -> auto-fill preview dari data FKP yang sudah ada.
  2. create_bapkp()        -> simpan HANYA field BAPKP-only (header saja).
  3. build_bapkp_context() -> dipakai bersama get_bapkp_detail() (API) dan
     bapkp_pdf_service.py (PDF).

── PERMISSION (2 lapis) ────────────────────────────────────────────────────
Lapis 1 (DB-driven): fkp.bapkp.create / fkp.bapkp.update / fkp.bapkp.view
Lapis 2 (hardcode) : fkp_service._ROLE_GLOBAL_ACCESS (apsm ikut diblokir).

── STATUS ──────────────────────────────────────────────────────────────────
QC boleh membuat BAPKP pada {in_investigation, investigated} UNION
STATUS_QC_PARALEL (jalur approval RSM paralel maupun jalur Direktur). Konstanta
tunggal ada di investigasi_qc_service.STATUS_QC_BOLEH_ISI.

── DATA YANG DITURUNKAN ────────────────────────────────────────────────────
BAPKP tidak lagi menyimpan item. Per item, context menurunkan dari FkpItem dan
dari Data Investigasi Komplain (bila ada): tanggal_kadaluarsa (= expired_date),
umur_produk, tanggal_dikirim, lama_di_gudang_spp. BAPKP TIDAK menulis
FkpItem.kondisi_sample. Nama hari pemeriksaan dihitung dari tanggal.
"""

from __future__ import annotations

import re
import logging
import uuid
from datetime import date, datetime, timezone
from typing import Dict, List, Optional
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload
from sqlmodel import select

from app.models.fkp import FkpAttachment, FkpItem, FkpStatus, FkpStatusLog
from app.models.bapkp import FkpBapkp, SumberKetidaksesuaian
from app.models.distributor import Distributor
from app.models.outlet import Outlet
from app.models.sample import SampleShipment
from app.models.user import User

from app.schemas.bapkp import (
    BapkpCreate,
    BapkpUpdate,
    BapkpDraftItem,
    BapkpDraftResponse,
)

from app.services.permission_service import require_permission
from app.services.sample_ringkasan import ringkas_pengiriman
from app.services.pdf_utils import get_user_nama, load_file_base64, nama_hari_id
# Reuse konstanta/helper fkp_service -- jangan duplikasi.
from app.services.fkp_service import _ROLE_GLOBAL_ACCESS, _get_or_404
from app.services.investigasi_qc_service import (
    ROLES_LIHAT_INVESTIGASI,
    STATUS_QC_BOLEH_ISI,
    format_umur_hari,
    get_data_umur_per_item,
    get_saran_bapkp,
)
from app.services.fkp_pdf_service import (
    ambil_ttd_aktif,
    hitung_kondisi_lainnya,
    hitung_total_qty_jalur_tampilan,
    susun_kolom_ttd,
    tentukan_jalur_tampilan,
    terapkan_aturan_apsm_satu_slot,
    _get_user_id_log,
    _get_tanggal_diterima_qc,
)

from app.utils.bapkp_number import generate_nomor_ba

logger = logging.getLogger(__name__)



_RE_SUMBER_LOG = re.compile(r"^\s*Sumber:\s*([A-Za-z_]+)", re.IGNORECASE)


_FOTO_TIPE_MAP: Dict[str, str] = {
    "foto_expired": "expired",
    "foto_keluhan": "keluhan",
    "foto_sample": "keluhan",
    "foto_kode_produksi": "kode_produksi",
}

# Sama dengan status yang boleh QC mengisi data investigasi (satu sumber).
_STATUS_BOLEH_BUAT_BAPKP = set(STATUS_QC_BOLEH_ISI)


# ─── Data-scope guard (Lapis 2, hardcode) ──────────────────────────────────

def _assert_role_boleh_akses_bapkp(kode_role: str) -> None:
    """Role di luar _ROLE_GLOBAL_ACCESS (outlet/distributor/sc_spv/apsm) ditolak."""
    if kode_role not in _ROLE_GLOBAL_ACCESS:
        raise HTTPException(
            status_code=403,
            detail="Role Anda tidak memiliki akses ke Berita Acara Pemeriksaan (BAPKP).",
        )


async def _load_shipments(fkp_id: uuid.UUID, db: AsyncSession) -> List[SampleShipment]:
    r = await db.execute(select(SampleShipment).where(SampleShipment.fkp_id == fkp_id))
    return list(r.scalars().all())


def _hitung_tenggat_terpenuhi(
    tanggal_pengajuan: Optional[date], tanggal_diterima_qc: Optional[date]
) -> Optional[bool]:
    """< 1 minggu dari tanggal keluhan sampai tanggal_diterima_qc -> terpenuhi. Dihitung, tidak disimpan."""
    if not tanggal_pengajuan or not tanggal_diterima_qc:
        return None
    return (tanggal_diterima_qc - tanggal_pengajuan).days < 7

def _validasi_urutan_tanggal(
    pengajuan: Optional[datetime], diterima: Optional[date], periksa: Optional[date]
) -> None:
    """tanggal keluhan <= diterima QC <= pemeriksaan (yang kosong dilewati)."""
    urutan = [
        ("tanggal keluhan", pengajuan.date() if pengajuan else None),
        ("tanggal diterima QC", diterima),
        ("tanggal pemeriksaan", periksa),
    ]
    terisi = [(n, t) for n, t in urutan if t is not None]
    for (nama_a, a), (nama_b, b) in zip(terisi, terisi[1:]):
        if b < a:
            raise HTTPException(
                status_code=422, detail=f"{nama_b} tidak boleh lebih awal dari {nama_a}."
            )


def parse_sumber_dari_catatan(catatan: Optional[str]) -> Optional[str]:
    """'Sumber: internal. ...' -> 'internal'. Nilai tak dikenal / 'None' -> None."""
    if not catatan:
        return None
    m = _RE_SUMBER_LOG.match(catatan)
    nilai = m.group(1).lower() if m else None
    return nilai if nilai in SumberKetidaksesuaian.ALL else None


async def _sumber_dari_log_investigasi(fkp_id: uuid.UUID, db: AsyncSession) -> Optional[str]:
    catatan = (
        await db.execute(
            select(FkpStatusLog.catatan)
            .where(FkpStatusLog.fkp_id == fkp_id, FkpStatusLog.status_baru == FkpStatus.INVESTIGATED)
            .order_by(FkpStatusLog.changed_at.desc())
            .limit(1)
        )
    ).scalar_one_or_none()
    return parse_sumber_dari_catatan(catatan)

# ═════════════════════════════════════════════════════════════════════════
# DRAFT -- auto-fill sebelum create
# ═════════════════════════════════════════════════════════════════════════

async def get_bapkp_draft(
    fkp_id: uuid.UUID, user: User, kode_role: str, db: AsyncSession
) -> BapkpDraftResponse:
    await require_permission(kode_role, "fkp.bapkp.view", db)
    _assert_role_boleh_akses_bapkp(kode_role)

    fkp = await _get_or_404(fkp_id, db)

    outlet = None
    if fkp.outlet_id:
        r = await db.execute(select(Outlet).where(Outlet.id == fkp.outlet_id))
        outlet = r.scalar_one_or_none()

    distributor = None
    if fkp.distributor_id:
        r = await db.execute(select(Distributor).where(Distributor.id == fkp.distributor_id))
        distributor = r.scalar_one_or_none()

    r = await db.execute(
        select(FkpItem)
        .where(FkpItem.fkp_id == fkp_id)
        .options(selectinload(FkpItem.product))
        .order_by(FkpItem.created_at)
    )
    items = r.scalars().all()

    r_bapkp = await db.execute(select(FkpBapkp).where(FkpBapkp.fkp_id == fkp_id))
    bapkp_existing = r_bapkp.scalar_one_or_none()

    draft_items = [
        BapkpDraftItem(
            fkp_item_id=item.id,
            nama_produk=item.product.nama_produk if item.product else "\u2014",
            jenis_kemasan=item.jenis_kemasan or (item.product.jenis_kemasan if item.product else None),
            batch_number=item.batch_number,
            qty=item.qty,
            expired_date=item.expired_date,
            deskripsi_keluhan=item.deskripsi_keluhan,
            ada_sample_keluhan=item.ada_sample_keluhan,
            kondisi_sample=item.kondisi_sample,
        )
        for item in items
    ]

    # Data investigasi internal: hanya untuk role yang boleh melihatnya.
    tgl_investigasi, catatan_saran = None, None
    if kode_role in ROLES_LIHAT_INVESTIGASI:
        tgl_investigasi, catatan_saran = await get_saran_bapkp(fkp_id, db)
    diterima = await _get_tanggal_diterima_qc(db, fkp)

    pengiriman, _ = ringkas_pengiriman(items, await _load_shipments(fkp_id, db))

    return BapkpDraftResponse(
        pengiriman=pengiriman,
        tanggal_diterima_qc_disarankan=diterima.date() if isinstance(diterima, datetime) else diterima,
        tanggal_pemeriksaan_disarankan=tgl_investigasi,
        catatan_pemeriksaan_disarankan=catatan_saran,
        fkp_id=fkp.id,
        nomor_fkp=fkp.nomor_fkp,
        tanggal_pengajuan=fkp.tanggal_pengajuan.date() if fkp.tanggal_pengajuan else None,
        prioritas=fkp.prioritas,
        outlet_nama=outlet.nama_toko if outlet else None,
        outlet_alamat=outlet.alamat_lengkap if outlet else None,
        outlet_no_hp=outlet.no_hp if outlet else None,
        outlet_email=outlet.email if outlet else None,
        distributor_nama=distributor.nama_perusahaan if distributor else None,
        items=draft_items,
        nomor_ba_disarankan=await generate_nomor_ba(db),
        sudah_ada_bapkp=bapkp_existing is not None,
        sumber_ketidaksesuaian_disarankan=await _sumber_dari_log_investigasi(fkp_id, db),
    )


# ═════════════════════════════════════════════════════════════════════════
# CREATE
# ═════════════════════════════════════════════════════════════════════════

async def create_bapkp(
    fkp_id: uuid.UUID, data: BapkpCreate, user: User, kode_role: str, db: AsyncSession
) -> FkpBapkp:
    await require_permission(kode_role, "fkp.bapkp.create", db)
    _assert_role_boleh_akses_bapkp(kode_role)

    fkp = await _get_or_404(fkp_id, db)

    if fkp.status not in _STATUS_BOLEH_BUAT_BAPKP:
        raise HTTPException(
            status_code=400,
            detail=(
                f"BAPKP hanya bisa dibuat saat FKP berstatus salah satu dari "
                f"{sorted(_STATUS_BOLEH_BUAT_BAPKP)}. Status saat ini: '{fkp.status}'."
            ),
        )

    r_existing = await db.execute(select(FkpBapkp).where(FkpBapkp.fkp_id == fkp_id))
    if r_existing.scalar_one_or_none():
        raise HTTPException(
            status_code=400,
            detail="FKP ini sudah memiliki BAPKP. Gunakan endpoint update (PATCH) untuk mengubahnya.",
        )

    _validasi_urutan_tanggal(fkp.tanggal_pengajuan, data.tanggal_diterima_qc, data.tanggal_pemeriksaan)

    nomor_ba = data.nomor_ba or await generate_nomor_ba(db)

    bapkp = FkpBapkp(
        fkp_id=fkp_id,
        nomor_ba=nomor_ba,
        tanggal_pemeriksaan=data.tanggal_pemeriksaan,
        tanggal_diterima_qc=data.tanggal_diterima_qc,
        catatan_pemeriksaan=data.catatan_pemeriksaan,
        sumber_ketidaksesuaian=data.sumber_ketidaksesuaian,
        kesimpulan=data.kesimpulan,
        dibuat_oleh=user.id,
    )
    db.add(bapkp)

    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise HTTPException(
            status_code=409,
            detail="Nomor BA atau BAPKP untuk FKP ini bentrok dengan data lain (kemungkinan race condition), silakan coba lagi.",
        )

    return await _load_bapkp_or_404(fkp_id, db)


# ═════════════════════════════════════════════════════════════════════════
# UPDATE
# ═════════════════════════════════════════════════════════════════════════

async def update_bapkp(
    fkp_id: uuid.UUID, data: BapkpUpdate, user: User, kode_role: str, db: AsyncSession
) -> FkpBapkp:
    await require_permission(kode_role, "fkp.bapkp.update", db)
    _assert_role_boleh_akses_bapkp(kode_role)

    bapkp = await _load_bapkp_or_404(fkp_id, db)
    

    # Tidak ada cek pembuat: QC mana pun yang punya permission fkp.bapkp.update
    # boleh mengubah BAPKP (kerja tim). update_bapkp tanpa gate status.
    #
    # Partial update: hanya field yang dikirim klien (model_fields_set) yang
    # diubah. Field yang tidak dikirim dibiarkan. Field yang dikirim null
    # ditolak, karena keempat field ini tidak boleh dikosongkan setelah BAPKP
    # dibuat (selaras dengan aturan di frontend, bapkpForm.buildUpdatePayload).
    for field in ("tanggal_pemeriksaan", "tanggal_diterima_qc", "catatan_pemeriksaan", "sumber_ketidaksesuaian"):
        if field not in data.model_fields_set:
            continue
        value = getattr(data, field)
        if value is None:
            raise HTTPException(
                status_code=422,
                detail=f"{field} tidak dapat dikosongkan setelah BAPKP dibuat.",
            )
        setattr(bapkp, field, value)
    # Field opsional: boleh dikosongkan (null).
    if "kesimpulan" in data.model_fields_set:
        bapkp.kesimpulan = data.kesimpulan

    if data.model_fields_set & {"tanggal_pemeriksaan", "tanggal_diterima_qc"}:
        fkp = await _get_or_404(fkp_id, db)
        _validasi_urutan_tanggal(
            fkp.tanggal_pengajuan, bapkp.tanggal_diterima_qc, bapkp.tanggal_pemeriksaan
        )
    bapkp.updated_at = datetime.now(timezone.utc)
    db.add(bapkp)

    await db.commit()
    return await _load_bapkp_or_404(fkp_id, db)


# ═════════════════════════════════════════════════════════════════════════
# LOAD HELPERS
# ═════════════════════════════════════════════════════════════════════════

async def _load_bapkp_or_404(fkp_id: uuid.UUID, db: AsyncSession) -> FkpBapkp:
    r = await db.execute(select(FkpBapkp).where(FkpBapkp.fkp_id == fkp_id))
    bapkp = r.scalar_one_or_none()
    if not bapkp:
        raise HTTPException(status_code=404, detail="BAPKP untuk FKP ini belum dibuat.")
    return bapkp


# ═════════════════════════════════════════════════════════════════════════
# CONTEXT GABUNGAN (dipakai API detail & PDF service)
# ═════════════════════════════════════════════════════════════════════════

async def build_bapkp_context(fkp_id: uuid.UUID, db: AsyncSession, upload_dir: str = "uploads", untuk_pdf: bool = False) -> Dict:
    """
    Gabungkan data FKP (outlet, distributor, item asli) + data BAPKP + data umur
    dari Data Investigasi Komplain jadi 1 dict context untuk response API dan
    template Jinja2 BAPKP.

    Per item (iterasi FkpItem langsung), key yang dijaga agar template tetap jalan:
      tanggal_kadaluarsa (= FkpItem.expired_date), umur_produk ("N hari" =
      umur saat investigasi), tanggal_dikirim, lama_di_gudang_spp ("N hari" =
      umur di gudang). Nilainya None bila data investigasi belum ada.
    """
    fkp = await _get_or_404(fkp_id, db)
    bapkp = await _load_bapkp_or_404(fkp_id, db)

    outlet = None
    if fkp.outlet_id:
        r = await db.execute(select(Outlet).where(Outlet.id == fkp.outlet_id))
        outlet = r.scalar_one_or_none()

    distributor = None
    if fkp.distributor_id:
        r = await db.execute(select(Distributor).where(Distributor.id == fkp.distributor_id))
        distributor = r.scalar_one_or_none()

    r = await db.execute(
        select(FkpItem)
        .where(FkpItem.fkp_id == fkp_id)
        .options(selectinload(FkpItem.product))
        .order_by(FkpItem.created_at, FkpItem.id)
    )
    fkp_items: List[FkpItem] = list(r.scalars().all())

    r_att = await db.execute(select(FkpAttachment).where(FkpAttachment.fkp_id == fkp_id))
    att_by_item: Dict[uuid.UUID, List[FkpAttachment]] = {}
    for att in r_att.scalars().all():
        if att.fkp_item_id:
            att_by_item.setdefault(att.fkp_item_id, []).append(att)

    umur_per_item = await get_data_umur_per_item(fkp_id, db)

    pengiriman, kiriman_per_item = ringkas_pengiriman(fkp_items, await _load_shipments(fkp_id, db))

    merged_items: List[Dict] = []
    for src in fkp_items:
        item_attachments = att_by_item.get(src.id, [])
        foto_types = {
            _FOTO_TIPE_MAP[a.tipe_dokumen]
            for a in item_attachments
            if a.tipe_dokumen in _FOTO_TIPE_MAP
        }
        umur = umur_per_item.get(src.id, {})

        # Reuse logika fkp_pdf_service (bukan salinan): kemasan_plastik / lainnya
        # dicentang di "Lainnya" dengan teks yang benar.
        kondisi_lainnya_aktif, kondisi_lainnya_teks = hitung_kondisi_lainnya(
            src.kondisi_sample, src.kondisi_sample_lainnya
        )

        lampiran: List[Dict] = []
        for a in item_attachments:
            b64 = load_file_base64(upload_dir, a.url)
            if not b64:  # file hilang di disk: lewati (hindari gambar rusak "base64,None")
                logger.warning("Lampiran BAPKP tidak ditemukan di disk: url=%s", a.url)
                continue
            lampiran.append({"tipe_dokumen": a.tipe_dokumen, "keterangan": a.keterangan, "base64": b64})

        merged_items.append({
            "id": str(src.id),
            "nama_produk": src.product.nama_produk if src.product else "\u2014",
            "jenis_kemasan": src.jenis_kemasan or (src.product.jenis_kemasan if src.product else None),
            "qty": src.qty,
            "batch_number": src.batch_number,
            "deskripsi_keluhan": src.deskripsi_keluhan,
            "ada_sample_keluhan": src.ada_sample_keluhan,
            # Keterangan pelapor ATAU sudah ada kiriman yang didaftarkan.
            "ada_sample": src.ada_sample_keluhan == "ada" or kiriman_per_item[src.id]["ada_kiriman"],
            "sample_dalam_pengiriman": kiriman_per_item[src.id]["dalam_pengiriman"],
            # kondisi KEMASAN sample menurut pelapor (FkpItem); BAPKP tidak menulisnya.
            "kondisi_sample": src.kondisi_sample,
            "kondisi_lainnya_aktif": kondisi_lainnya_aktif,
            "kondisi_lainnya_teks": kondisi_lainnya_teks,
            "tanggal_kadaluarsa": src.expired_date,
            "expired_date": src.expired_date,
            "umur_produk": format_umur_hari(umur.get("umur_saat_investigasi_hari")),
            "tanggal_dikirim": umur.get("tanggal_kirim"),
            "lama_di_gudang_spp": format_umur_hari(umur.get("umur_di_gudang_hari")),
            "stok_ton": umur.get("stok_ton"),
            "kadar_air": umur.get("kadar_air"),
            "keterangan_retained": umur.get("keterangan_retained"),
            "foto_types": list(foto_types),
            "attachments": lampiran,
        })

    submitted_by_name = await get_user_nama(db, fkp.submitted_by)
    # Nama penandatangan: reuse helper fkp_pdf_service / pdf_utils (sama dengan PDF FKP).
    from app.models.fkp import FkpStatus
    from app.models.signature import SLOT_PER_JALUR

    # Nama lama: dipakai sebagai fallback untuk slot tanpa ttd digital (FKP lama).
    apsm_reviewer_id = await _get_user_id_log(db, fkp, FkpStatus.APSM_REVIEWED)
    submitted_by_name = await get_user_nama(db, fkp.submitted_by)
    apsm_name = await get_user_nama(db, apsm_reviewer_id)
    marketing_name = await get_user_nama(db, fkp.handled_by)
    direktur_name = await get_user_nama(db, fkp.approved_by_direktur)
    rsm_final_name = await get_user_nama(db, fkp.approved_by_rsm_final) or await get_user_nama(
        db, await _get_user_id_log(db, fkp, FkpStatus.DIREKTUR_APPROVAL)
    )

    kolom_ttd = None
    if untuk_pdf:
        ttd_aktif = terapkan_aturan_apsm_satu_slot(await ambil_ttd_aktif(db, fkp), apsm_reviewer_id)
        jalur = tentukan_jalur_tampilan(fkp.jalur, hitung_total_qty_jalur_tampilan(fkp_items))
        kolom_ttd = susun_kolom_ttd(
            slots=list(SLOT_PER_JALUR[jalur]),
            ttd_aktif=ttd_aktif,
            nama_lama={
                "pengaju": submitted_by_name, "apsm": apsm_name, "admin": marketing_name,
                "rsm": rsm_final_name, "direktur": direktur_name,
            },
            tanggal_pengajuan=fkp.tanggal_pengajuan,
        )
    tanggal_pengajuan_date = fkp.tanggal_pengajuan.date() if fkp.tanggal_pengajuan else None

    return {
        "fkp": {
            "id": str(fkp.id),
            "nomor_fkp": fkp.nomor_fkp,
            "status": fkp.status,
            "prioritas": fkp.prioritas,
            "lokasi_pembelian": fkp.lokasi_pembelian,
            "catatan_distributor": fkp.catatan_distributor,
            "tanggal_pengajuan": fkp.tanggal_pengajuan,
            # penanda approval -> menentukan header & nama TTD kolom ke-4 (saling eksklusif)
            "approved_by_direktur": fkp.approved_by_direktur,
            "approved_by_rsm_final": fkp.approved_by_rsm_final,
        },
        "ba": {
            "id": bapkp.id,
            "nomor_ba": bapkp.nomor_ba,
            # Dihitung dari tanggal (kolom hari_pemeriksaan sudah dihapus); template lama tetap jalan.
            "hari_pemeriksaan": nama_hari_id(bapkp.tanggal_pemeriksaan),
            "tanggal_pemeriksaan": bapkp.tanggal_pemeriksaan,
            "tanggal_diterima_qc": bapkp.tanggal_diterima_qc,
            "tenggat_terpenuhi": _hitung_tenggat_terpenuhi(tanggal_pengajuan_date, bapkp.tanggal_diterima_qc),
            "catatan_pemeriksaan": bapkp.catatan_pemeriksaan,
            "sumber_ketidaksesuaian": bapkp.sumber_ketidaksesuaian,
            "kesimpulan": bapkp.kesimpulan,
            "dibuat_oleh": bapkp.dibuat_oleh,
            "created_at": bapkp.created_at,
            "updated_at": bapkp.updated_at,
        },
        "outlet": {
            "nama_toko": outlet.nama_toko if outlet else None,
            "alamat_lengkap": outlet.alamat_lengkap if outlet else None,
            "no_hp": outlet.no_hp if outlet else None,
            "email": outlet.email if outlet else None,
            "distributor_name": distributor.nama_perusahaan if distributor else None,
        } if outlet else None,
        # Di luar "outlet": FKP tanpa outlet (diajukan distributor) tetap punya distributor.
        "distributor_nama": distributor.nama_perusahaan if distributor else None,
        "items": merged_items,
        "pengiriman": pengiriman,
        "submitted_by_name": submitted_by_name,
        "apsm_name": apsm_name,
        "marketing_name": marketing_name,
        "direktur_name": direktur_name,
        "rsm_final_name": rsm_final_name,
        "generated_at": datetime.now(ZoneInfo("Asia/Jakarta")),
    }


async def get_bapkp_detail(fkp_id: uuid.UUID, user: User, kode_role: str, db: AsyncSession) -> Dict:
    await require_permission(kode_role, "fkp.bapkp.view", db)
    _assert_role_boleh_akses_bapkp(kode_role)
    return await build_bapkp_context(fkp_id, db)
