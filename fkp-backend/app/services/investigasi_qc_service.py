"""
app/services/investigasi_qc_service.py

Business logic "Data Investigasi Komplain" (lampiran BAPKP).

── PERMISSION (2 lapis, pola bapkp_service) ────────────────────────────────
Lapis 1 (DB-driven):  fkp.investigasi_qc.view / fkp.investigasi_qc.edit
Lapis 2 (hardcode, berbasis fkp_service._ROLE_GLOBAL_ACCESS):
    lihat = qc, admin_ho, rsm, direktur, superadmin
    edit  = qc, superadmin
Data ini INTERNAL ONLY: outlet / distributor / sc_spv / apsm tidak boleh melihat.

── STATUS ──────────────────────────────────────────────────────────────────
Edit  : {in_investigation, investigated} UNION STATUS_QC_PARALEL
Lihat : semua status kecuali draft

── YANG DIHITUNG, TIDAK DISIMPAN ───────────────────────────────────────────
umur_di_gudang        = kiriman.tanggal_kirim      - produksi.tanggal_produksi
umur_saat_investigasi = investigasi.tanggal_investigasi - produksi.tanggal_produksi
Tanggal diterima QC   = diturunkan dari FkpStatusLog (fkp_pdf_service)

Penyusunan data respons dipisah dari pengecekan permission
(`_build_investigasi_response`) supaya service PDF (Tahap 3) bisa memakainya.
Semua helper di file ini TIDAK melakukan commit kecuali upsert_investigasi().
"""

from __future__ import annotations

import uuid
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import date, datetime, timezone
from decimal import Decimal
from typing import Any, Dict, Iterable, List, Optional, Tuple

from fastapi import HTTPException
from sqlalchemy import delete, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload
from sqlmodel import select

from app.models.distributor import Distributor
from app.models.fkp import FkpItem, FkpStatus, SampleStatus
from app.models.investigasi_qc import (
    FkpInvestigasiHasilUji,
    FkpInvestigasiKiriman,
    FkpInvestigasiKirimanBaris,
    FkpInvestigasiProduksi,
    FkpInvestigasiQc,
    FkpInvestigasiQcItem,
)
from app.models.sample import SampleShipment
from app.models.user import User
from app.schemas.investigasi_qc import (
    FkpInfoOut,
    HasilUjiOut,
    InvestigasiResponse,
    InvestigasiUpsert,
    ItemOut,
    KirimanBarisOut,
    KirimanOut,
    ProduksiOut,
    SampleRingkas,
)
from app.services.fkp_pdf_service import _get_tanggal_diterima_qc
from app.services.fkp_service import _ROLE_GLOBAL_ACCESS, STATUS_QC_PARALEL, _get_or_404
from app.services.permission_service import require_permission


# ─── Konstanta ──────────────────────────────────────────────────────────────

# Lapis 2: basis = _ROLE_GLOBAL_ACCESS (jangan duplikasi daftar role).
ROLES_LIHAT_INVESTIGASI = frozenset(_ROLE_GLOBAL_ACCESS) - {"warehouse"}
ROLES_EDIT_INVESTIGASI = frozenset({"qc", "superadmin"}) & frozenset(_ROLE_GLOBAL_ACCESS)

# Status FKP yang mengizinkan QC mengisi data investigasi DAN membuat BAPKP.
# bapkp_service memakai konstanta yang sama (satu sumber).
STATUS_QC_BOLEH_ISI = (
    frozenset({FkpStatus.IN_INVESTIGATION, FkpStatus.INVESTIGATED})
    | frozenset(STATUS_QC_PARALEL)
)


def _now() -> datetime:
    return datetime.now(timezone.utc)


# ─── Guard role (Lapis 2) ───────────────────────────────────────────────────

def assert_boleh_lihat_investigasi(kode_role: str) -> None:
    if kode_role not in ROLES_LIHAT_INVESTIGASI:
        raise HTTPException(
            status_code=403,
            detail="Role Anda tidak memiliki akses ke Data Investigasi Komplain.",
        )


