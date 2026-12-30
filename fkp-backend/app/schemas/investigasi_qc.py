"""
app/schemas/investigasi_qc.py

Schema request/response "Data Investigasi Komplain" (lampiran BAPKP).

Input bersifat PARTIAL (QC mengisi bertahap). Servis memakai `model_fields_set`:
  - field yang TIDAK dikirim  -> nilai lama tidak diubah
  - field yang dikirim `null` -> nilai dikosongkan
  - objek bersarang (hasil_uji / kiriman / produksi) yang tidak dikirim atau
    dikirim `null` -> tidak disentuh (tidak ada cara menghapus satu bagian
    sekaligus; kosongkan field-nya satu per satu).
  - kiriman.baris: tidak dikirim / null -> tidak disentuh; list (termasuk []) ->
    REPLACE seluruh baris item itu.

Semua string di-strip; string kosong -> None.
"""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import List, Optional
from uuid import UUID

from pydantic import BaseModel, Field, field_validator

from app.models.fkp import JenisKemasan

_DUA_DESIMAL = Decimal("0.01")
_TIGA_DESIMAL = Decimal("0.001")
_SATUAN_STOK_BOLEH = (JenisKemasan.ZAK, JenisKemasan.BALL)


def _cek_satuan(v: Optional[str], boleh) -> Optional[str]:
    if v is None:
        return v
    v = v.lower()
    if v not in boleh:
        raise ValueError(f"satuan harus salah satu dari: {', '.join(boleh)}")
    return v


# ═════════════════════════════════════════════════════════════════════════
# INPUT
# ═════════════════════════════════════════════════════════════════════════

class _InputBase(BaseModel):
    @field_validator("*", mode="before")
    @classmethod
    def _strip_kosong_jadi_none(cls, v):
        if isinstance(v, str):
            v = v.strip()
            return v or None
        return v


class HasilUjiInput(_InputBase):
    kondisi_fisik: Optional[str] = None
    aroma: Optional[str] = Field(default=None, max_length=255)
    warna: Optional[str] = Field(default=None, max_length=255)
    tekstur: Optional[str] = Field(default=None, max_length=255)
    kadar_air_awal: Optional[Decimal] = Field(default=None, ge=0, le=100)
    kadar_air_investigasi: Optional[Decimal] = Field(default=None, ge=0, le=100)
    temuan_lain: Optional[str] = None

    @field_validator("kadar_air_awal", "kadar_air_investigasi")
    @classmethod
    def _bulatkan_persen(cls, v):
        return v.quantize(_DUA_DESIMAL) if v is not None else v


class KirimanBarisInput(_InputBase):
    tanggal_kirim: date
    distributor_id: UUID
    jumlah: int = Field(gt=0)
    satuan: str

    @field_validator("satuan")
    @classmethod
    def _satuan(cls, v):
        return _cek_satuan(v, JenisKemasan.ALL)


class KirimanInput(_InputBase):
    tanggal_kirim: Optional[date] = None
    distributor_id: Optional[UUID] = None
    armada: Optional[str] = Field(default=None, max_length=100)
    nomor_kendaraan: Optional[str] = Field(default=None, max_length=20)
    kondisi_armada: Optional[str] = None
    jumlah: Optional[int] = Field(default=None, ge=0)
    satuan: Optional[str] = None
    kondisi_loading: Optional[str] = None
    # tidak dikirim / null -> baris tidak disentuh; list -> REPLACE seluruh baris
    baris: Optional[List[KirimanBarisInput]] = None

    @field_validator("satuan")
    @classmethod
    def _satuan(cls, v):
        return _cek_satuan(v, JenisKemasan.ALL)


class ProduksiInput(_InputBase):
    nama_karu: Optional[str] = Field(default=None, max_length=150)
    nama_qc: Optional[str] = Field(default=None, max_length=150)
    jumlah_produksi: Optional[int] = Field(default=None, ge=0)
    satuan_produksi: Optional[str] = None
    tanggal_produksi: Optional[date] = None
    shift: Optional[str] = Field(default=None, max_length=50)
    kadar_air: Optional[Decimal] = Field(default=None, ge=0, le=100)
    # Angka murni; format koma ("0,31") ditangani FE.
    bulky: Optional[Decimal] = Field(default=None, ge=0, le=Decimal("9999999.999"))
    umur_tepung_terigu: Optional[str] = Field(default=None, max_length=50)
    trouble_proses: Optional[str] = None
    catatan: Optional[str] = None
    stok_saat_ini: Optional[int] = Field(default=None, ge=0)
    satuan_stok: Optional[str] = None
    stok_ton: Optional[Decimal] = Field(default=None, ge=0, le=Decimal("999999999.999"))

    @field_validator("satuan_produksi")
    @classmethod
    def _satuan_produksi(cls, v):
        return _cek_satuan(v, JenisKemasan.ALL)

    @field_validator("satuan_stok")
    @classmethod
    def _satuan_stok(cls, v):
        return _cek_satuan(v, _SATUAN_STOK_BOLEH)

    @field_validator("kadar_air")
    @classmethod
    def _bulatkan_persen(cls, v):
        return v.quantize(_DUA_DESIMAL) if v is not None else v

    @field_validator("bulky", "stok_ton")
    @classmethod
    def _bulatkan_tiga_desimal(cls, v):
        return v.quantize(_TIGA_DESIMAL) if v is not None else v


