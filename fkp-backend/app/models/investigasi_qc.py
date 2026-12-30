"""
app/models/investigasi_qc.py

Model "Data Investigasi Komplain" — LAMPIRAN BAPKP (dokumen internal QC).

Relasi:
    FkpComplaint (1) -- (0..1) FkpInvestigasiQc            [unique fkp_id]
    FkpInvestigasiQc (1) -- (N) FkpInvestigasiQcItem       [unique fkp_item_id]
    FkpInvestigasiQcItem (1) -- (0..1) FkpInvestigasiHasilUji
    FkpInvestigasiQcItem (1) -- (0..1) FkpInvestigasiKiriman -- (N) FkpInvestigasiKirimanBaris
    FkpInvestigasiQcItem (1) -- (0..1) FkpInvestigasiProduksi
    SampleShipment (N) -- (0..1) FkpInvestigasiHasilUji    [SampleShipment.hasil_uji_id]

Sumber kebenaran:
- Tanggal diterima QC TIDAK disimpan (diturunkan dari FkpStatusLog).
- Umur produk / umur di gudang / nama hari TIDAK disimpan (dihitung di service).

PENTING: JANGAN tambahkan `from __future__ import annotations` di file ini
(lihat catatan di app/models/bapkp.py).
"""

import uuid
from datetime import date, datetime, timezone
from decimal import Decimal
from typing import TYPE_CHECKING, List, Optional

from sqlalchemy import (
    CheckConstraint, Column, DateTime, ForeignKey, Numeric, Text, Uuid,
)
from sqlmodel import Field, Relationship, SQLModel

if TYPE_CHECKING:
    from app.models.distributor import Distributor
    from app.models.fkp import FkpComplaint, FkpItem
    from app.models.sample import SampleShipment
    from app.models.user import User


def _fk(target: str, name: str, *, nullable: bool = False, unique: bool = False) -> Column:
    """Kolom UUID FK dengan nama constraint eksplisit + index. Satu Column per field."""
    return Column(
        Uuid,
        ForeignKey(target, name=name),
        nullable=nullable,
        unique=unique,
        index=True,
    )


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


# ─── HEADER ──────────────────────────────────────────────────────────────────

class FkpInvestigasiQc(SQLModel, table=True):
    """Header investigasi — 1 baris per FKP (unique fkp_id)."""
    __tablename__ = "fkp_investigasi_qc"

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    fkp_id: uuid.UUID = Field(
        sa_column=_fk("fkp_complaints.id", "fk_fkp_investigasi_qc_fkp_id", unique=True)
    )

    # Dasar hitung umur produk saat investigasi
    tanggal_investigasi: Optional[date] = Field(default=None)
    catatan_umum: Optional[str] = Field(default=None, sa_column=Column(Text, nullable=True))

    dibuat_oleh: uuid.UUID = Field(
        sa_column=_fk("users.id", "fk_fkp_investigasi_qc_dibuat_oleh")
    )
    created_at: datetime = Field(
        default_factory=_utcnow, sa_column=Column(DateTime(timezone=True))
    )
    updated_at: datetime = Field(
        default_factory=_utcnow, sa_column=Column(DateTime(timezone=True))
    )

    fkp: Optional["FkpComplaint"] = Relationship()
    dibuat_oleh_user: Optional["User"] = Relationship()
    items: List["FkpInvestigasiQcItem"] = Relationship(
        back_populates="investigasi",
        sa_relationship_kwargs={"cascade": "all, delete-orphan"},
    )


# ─── ITEM (per FkpItem) ──────────────────────────────────────────────────────