def assert_boleh_edit_investigasi(kode_role: str) -> None:
    if kode_role not in ROLES_EDIT_INVESTIGASI:
        raise HTTPException(
            status_code=403,
            detail="Hanya QC yang dapat mengisi Data Investigasi Komplain.",
        )


# ─── Perhitungan & format (murni, tanpa DB) ─────────────────────────────────

def _ke_date(v: Any) -> Optional[date]:
    if v is None:
        return None
    if isinstance(v, datetime):
        return v.date()
    return v


def hitung_umur_hari(awal: Any, akhir: Any) -> Optional[int]:
    """Selisih hari akhir - awal. None bila salah satu kosong atau hasil negatif."""
    a, b = _ke_date(awal), _ke_date(akhir)
    if a is None or b is None:
        return None
    selisih = (b - a).days
    return selisih if selisih >= 0 else None


def format_umur_hari(n: Optional[int]) -> Optional[str]:
    return f"{n} hari" if n is not None else None


def _fmt_persen(v: Any) -> str:
    return f"{Decimal(str(v)):.2f}".replace(".", ",") + "%"


def ringkas_hasil_uji(hasil_uji: Any) -> str:
    """Gabungan teks ringkas field hasil uji yang terisi (untuk export Excel)."""
    if hasil_uji is None:
        return ""
    bagian: List[str] = []

    def teks(label: str, v: Optional[str]) -> None:
        if v is not None and str(v).strip():
            bagian.append(f"{label}: {str(v).strip()}")

    teks("Kondisi fisik", getattr(hasil_uji, "kondisi_fisik", None))
    teks("Aroma", getattr(hasil_uji, "aroma", None))
    teks("Warna", getattr(hasil_uji, "warna", None))
    teks("Tekstur", getattr(hasil_uji, "tekstur", None))
    awal = getattr(hasil_uji, "kadar_air_awal", None)
    if awal is not None:
        bagian.append(f"Kadar air awal: {_fmt_persen(awal)}")
    inv = getattr(hasil_uji, "kadar_air_investigasi", None)
    if inv is not None:
        bagian.append(f"Kadar air saat investigasi: {_fmt_persen(inv)}")
    teks("Temuan lain", getattr(hasil_uji, "temuan_lain", None))
    return "; ".join(bagian)

_FIELD_HASIL_UJI = (
    "kondisi_fisik", "aroma", "warna", "tekstur",
    "kadar_air_awal", "kadar_air_investigasi", "temuan_lain",
)


def hasil_uji_terisi(hu: Any) -> bool:
    """Minimal satu field hasil uji terisi (angka 0 dianggap terisi)."""
    return hu is not None and any(getattr(hu, f, None) not in (None, "") for f in _FIELD_HASIL_UJI)


async def nama_item_tanpa_hasil_uji(fkp_id: uuid.UUID, db: AsyncSession) -> List[str]:
    """Nama produk item yang punya sample non-cancelled tapi hasil ujinya belum terisi."""
    ada_sample = select(SampleShipment.fkp_item_id).where(
        SampleShipment.fkp_id == fkp_id, SampleShipment.status != SampleStatus.CANCELLED
    )
    items = (
        await db.execute(
            select(FkpItem)
            .where(FkpItem.fkp_id == fkp_id, FkpItem.id.in_(ada_sample))
            .options(selectinload(FkpItem.product))
            .order_by(FkpItem.created_at, FkpItem.id)
        )
    ).scalars().all()
    if not items:
        return []
    _, bundles = await _load_bundle(fkp_id, db)
    return [
        it.product.nama_produk if it.product else str(it.id)
        for it in items
        if not hasil_uji_terisi(bundles[it.id].hasil_uji if it.id in bundles else None)
    ]

# ─── Loader (query eksplisit, tanpa lazy-load relationship) ─────────────────

@dataclass
class _ItemBundle:
    qc_item: FkpInvestigasiQcItem
    hasil_uji: Optional[FkpInvestigasiHasilUji] = None
    kiriman: Optional[FkpInvestigasiKiriman] = None
    baris: List[FkpInvestigasiKirimanBaris] = field(default_factory=list)
    produksi: Optional[FkpInvestigasiProduksi] = None