class ItemInput(_InputBase):
    fkp_item_id: UUID
    hasil_uji: Optional[HasilUjiInput] = None
    kiriman: Optional[KirimanInput] = None
    produksi: Optional[ProduksiInput] = None


class InvestigasiUpsert(_InputBase):
    tanggal_investigasi: Optional[date] = None
    catatan_umum: Optional[str] = None
    items: Optional[List[ItemInput]] = None

    @field_validator("items")
    @classmethod
    def _item_tidak_ganda(cls, v):
        if v is None:
            return v
        ids = [i.fkp_item_id for i in v]
        if len(ids) != len(set(ids)):
            raise ValueError("fkp_item_id tidak boleh muncul lebih dari sekali dalam satu request.")
        return v


# ═════════════════════════════════════════════════════════════════════════
# OUTPUT
# ═════════════════════════════════════════════════════════════════════════

class SampleRingkas(BaseModel):
    id: UUID
    status: str
    nomor_resi: Optional[str] = None
    tanggal_kirim: Optional[date] = None
    qty_sample: int
    hasil_uji_id: Optional[UUID] = None


class HasilUjiOut(BaseModel):
    kondisi_fisik: Optional[str] = None
    aroma: Optional[str] = None
    warna: Optional[str] = None
    tekstur: Optional[str] = None
    kadar_air_awal: Optional[Decimal] = None
    kadar_air_investigasi: Optional[Decimal] = None
    temuan_lain: Optional[str] = None


class KirimanBarisOut(BaseModel):
    id: UUID
    tanggal_kirim: date
    distributor_id: UUID
    distributor_nama: Optional[str] = None
    jumlah: int
    satuan: str


class KirimanOut(BaseModel):
    tanggal_kirim: Optional[date] = None
    distributor_id: Optional[UUID] = None
    distributor_nama: Optional[str] = None
    armada: Optional[str] = None
    nomor_kendaraan: Optional[str] = None
    kondisi_armada: Optional[str] = None
    jumlah: Optional[int] = None
    satuan: Optional[str] = None
    kondisi_loading: Optional[str] = None
    baris: List[KirimanBarisOut] = Field(default_factory=list)


class ProduksiOut(BaseModel):
    nama_karu: Optional[str] = None
    nama_qc: Optional[str] = None
    jumlah_produksi: Optional[int] = None
    satuan_produksi: Optional[str] = None
    tanggal_produksi: Optional[date] = None
    shift: Optional[str] = None
    kadar_air: Optional[Decimal] = None
    bulky: Optional[Decimal] = None
    umur_tepung_terigu: Optional[str] = None
    trouble_proses: Optional[str] = None
    catatan: Optional[str] = None
    stok_saat_ini: Optional[int] = None
    satuan_stok: Optional[str] = None
    stok_ton: Optional[Decimal] = None


class FkpInfoOut(BaseModel):
    fkp_id: UUID
    nomor_fkp: str
    tanggal_fkp: Optional[datetime] = None            # FkpComplaint.tanggal_pengajuan
    asal_fkp: Optional[str] = None                    # nama distributor FKP
    tanggal_diterima_qc: Optional[datetime] = None    # diturunkan dari FkpStatusLog, TIDAK disimpan
    tanggal_investigasi: Optional[date] = None
    catatan_umum: Optional[str] = None
    sudah_ada: bool = False                           # header investigasi sudah tersimpan


class ItemOut(BaseModel):
    # read-only dari FKP
    fkp_item_id: UUID
    nama_produk: str
    qty: int                                          # jumlah keluhan
    jenis_kemasan: Optional[str] = None
    batch_number: Optional[str] = None                # kode produksi
    expired_date: Optional[date] = None
    tanggal_pembelian: Optional[date] = None
    ada_sample_keluhan: Optional[str] = None
    kondisi_sample: Optional[str] = None              # kemasan sample menurut pelapor (read-only)
    samples: List[SampleRingkas] = Field(default_factory=list)
    # tersimpan (selalu objek, kosong bila belum diisi)
    hasil_uji: HasilUjiOut = Field(default_factory=HasilUjiOut)
    kiriman: KirimanOut = Field(default_factory=KirimanOut)
    produksi: ProduksiOut = Field(default_factory=ProduksiOut)
    # hitungan (tidak disimpan; None bila data kurang atau hasil negatif)
    umur_di_gudang_hari: Optional[int] = None
    umur_saat_investigasi_hari: Optional[int] = None


class InvestigasiResponse(BaseModel):
    fkp: FkpInfoOut
    items: List[ItemOut]