class FkpInvestigasiQcItem(SQLModel, table=True):
    __tablename__ = "fkp_investigasi_qc_items"

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    investigasi_id: uuid.UUID = Field(
        sa_column=_fk("fkp_investigasi_qc.id", "fk_fkp_investigasi_qc_items_investigasi_id")
    )
    fkp_item_id: uuid.UUID = Field(
        sa_column=_fk("fkp_items.id", "fk_fkp_investigasi_qc_items_fkp_item_id", unique=True)
    )

    investigasi: Optional[FkpInvestigasiQc] = Relationship(back_populates="items")
    fkp_item: Optional["FkpItem"] = Relationship()

    hasil_uji: Optional["FkpInvestigasiHasilUji"] = Relationship(
        back_populates="item",
        sa_relationship_kwargs={"uselist": False, "cascade": "all, delete-orphan"},
    )
    kiriman: Optional["FkpInvestigasiKiriman"] = Relationship(
        back_populates="item",
        sa_relationship_kwargs={"uselist": False, "cascade": "all, delete-orphan"},
    )
    produksi: Optional["FkpInvestigasiProduksi"] = Relationship(
        back_populates="item",
        sa_relationship_kwargs={"uselist": False, "cascade": "all, delete-orphan"},
    )


# ─── HASIL UJI (kesimpulan QC atas seluruh sample item) ──────────────────────

class FkpInvestigasiHasilUji(SQLModel, table=True):
    __tablename__ = "fkp_investigasi_hasil_uji"
    __table_args__ = (
        CheckConstraint(
            "kadar_air_awal IS NULL OR (kadar_air_awal >= 0 AND kadar_air_awal <= 100)",
            name="ck_fkp_inv_hasil_uji_kadar_air_awal",
        ),
        CheckConstraint(
            "kadar_air_investigasi IS NULL "
            "OR (kadar_air_investigasi >= 0 AND kadar_air_investigasi <= 100)",
            name="ck_fkp_inv_hasil_uji_kadar_air_investigasi",
        ),
    )

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    item_id: uuid.UUID = Field(
        sa_column=_fk(
            "fkp_investigasi_qc_items.id", "fk_fkp_investigasi_hasil_uji_item_id", unique=True
        )
    )

    kondisi_fisik: Optional[str] = Field(default=None, sa_column=Column(Text, nullable=True))
    aroma: Optional[str] = Field(default=None, max_length=255)
    warna: Optional[str] = Field(default=None, max_length=255)
    tekstur: Optional[str] = Field(default=None, max_length=255)

    # persen (0..100)
    kadar_air_awal: Optional[Decimal] = Field(
        default=None, sa_column=Column(Numeric(5, 2), nullable=True)
    )
    kadar_air_investigasi: Optional[Decimal] = Field(
        default=None, sa_column=Column(Numeric(5, 2), nullable=True)
    )

    temuan_lain: Optional[str] = Field(default=None, sa_column=Column(Text, nullable=True))

    item: Optional[FkpInvestigasiQcItem] = Relationship(back_populates="hasil_uji")
    sample_shipments: List["SampleShipment"] = Relationship(back_populates="hasil_uji")


# ─── KIRIMAN (gudang -> distributor saat pelanggan membeli) ──────────────────
# BUKAN pengiriman sample dan BUKAN pengiriman barang pengganti.

class FkpInvestigasiKiriman(SQLModel, table=True):
    __tablename__ = "fkp_investigasi_kiriman"

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    item_id: uuid.UUID = Field(
        sa_column=_fk(
            "fkp_investigasi_qc_items.id", "fk_fkp_investigasi_kiriman_item_id", unique=True
        )
    )

    tanggal_kirim: Optional[date] = Field(default=None)
    distributor_id: Optional[uuid.UUID] = Field(
        default=None,
        sa_column=_fk(
            "distributors.id", "fk_fkp_investigasi_kiriman_distributor_id", nullable=True
        ),
    )
    armada: Optional[str] = Field(default=None, max_length=100)
    nomor_kendaraan: Optional[str] = Field(default=None, max_length=20)
    kondisi_armada: Optional[str] = Field(default=None, sa_column=Column(Text, nullable=True))
    jumlah: Optional[int] = Field(default=None)
    satuan: Optional[str] = Field(default=None, max_length=20)
    kondisi_loading: Optional[str] = Field(default=None, sa_column=Column(Text, nullable=True))

    item: Optional[FkpInvestigasiQcItem] = Relationship(back_populates="kiriman")
    distributor: Optional["Distributor"] = Relationship()
    baris: List["FkpInvestigasiKirimanBaris"] = Relationship(
        back_populates="kiriman",
        sa_relationship_kwargs={"cascade": "all, delete-orphan"},
    )