async def _load_bundle(
    fkp_id: uuid.UUID, db: AsyncSession
) -> Tuple[Optional[FkpInvestigasiQc], Dict[uuid.UUID, _ItemBundle]]:
    """Header + data tersimpan per item, dikunci per fkp_item_id.
    Konstan 6 query, tidak bergantung jumlah item/baris."""
    header = (
        await db.execute(
            select(FkpInvestigasiQc)
            .where(FkpInvestigasiQc.fkp_id == fkp_id)
            .execution_options(populate_existing=True)
        )
    ).scalar_one_or_none()
    if header is None:
        return None, {}

    qc_items = (
        await db.execute(
            select(FkpInvestigasiQcItem)
            .where(FkpInvestigasiQcItem.investigasi_id == header.id)
            .execution_options(populate_existing=True)
        )
    ).scalars().all()
    if not qc_items:
        return header, {}

    by_fkp_item = {i.fkp_item_id: _ItemBundle(qc_item=i) for i in qc_items}
    by_qc_id = {i.id: by_fkp_item[i.fkp_item_id] for i in qc_items}
    ids = list(by_qc_id.keys())

    for hu in (
        await db.execute(
            select(FkpInvestigasiHasilUji)
            .where(FkpInvestigasiHasilUji.item_id.in_(ids))
            .execution_options(populate_existing=True)
        )
    ).scalars():
        by_qc_id[hu.item_id].hasil_uji = hu

    kiriman_owner: Dict[uuid.UUID, _ItemBundle] = {}
    for k in (
        await db.execute(
            select(FkpInvestigasiKiriman)
            .where(FkpInvestigasiKiriman.item_id.in_(ids))
            .execution_options(populate_existing=True)
        )
    ).scalars():
        by_qc_id[k.item_id].kiriman = k
        kiriman_owner[k.id] = by_qc_id[k.item_id]

    if kiriman_owner:
        for b in (
            await db.execute(
                select(FkpInvestigasiKirimanBaris)
                .where(FkpInvestigasiKirimanBaris.kiriman_id.in_(list(kiriman_owner.keys())))
                .order_by(FkpInvestigasiKirimanBaris.tanggal_kirim, FkpInvestigasiKirimanBaris.id)
                .execution_options(populate_existing=True)
            )
        ).scalars():
            kiriman_owner[b.kiriman_id].baris.append(b)

    for p in (
        await db.execute(
            select(FkpInvestigasiProduksi)
            .where(FkpInvestigasiProduksi.item_id.in_(ids))
            .execution_options(populate_existing=True)
        )
    ).scalars():
        by_qc_id[p.item_id].produksi = p

    return header, by_fkp_item


async def _nama_distributor(ids: Iterable[Optional[uuid.UUID]], db: AsyncSession) -> Dict[uuid.UUID, str]:
    ids = {i for i in ids if i}
    if not ids:
        return {}
    r = await db.execute(
        select(Distributor.id, Distributor.nama_perusahaan).where(Distributor.id.in_(ids))
    )
    return {i: n for i, n in r.all()}


async def get_data_umur_per_item(fkp_id: uuid.UUID, db: AsyncSession) -> Dict[uuid.UUID, Dict[str, Any]]:
    """
    Dipakai build_bapkp_context(). Key = FkpItem.id. Item tanpa data investigasi
    tidak ada di dict (pemanggil memakai .get(..., {})).
    """
    header, bundles = await _load_bundle(fkp_id, db)
    out: Dict[uuid.UUID, Dict[str, Any]] = {}
    for fkp_item_id, b in bundles.items():
        tgl_produksi = b.produksi.tanggal_produksi if b.produksi else None
        tgl_kirim = b.kiriman.tanggal_kirim if b.kiriman else None
        p = b.produksi
        out[fkp_item_id] = {
            "stok_ton": float(p.stok_ton) if p and p.stok_ton is not None else None,
            "kadar_air": float(p.kadar_air) if p and p.kadar_air is not None else None,
            "keterangan_retained": p.catatan if p else None,
            "tanggal_kirim": tgl_kirim,
            "umur_di_gudang_hari": hitung_umur_hari(tgl_produksi, tgl_kirim),
            "umur_saat_investigasi_hari": hitung_umur_hari(
                tgl_produksi, header.tanggal_investigasi if header else None
            ),
        }
    return out


