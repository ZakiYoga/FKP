"""
app/schemas/bapkp.py

Schema request/response untuk BAPKP (Berita Acara Pemeriksaan Keluhan
Pelanggan, SPP/QC/FORM/25).

CATATAN PENAMAAN: project ini SUDAH punya app/schemas/berita_acara.py
untuk dokumen BEDA (Berita Acara Pemusnahan, SPP/QC/FORM 26). Modul ini
sengaja dinamai "bapkp".

── ALUR PEMAKAIAN DARI FE ──────────────────────────────────────────────────
  1. GET   /api/fkp/{fkp_id}/bapkp/draft  -> BapkpDraftResponse (prefill)
  2. POST  /api/fkp/{fkp_id}/bapkp        body: BapkpCreate
  3. PATCH /api/fkp/{fkp_id}/bapkp        body: BapkpUpdate
  4. GET   /api/fkp/{fkp_id}/bapkp        -> BapkpResponse
  5. GET   /api/fkp/{fkp_id}/bapkp/pdf    -> file PDF

Data detail investigasi (hasil uji, kiriman, produksi) TIDAK ada di sini; lihat
app/schemas/investigasi_qc.py. BAPKP tidak lagi menulis FkpItem.kondisi_sample
dan tidak lagi menyimpan hari pemeriksaan (dihitung dari tanggal).
"""

from __future__ import annotations

from datetime import date, datetime
from typing import List, Literal, Optional
from uuid import UUID

from pydantic import BaseModel, Field, field_validator

from app.models.bapkp import SumberKetidaksesuaian


def _cek_sumber(v: Optional[str]) -> Optional[str]:
    if v is None:
        return v
    v = v.strip().lower()
    if not v:
        return None
    if v not in SumberKetidaksesuaian.ALL:
        raise ValueError(
            f"sumber_ketidaksesuaian harus salah satu dari: {', '.join(SumberKetidaksesuaian.ALL)}"
        )
    return v


class RingkasanPengiriman(BaseModel):
    """Dihitung dari sample shipment (app/services/sample_ringkasan.py), read-only."""
    status: Literal["seluruh", "sebagian", "tidak"]
    rincian: Optional[str] = None
    peringatan: List[str] = []


# ─── INPUT (dikirim FE) ─────────────────────────────────────────────────────

class BapkpCreate(BaseModel):
    """Payload pembuatan BAPKP baru untuk sebuah FKP (fkp_id dari path param)."""

    nomor_ba: Optional[str] = Field(default=None, max_length=100)
    tanggal_pemeriksaan: Optional[date] = None
    tanggal_diterima_qc: Optional[date] = None
    catatan_pemeriksaan: Optional[str] = None
    sumber_ketidaksesuaian: Optional[str] = Field(default=None, max_length=20)
    kesimpulan: Optional[str] = None

    @field_validator("sumber_ketidaksesuaian")
    @classmethod
    def _sumber(cls, v):
        return _cek_sumber(v)


class BapkpUpdate(BaseModel):
    """Sama seperti create, tapi semua field opsional (partial update)."""

    tanggal_pemeriksaan: Optional[date] = None
    tanggal_diterima_qc: Optional[date] = None
    catatan_pemeriksaan: Optional[str] = None
    sumber_ketidaksesuaian: Optional[str] = Field(default=None, max_length=20)
    kesimpulan: Optional[str] = None

    @field_validator("sumber_ketidaksesuaian")
    @classmethod
    def _sumber(cls, v):
        return _cek_sumber(v)


# ─── OUTPUT: DRAFT (auto-fill preview sebelum create) ──────────────────────

class BapkpDraftItem(BaseModel):
    """Data 1 produk dari FkpItem, ditampilkan read-only di form FE."""
    fkp_item_id: UUID
    nama_produk: str
    jenis_kemasan: Optional[str] = None
    batch_number: Optional[str] = None
    qty: Optional[int] = None
    expired_date: Optional[date] = None
    deskripsi_keluhan: Optional[str] = None
    ada_sample_keluhan: Optional[str] = None
    kondisi_sample: Optional[str] = None  # kondisi KEMASAN sample menurut pelapor (read-only)


class BapkpDraftResponse(BaseModel):
    """Response GET .../bapkp/draft -- auto-fill context untuk form FE."""
    fkp_id: UUID
    nomor_fkp: str
    tanggal_pengajuan: Optional[date] = None
    prioritas: Optional[str] = None

    outlet_nama: Optional[str] = None
    outlet_alamat: Optional[str] = None
    outlet_no_hp: Optional[str] = None
    outlet_email: Optional[str] = None
    distributor_nama: Optional[str] = None

    items: List[BapkpDraftItem]

    nomor_ba_disarankan: str
    sudah_ada_bapkp: bool   # True kalau FKP ini sudah pernah dibuatkan BAPKP
    sumber_ketidaksesuaian_disarankan: Optional[str] = None   # dari log investigasi QC bila ada
    tanggal_diterima_qc_disarankan: Optional[date] = None
    tanggal_pemeriksaan_disarankan: Optional[date] = None
    catatan_pemeriksaan_disarankan: Optional[str] = None
    pengiriman: RingkasanPengiriman


# ─── OUTPUT: FULL DETAIL (gabungan FKP + BAPKP) ────────────────────────────

class BapkpItemDetail(BaseModel):
    fkp_item_id: UUID       # = FkpItem.id
    nama_produk: str
    jenis_kemasan: Optional[str] = None
    batch_number: Optional[str] = None
    qty: Optional[int] = None
    expired_date: Optional[date] = None
    deskripsi_keluhan: Optional[str] = None
    ada_sample_keluhan: Optional[str] = None
    kondisi_sample: Optional[str] = None


class BapkpResponse(BaseModel):
    id: UUID
    fkp_id: UUID
    nomor_fkp: str
    nomor_ba: str

    tanggal_pemeriksaan: Optional[date] = None
    tanggal_diterima_qc: Optional[date] = None
    tenggat_terpenuhi: Optional[bool] = None   # DIHITUNG, bukan disimpan
    catatan_pemeriksaan: Optional[str] = None
    sumber_ketidaksesuaian: Optional[str] = None
    pengiriman: RingkasanPengiriman
    kesimpulan: Optional[str] = None

    outlet_nama: Optional[str] = None
    distributor_nama: Optional[str] = None

    items: List[BapkpItemDetail]

    dibuat_oleh: UUID
    created_at: datetime
    updated_at: datetime

    class Config:
        from_attributes = True