class FkpInvestigasiKirimanBaris(SQLModel, table=True):
    """Contoh: 11.05.2026, CV Salim Jaya Makmur Tegal, 94 zak."""
    __tablename__ = "fkp_investigasi_kiriman_baris"
    __table_args__ = (
        CheckConstraint("jumlah > 0", name="ck_fkp_inv_kiriman_baris_jumlah_positif"),
    )

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    kiriman_id: uuid.UUID = Field(
        sa_column=_fk(
            "fkp_investigasi_kiriman.id", "fk_fkp_investigasi_kiriman_baris_kiriman_id"
        )
    )
    tanggal_kirim: date = Field(nullable=False)
    distributor_id: uuid.UUID = Field(
        sa_column=_fk("distributors.id", "fk_fkp_investigasi_kiriman_baris_distributor_id")
    )
    jumlah: int = Field(nullable=False)
    satuan: str = Field(max_length=20, nullable=False)

    kiriman: Optional[FkpInvestigasiKiriman] = Relationship(back_populates="baris")
    distributor: Optional["Distributor"] = Relationship()


# ─── PRODUKSI (diisi manual) ─────────────────────────────────────────────────
# Tidak ada kolom umur_di_gudang / umur_produk / hari_*: dihitung di service.

class FkpInvestigasiProduksi(SQLModel, table=True):
    __tablename__ = "fkp_investigasi_produksi"
    __table_args__ = (
        CheckConstraint(
            "kadar_air IS NULL OR (kadar_air >= 0 AND kadar_air <= 100)",
            name="ck_fkp_inv_produksi_kadar_air",
        ),
        CheckConstraint(
            "stok_ton IS NULL OR stok_ton >= 0",
            name="ck_fkp_inv_produksi_stok_ton",
        ),
    )

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    item_id: uuid.UUID = Field(
        sa_column=_fk(
            "fkp_investigasi_qc_items.id", "fk_fkp_investigasi_produksi_item_id", unique=True
        )
    )

    nama_karu: Optional[str] = Field(default=None, max_length=150)
    nama_qc: Optional[str] = Field(default=None, max_length=150)
    jumlah_produksi: Optional[int] = Field(default=None)
    satuan_produksi: Optional[str] = Field(default=None, max_length=20)
    tanggal_produksi: Optional[date] = Field(default=None)
    shift: Optional[str] = Field(default=None, max_length=50)

    # persen (0..100)
    kadar_air: Optional[Decimal] = Field(
        default=None, sa_column=Column(Numeric(5, 2), nullable=True)
    )
    bulky: Optional[Decimal] = Field(
        default=None, sa_column=Column(Numeric(10, 3), nullable=True)
    )
    umur_tepung_terigu: Optional[str] = Field(default=None, max_length=50)
    trouble_proses: Optional[str] = Field(default=None, sa_column=Column(Text, nullable=True))
    catatan: Optional[str] = Field(default=None, sa_column=Column(Text, nullable=True))

    # zak/ball divalidasi di schema (Tahap 2), bukan di DB
    stok_saat_ini: Optional[int] = Field(default=None)
    satuan_stok: Optional[str] = Field(default=None, max_length=20)
    stok_ton: Optional[Decimal] = Field(
        default=None, sa_column=Column(Numeric(12, 3), nullable=True)
    )

    item: Optional[FkpInvestigasiQcItem] = Relationship(back_populates="produksi")