async def get_saran_bapkp(fkp_id: uuid.UUID, db: AsyncSession) -> Tuple[Optional[date], Optional[str]]:
    """(tanggal_investigasi, ringkasan hasil uji per produk) untuk prefill form BAPKP."""
    header, bundles = await _load_bundle(fkp_id, db)
    if header is None:
        return None, None
    items = (
        await db.execute(
            select(FkpItem)
            .where(FkpItem.fkp_id == fkp_id)
            .options(selectinload(FkpItem.product))
            .order_by(FkpItem.created_at, FkpItem.id)
        )
    ).scalars().all()
    baris: List[str] = []
    for it in items:
        teks = ringkas_hasil_uji(bundles[it.id].hasil_uji if it.id in bundles else None)
        if teks:
            nama = it.product.nama_produk if it.product else str(it.id)
            baris.append(f"{nama}: {teks}")
    return header.tanggal_investigasi, "\n".join(baris) or None


# ─── Penyusun respons (TANPA permission; dipakai juga service PDF Tahap 3) ───

async def _build_investigasi_response(fkp_id: uuid.UUID, db: AsyncSession) -> InvestigasiResponse:
    fkp = await _get_or_404(fkp_id, db)
    header, bundles = await _load_bundle(fkp_id, db)

    fkp_items = (
        await db.execute(
            select(FkpItem)
            .where(FkpItem.fkp_id == fkp_id)
            .options(selectinload(FkpItem.product))
            .order_by(FkpItem.created_at, FkpItem.id)
        )
    ).scalars().all()

    samples = (
        await db.execute(
            select(SampleShipment)
            .where(SampleShipment.fkp_id == fkp_id)
            .order_by(SampleShipment.created_at, SampleShipment.id)
        )
    ).scalars().all()
    samples_by_item: Dict[uuid.UUID, List[SampleShipment]] = defaultdict(list)
    for s in samples:
        samples_by_item[s.fkp_item_id].append(s)

    dist_ids = {fkp.distributor_id}
    for b in bundles.values():
        if b.kiriman and b.kiriman.distributor_id:
            dist_ids.add(b.kiriman.distributor_id)
        dist_ids.update(br.distributor_id for br in b.baris)
    nama = await _nama_distributor(dist_ids, db)

    tanggal_diterima_qc = await _get_tanggal_diterima_qc(db, fkp)
    tgl_investigasi = header.tanggal_investigasi if header else None

    items_out: List[ItemOut] = []
    for it in fkp_items:
        b = bundles.get(it.id)
        hu = b.hasil_uji if b else None
        kir = b.kiriman if b else None
        prod = b.produksi if b else None
        tgl_produksi = prod.tanggal_produksi if prod else None

        if kir is not None:
            kiriman_out = KirimanOut(
                tanggal_kirim=kir.tanggal_kirim,
                distributor_id=kir.distributor_id,
                distributor_nama=nama.get(kir.distributor_id) if kir.distributor_id else None,
                armada=kir.armada,
                nomor_kendaraan=kir.nomor_kendaraan,
                kondisi_armada=kir.kondisi_armada,
                jumlah=kir.jumlah,
                satuan=kir.satuan,
                kondisi_loading=kir.kondisi_loading,
                baris=[
                    KirimanBarisOut(
                        id=br.id,
                        tanggal_kirim=br.tanggal_kirim,
                        distributor_id=br.distributor_id,
                        distributor_nama=nama.get(br.distributor_id),
                        jumlah=br.jumlah,
                        satuan=br.satuan,
                    )
                    for br in (b.baris if b else [])
                ],
            )
        else:
            kiriman_out = KirimanOut()

        items_out.append(
            ItemOut(
                fkp_item_id=it.id,
                nama_produk=it.product.nama_produk if it.product else "—",
                qty=it.qty,
                jenis_kemasan=it.jenis_kemasan or (it.product.jenis_kemasan if it.product else None),
                batch_number=it.batch_number,
                expired_date=it.expired_date,
                tanggal_pembelian=it.tanggal_pembelian,
                ada_sample_keluhan=it.ada_sample_keluhan,
                kondisi_sample=it.kondisi_sample,
                samples=[
                    SampleRingkas(
                        id=s.id,
                        status=s.status,
                        nomor_resi=s.nomor_resi,
                        tanggal_kirim=s.tanggal_kirim,
                        qty_sample=s.qty_sample,
                        hasil_uji_id=s.hasil_uji_id,
                    )
                    for s in samples_by_item.get(it.id, [])
                ],
                hasil_uji=(
                    HasilUjiOut.model_validate(hu, from_attributes=True) if hu else HasilUjiOut()
                ),
                kiriman=kiriman_out,
                produksi=(
                    ProduksiOut.model_validate(prod, from_attributes=True) if prod else ProduksiOut()
                ),
                umur_di_gudang_hari=hitung_umur_hari(tgl_produksi, kir.tanggal_kirim if kir else None),
                umur_saat_investigasi_hari=hitung_umur_hari(tgl_produksi, tgl_investigasi),
            )
        )

    return InvestigasiResponse(
        fkp=FkpInfoOut(
            fkp_id=fkp.id,
            nomor_fkp=fkp.nomor_fkp,
            tanggal_fkp=fkp.tanggal_pengajuan,
            asal_fkp=nama.get(fkp.distributor_id),
            tanggal_diterima_qc=tanggal_diterima_qc,
            tanggal_investigasi=tgl_investigasi,
            catatan_umum=header.catatan_umum if header else None,
            sudah_ada=header is not None,
        ),
        items=items_out,
    )


