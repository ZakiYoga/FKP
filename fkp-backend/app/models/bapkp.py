"""
app/models/bapkp.py

Model untuk BAPKP (Berita Acara Pemeriksaan Keluhan Pelanggan) — dokumen
SPP/QC/FORM/25.

── PENTING: JANGAN disamakan dengan modul "Berita Acara" yang SUDAH ADA ───
Project ini SUDAH punya modul terpisah untuk "Berita Acara Pemusnahan dan
Tukar Barang" (SPP/QC/FORM 26) di:
    app/schemas/berita_acara.py
    app/services/berita_acara_pdf_service.py
    app/templates/BA/berita_acara_pemusnahan.html
    permission: fkp.berita_acara.read / fkp.berita_acara.manual
    route: /api/fkp/{fkp_id}/berita-acara, /api/fkp/{fkp_id}/berita-acara/pdf,
           /api/fkp/berita-acara/manual

Itu dokumen BEDA (laporan pemusnahan barang, dibuat pasca-resolusi) dari
BAPKP di modul ini (laporan hasil pemeriksaan QC, SPP/QC/FORM/25). Supaya
tidak bentrok nama file/route/permission, SEMUA penamaan di modul ini
sengaja pakai kata kunci "bapkp", BUKAN "berita_acara".

Relasi:
    FkpComplaint (1) ── (0..1) FkpBapkp

── ASUMSI DESAIN ────────────────────────────────────────────────────────
1. 1 FKP : 1 BAPKP (unique fkp_id). Kalau nanti perlu re-inspeksi/versi
   baru, unique constraint ini yang perlu dilonggarkan lebih dulu.
2. BAPKP hanyalah berita acara ringkas. Data detail investigasi (hasil uji,
   data kiriman, data produksi) ada di modul terpisah
   app/models/investigasi_qc.py ("Data Investigasi Komplain", lampiran
   BAPKP). Hubungannya hanya lewat fkp_id.
3. BAPKP TIDAK menulis ke FkpItem.kondisi_sample (itu kondisi KEMASAN sample
   menurut pelapor, read-only bagi QC). "Kondisi fisik" hasil pemeriksaan QC
   disimpan di FkpInvestigasiHasilUji.
4. Nama hari pemeriksaan TIDAK disimpan; selalu dihitung dari
   tanggal_pemeriksaan (pdf_utils.nama_hari_id).
"""

import uuid
from datetime import date, datetime, timezone
from typing import Optional

from sqlalchemy import Column, DateTime
from sqlmodel import SQLModel, Field

# PENTING: JANGAN tambahkan `from __future__ import annotations` di file
# ini. Semua app/models/*.py di project ini SENGAJA tidak memakainya, karena
# kombinasi `from __future__ import annotations` + `List["ForwardRef"]`
# di Relationship() membuat SQLAlchemy gagal resolve type saat
# configure_mappers().


class SumberKetidaksesuaian:
    """Sumber ketidaksesuaian produk hasil pemeriksaan QC (FkpBapkp.sumber_ketidaksesuaian)."""
    INTERNAL  = "internal"
    PELANGGAN = "pelanggan"

    ALL = [INTERNAL, PELANGGAN]


class FkpBapkp(SQLModel, table=True):
    """Header BAPKP — 1 baris per FKP yang sudah diperiksa QC."""
    __tablename__ = "fkp_bapkp"

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)

    fkp_id: uuid.UUID = Field(foreign_key="fkp_complaints.id", unique=True, index=True)

    nomor_ba: str = Field(unique=True, index=True)

    # ── Field yang WAJIB diisi manual oleh QC lewat form ──────────────────
    tanggal_pemeriksaan: Optional[date] = None
    tanggal_diterima_qc: Optional[date] = None     # dipakai hitung tenggat_terpenuhi

    catatan_pemeriksaan: Optional[str] = None

    # "internal" | "pelanggan" (lihat SumberKetidaksesuaian)
    sumber_ketidaksesuaian: Optional[str] = Field(default=None, max_length=20)

    # ── Audit ───────────────────────────────────────────────────────────
    # sa_column=Column(DateTime(timezone=True)) WAJIB disamakan dgn pola
    # SELURUH created_at/updated_at di app/models/fkp.py.
    dibuat_oleh: uuid.UUID = Field(foreign_key="users.id")
    created_at: datetime = Field(
        default_factory=lambda: datetime.now(timezone.utc),
        sa_column=Column(DateTime(timezone=True)),
    )
    updated_at: datetime = Field(
        default_factory=lambda: datetime.now(timezone.utc),
        sa_column=Column(DateTime(timezone=True)),
    )