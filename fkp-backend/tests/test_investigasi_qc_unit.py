"""Unit test murni (tanpa DB) untuk Tahap 2. Test berbasis DB: lihat catatan di laporan."""
from datetime import date
from decimal import Decimal
from types import SimpleNamespace
from uuid import uuid4

import pytest
from pydantic import ValidationError

from app.schemas.bapkp import BapkpCreate, BapkpUpdate
from app.schemas.investigasi_qc import (
    HasilUjiInput, InvestigasiUpsert, ItemInput, KirimanBarisInput, KirimanInput, ProduksiInput,
)
from app.services.investigasi_qc_service import (
    ROLES_EDIT_INVESTIGASI, ROLES_LIHAT_INVESTIGASI, STATUS_QC_BOLEH_ISI,
    format_umur_hari, hitung_umur_hari, ringkas_hasil_uji,
)
from app.services.pdf_utils import format_hari_tanggal, nama_hari_id


# ─── hitung_umur_hari ───────────────────────────────────────────────────────
def test_umur_normal():
    assert hitung_umur_hari(date(2026, 5, 1), date(2026, 5, 11)) == 10
    assert hitung_umur_hari(date(2026, 5, 1), date(2026, 5, 1)) == 0


def test_umur_data_kurang():
    assert hitung_umur_hari(None, date(2026, 5, 1)) is None
    assert hitung_umur_hari(date(2026, 5, 1), None) is None


def test_umur_negatif():
    assert hitung_umur_hari(date(2026, 5, 10), date(2026, 5, 1)) is None


def test_format_umur():
    assert format_umur_hari(3) == "3 hari"
    assert format_umur_hari(None) is None


# ─── ringkas_hasil_uji ──────────────────────────────────────────────────────
def test_ringkas():
    hu = SimpleNamespace(kondisi_fisik="Menggumpal", aroma=None, warna="  ", tekstur="Lembab",
                         kadar_air_awal=Decimal("12.5"), kadar_air_investigasi=None, temuan_lain=None)
    assert ringkas_hasil_uji(hu) == "Kondisi fisik: Menggumpal; Tekstur: Lembab; Kadar air awal: 12,50%"
    assert ringkas_hasil_uji(None) == ""


# ─── nama hari ──────────────────────────────────────────────────────────────
def test_nama_hari():
    assert nama_hari_id(date(2026, 5, 12)) == "Selasa"
    assert nama_hari_id(date(2026, 11, 9)) == "Senin"
    assert nama_hari_id(None) is None
    assert format_hari_tanggal(date(2026, 5, 12)) == "Selasa, 12 Mei 2026"


# ─── schema: validasi & partial ─────────────────────────────────────────────
def test_string_strip_dan_kosong_jadi_none():
    m = HasilUjiInput(aroma="  apek ", warna="   ")
    assert m.aroma == "apek" and m.warna is None


def test_kadar_air_di_luar_rentang():
    with pytest.raises(ValidationError):
        HasilUjiInput(kadar_air_awal=Decimal("100.01"))
    with pytest.raises(ValidationError):
        ProduksiInput(kadar_air=Decimal("-1"))


def test_bulky_dan_satuan():
    assert ProduksiInput(bulky=Decimal("0.31")).bulky == Decimal("0.310")
    with pytest.raises(ValidationError):
        ProduksiInput(satuan_produksi="drum")
    assert ProduksiInput(satuan_stok="zak").satuan_stok == "zak"
    with pytest.raises(ValidationError):
        ProduksiInput(satuan_stok="karton")      # hanya zak/ball


def test_baris_validasi():
    with pytest.raises(ValidationError):
        KirimanBarisInput(tanggal_kirim=date(2026, 5, 11), distributor_id=uuid4(), jumlah=0, satuan="zak")
    ok = KirimanBarisInput(tanggal_kirim=date(2026, 5, 11), distributor_id=uuid4(), jumlah=94, satuan="ZAK")
    assert ok.satuan == "zak"


def test_partial_fields_set():
    m = HasilUjiInput(aroma=None)
    assert m.model_fields_set == {"aroma"}          # null eksplisit = kosongkan
    assert HasilUjiInput().model_fields_set == set()  # tidak dikirim = tidak disentuh
    k = KirimanInput()
    assert "baris" not in k.model_fields_set


def test_item_ganda_ditolak():
    i = uuid4()
    with pytest.raises(ValidationError):
        InvestigasiUpsert(items=[ItemInput(fkp_item_id=i), ItemInput(fkp_item_id=i)])


# ─── schema BAPKP ───────────────────────────────────────────────────────────
def test_sumber_ketidaksesuaian():
    assert BapkpCreate(sumber_ketidaksesuaian="Internal").sumber_ketidaksesuaian == "internal"
    assert BapkpUpdate(sumber_ketidaksesuaian="pelanggan").sumber_ketidaksesuaian == "pelanggan"
    with pytest.raises(ValidationError):
        BapkpCreate(sumber_ketidaksesuaian="vendor")
    assert not hasattr(BapkpCreate(), "hari_pemeriksaan")
    assert not hasattr(BapkpCreate(), "items")


# ─── guard role & status ────────────────────────────────────────────────────
def test_guard_role():
    assert ROLES_EDIT_INVESTIGASI == {"qc", "superadmin"}
    assert ROLES_LIHAT_INVESTIGASI == {"qc", "admin_ho", "rsm", "direktur", "superadmin"}
    for r in ("outlet", "distributor", "sc_spv", "apsm", "warehouse", "finance"):
        assert r not in ROLES_LIHAT_INVESTIGASI


def test_status_sinkron_bapkp_dan_dashboard():
    from app.services import bapkp_service, dashboard_service
    assert bapkp_service._STATUS_BOLEH_BUAT_BAPKP == set(STATUS_QC_BOLEH_ISI)
    assert set(dashboard_service.STATUS_BOLEH_BUAT_BAPKP) == set(STATUS_QC_BOLEH_ISI)