# ─── GET ────────────────────────────────────────────────────────────────────

async def get_investigasi(
    fkp_id: uuid.UUID, user: User, kode_role: str, db: AsyncSession
) -> InvestigasiResponse:
    await require_permission(kode_role, "fkp.investigasi_qc.view", db)
    assert_boleh_lihat_investigasi(kode_role)

    fkp = await _get_or_404(fkp_id, db)
    if fkp.status == FkpStatus.DRAFT:
        raise HTTPException(
            status_code=400,
            detail="Data investigasi tidak tersedia untuk FKP berstatus draft.",
        )
    return await _build_investigasi_response(fkp_id, db)


# ─── Helper get-or-create (tanpa commit) ────────────────────────────────────

async def _get_or_create_header(fkp_id: uuid.UUID, user: User, db: AsyncSession) -> FkpInvestigasiQc:
    header = (
        await db.execute(select(FkpInvestigasiQc).where(FkpInvestigasiQc.fkp_id == fkp_id))
    ).scalar_one_or_none()
    if header is None:
        header = FkpInvestigasiQc(fkp_id=fkp_id, dibuat_oleh=user.id)
        db.add(header)
        await db.flush()
    return header


async def _get_or_create_item(
    header: FkpInvestigasiQc, fkp_item_id: uuid.UUID, db: AsyncSession
) -> FkpInvestigasiQcItem:
    item = (
        await db.execute(
            select(FkpInvestigasiQcItem).where(FkpInvestigasiQcItem.fkp_item_id == fkp_item_id)
        )
    ).scalar_one_or_none()
    if item is None:
        item = FkpInvestigasiQcItem(investigasi_id=header.id, fkp_item_id=fkp_item_id)
        db.add(item)
        await db.flush()
    return item


async def _ensure_hasil_uji(
    qc_item: FkpInvestigasiQcItem, db: AsyncSession
) -> Tuple[FkpInvestigasiHasilUji, bool]:
    """(hasil_uji, baru_dibuat). Saat PERTAMA kali dibuat, semua SampleShipment item itu
    yang bukan cancelled dan hasil_uji_id-nya masih NULL ditautkan ke hasil uji ini."""
    hu = (
        await db.execute(
            select(FkpInvestigasiHasilUji).where(FkpInvestigasiHasilUji.item_id == qc_item.id)
        )
    ).scalar_one_or_none()
    if hu is not None:
        return hu, False

    hu = FkpInvestigasiHasilUji(item_id=qc_item.id)
    db.add(hu)
    await db.flush()
    await db.execute(
        update(SampleShipment)
        .where(
            SampleShipment.fkp_item_id == qc_item.fkp_item_id,
            SampleShipment.status != SampleStatus.CANCELLED,
            SampleShipment.hasil_uji_id.is_(None),
        )
        .values(hasil_uji_id=hu.id)
    )
    return hu, True


async def get_or_create_hasil_uji(
    fkp_id: uuid.UUID, fkp_item_id: uuid.UUID, user: User, db: AsyncSession
) -> FkpInvestigasiHasilUji:
    """
    Helper bersama (dipakai upsert_investigasi dan sample_service.examine_sample).
    TIDAK commit — pemanggil yang commit/rollback. Boleh memicu IntegrityError bila dua
    request membuat header/item/hasil uji bersamaan; pemanggil menanganinya (409).
    """
    ada = (
        await db.execute(
            select(FkpItem.id).where(FkpItem.id == fkp_item_id, FkpItem.fkp_id == fkp_id)
        )
    ).first()
    if ada is None:
        raise HTTPException(
            status_code=400,
            detail="Item tidak ditemukan atau tidak termasuk dalam FKP ini.",
        )
    header = await _get_or_create_header(fkp_id, user, db)
    qc_item = await _get_or_create_item(header, fkp_item_id, db)
    hu, _ = await _ensure_hasil_uji(qc_item, db)
    return hu


# ─── UPSERT ─────────────────────────────────────────────────────────────────

def _terapkan(obj: Any, skema: Any, kecuali: Tuple[str, ...] = ()) -> None:
    """Salin hanya field yang DIKIRIM (model_fields_set); null boleh mengosongkan."""
    for nama in skema.model_fields_set:
        if nama in kecuali:
            continue
        setattr(obj, nama, getattr(skema, nama))


async def _pastikan_distributor_ada(ids: set, db: AsyncSession) -> None:
    if not ids:
        return
    r = await db.execute(select(Distributor.id).where(Distributor.id.in_(ids)))
    ada = {i for (i,) in r.all()}
    hilang = ids - ada
    if hilang:
        raise HTTPException(
            status_code=400,
            detail=f"Distributor tidak ditemukan: {sorted(str(x) for x in hilang)}",
        )


async def _validasi_silang(fkp_id: uuid.UUID, db: AsyncSession) -> None:
    """Setelah merge: tanggal_kirim dan tanggal_investigasi tidak boleh lebih awal dari tanggal_produksi."""
    header, bundles = await _load_bundle(fkp_id, db)
    if header is None:
        return
    nama_produk: Dict[uuid.UUID, str] = {}
    for it in (
        await db.execute(
            select(FkpItem).where(FkpItem.fkp_id == fkp_id).options(selectinload(FkpItem.product))
        )
    ).scalars():
        nama_produk[it.id] = it.product.nama_produk if it.product else str(it.id)

    for fkp_item_id, b in bundles.items():
        tgl_produksi = b.produksi.tanggal_produksi if b.produksi else None
        if tgl_produksi is None:
            continue
        nama = nama_produk.get(fkp_item_id, str(fkp_item_id))
        tgl_kirim = b.kiriman.tanggal_kirim if b.kiriman else None
        if tgl_kirim is not None and tgl_kirim < tgl_produksi:
            raise HTTPException(
                status_code=400,
                detail=(
                    f"Produk '{nama}': tanggal kirim ({tgl_kirim.isoformat()}) tidak boleh "
                    f"lebih awal dari tanggal produksi ({tgl_produksi.isoformat()})."
                ),
            )
        if header.tanggal_investigasi is not None and header.tanggal_investigasi < tgl_produksi:
            raise HTTPException(
                status_code=400,
                detail=(
                    f"Produk '{nama}': tanggal investigasi ({header.tanggal_investigasi.isoformat()}) "
                    f"tidak boleh lebih awal dari tanggal produksi ({tgl_produksi.isoformat()})."
                ),
            )


async def _terapkan_upsert(fkp: Any, data: InvestigasiUpsert, user: User, db: AsyncSession) -> None:
    items_in = data.items or []

    # ── Validasi referensi ──────────────────────────────────────────────────
    valid_item_ids = {
        i for (i,) in (await db.execute(select(FkpItem.id).where(FkpItem.fkp_id == fkp.id))).all()
    }
    asing = {i.fkp_item_id for i in items_in} - valid_item_ids
    if asing:
        raise HTTPException(
            status_code=400,
            detail=f"fkp_item_id berikut bukan bagian dari FKP ini: {sorted(str(x) for x in asing)}",
        )

    dist_ids: set = set()
    for it in items_in:
        k = it.kiriman
        if k is None:
            continue
        if "distributor_id" in k.model_fields_set and k.distributor_id:
            dist_ids.add(k.distributor_id)
        for br in k.baris or []:
            dist_ids.add(br.distributor_id)
    await _pastikan_distributor_ada(dist_ids, db)

    # ── Header ──────────────────────────────────────────────────────────────
    header = await _get_or_create_header(fkp.id, user, db)
    if "tanggal_investigasi" in data.model_fields_set:
        header.tanggal_investigasi = data.tanggal_investigasi
    if "catatan_umum" in data.model_fields_set:
        header.catatan_umum = data.catatan_umum
    header.updated_at = _now()
    db.add(header)

    # ── Item ────────────────────────────────────────────────────────────────
    for it in items_in:
        qc_item = await _get_or_create_item(header, it.fkp_item_id, db)

        if it.hasil_uji is not None:
            hu, _ = await _ensure_hasil_uji(qc_item, db)
            _terapkan(hu, it.hasil_uji)
            db.add(hu)

        if it.kiriman is not None:
            kir = (
                await db.execute(
                    select(FkpInvestigasiKiriman).where(FkpInvestigasiKiriman.item_id == qc_item.id)
                )
            ).scalar_one_or_none()
            if kir is None:
                kir = FkpInvestigasiKiriman(item_id=qc_item.id)
                db.add(kir)
                await db.flush()
            _terapkan(kir, it.kiriman, kecuali=("baris",))
            db.add(kir)
            if it.kiriman.baris is not None:  # REPLACE seluruh baris
                await db.execute(
                    delete(FkpInvestigasiKirimanBaris).where(
                        FkpInvestigasiKirimanBaris.kiriman_id == kir.id
                    )
                )
                for br in it.kiriman.baris:
                    db.add(
                        FkpInvestigasiKirimanBaris(
                            kiriman_id=kir.id,
                            tanggal_kirim=br.tanggal_kirim,
                            distributor_id=br.distributor_id,
                            jumlah=br.jumlah,
                            satuan=br.satuan,
                        )
                    )

        if it.produksi is not None:
            prod = (
                await db.execute(
                    select(FkpInvestigasiProduksi).where(FkpInvestigasiProduksi.item_id == qc_item.id)
                )
            ).scalar_one_or_none()
            if prod is None:
                prod = FkpInvestigasiProduksi(item_id=qc_item.id)
                db.add(prod)
                await db.flush()
            _terapkan(prod, it.produksi)
            db.add(prod)

    await db.flush()
    await _validasi_silang(fkp.id, db)


async def upsert_investigasi(
    fkp_id: uuid.UUID, data: InvestigasiUpsert, user: User, kode_role: str, db: AsyncSession
) -> InvestigasiResponse:
    await require_permission(kode_role, "fkp.investigasi_qc.edit", db)
    assert_boleh_edit_investigasi(kode_role)

    # Kunci baris FKP: dua upsert bersamaan pada FKP yang sama berjalan bergiliran.
    fkp = await _get_or_404(fkp_id, db, for_update=True)
    if fkp.status not in STATUS_QC_BOLEH_ISI:
        raise HTTPException(
            status_code=400,
            detail=(
                "Data investigasi hanya bisa diisi saat FKP berstatus salah satu dari "
                f"{sorted(STATUS_QC_BOLEH_ISI)}. Status saat ini: '{fkp.status}'."
            ),
        )

    try:
        await _terapkan_upsert(fkp, data, user, db)
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise HTTPException(
            status_code=409,
            detail="Data investigasi sedang diubah oleh proses lain. Silakan coba lagi.",
        )
    except Exception:
        await db.rollback()
        raise

    return await _build_investigasi_response(fkp_id, db)