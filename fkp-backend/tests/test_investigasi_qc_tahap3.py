"""
Test Tahap 3 yang TIDAK butuh database.
Belum tercakup (butuh fixture DB/conftest): qc GET draft kosong, PATCH lalu GET,
PATCH status tidak diizinkan -> 400, admin_ho GET sukses, PDF tidak membuat FkpDocument/file,
context BAPKP memuat nama penandatangan.
"""
import inspect
import re
from datetime import date, datetime, timezone
from decimal import Decimal
from types import SimpleNamespace
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from app.schemas.investigasi_qc import (
    FkpInfoOut, HasilUjiOut, InvestigasiResponse, ItemOut, KirimanBarisOut, KirimanOut, ProduksiOut,
)
from app.services import investigasi_qc_pdf_service as pdf_svc
from app.services import investigasi_qc_service as isvc
from app.services.fkp_pdf_service import TEMPLATES_DIR as FKP_DIR
from app.services.pdf_utils import build_jinja_env, format_angka_id

BAPKP_DIR = FKP_DIR.parent / "BAPKP"


# ─── format_angka_id ────────────────────────────────────────────────────────
def test_format_angka_id():
    assert format_angka_id(None) == "-"
    assert format_angka_id("") == "-"
    assert format_angka_id(12) == "12,00"
    assert format_angka_id(Decimal("12.5")) == "12,50"
    assert format_angka_id(Decimal("0.310")) == "0,31"
    assert format_angka_id(0.305, 2) == "0,31"      # ROUND_HALF_UP
    assert format_angka_id(7, 0) == "7"


# ─── helper context ─────────────────────────────────────────────────────────
def _item(**over):
    base = dict(fkp_item_id=uuid4(), nama_produk="Tepung Roti A", qty=3, jenis_kemasan="zak")
    base.update(over)
    return ItemOut(**base)


def _context(items, **fkp_over):
    fkp = dict(fkp_id=uuid4(), nomor_fkp="FKP/2026/11/001", sudah_ada=True)
    fkp.update(fkp_over)
    resp = InvestigasiResponse(fkp=FkpInfoOut(**fkp), items=items)
    ctx = pdf_svc.build_investigasi_context(resp)
    ctx["logo_base64"] = None      # jangan bergantung pada assets/logo.png di mesin test
    return ctx


def _render(ctx):
    return pdf_svc.render_investigasi_html(ctx)


# ─── Template investigasi ───────────────────────────────────────────────────
def test_render_konteks_lengkap():
    item = _item(
        batch_number="B-0412", expired_date=date(2026, 12, 1), tanggal_pembelian=date(2026, 5, 20),
        hasil_uji=HasilUjiOut(kondisi_fisik="Menggumpal", aroma="Apek", warna="Kusam", tekstur="Lembab",
                              kadar_air_awal=Decimal("12.50"), kadar_air_investigasi=Decimal("14.10"),
                              temuan_lain="Ada kutu"),
        kiriman=KirimanOut(
            tanggal_kirim=date(2026, 5, 11), distributor_nama="CV Salim Jaya Makmur Tegal",
            armada="Truk", nomor_kendaraan="AD 1234 XX", kondisi_armada="Bersih", jumlah=94, satuan="zak",
            kondisi_loading="Baik",
            baris=[
                KirimanBarisOut(id=uuid4(), tanggal_kirim=date(2026, 5, 11), distributor_id=uuid4(),
                                distributor_nama="CV Salim Jaya Makmur Tegal", jumlah=94, satuan="zak"),
                KirimanBarisOut(id=uuid4(), tanggal_kirim=date(2026, 5, 12), distributor_id=uuid4(),
                                distributor_nama="UD Maju Bersama", jumlah=10, satuan="ball"),
            ]),
        produksi=ProduksiOut(nama_karu="Budi", nama_qc="Sari", jumlah_produksi=500, satuan_produksi="zak",
                             tanggal_produksi=date(2026, 5, 4), shift="Shift 2", kadar_air=Decimal("11.00"),
                             bulky=Decimal("0.310"), umur_tepung_terigu="2 minggu", trouble_proses="Oven mati",
                             catatan="OK", stok_saat_ini=12, satuan_stok="zak"),
        umur_di_gudang_hari=7, umur_saat_investigasi_hari=30,
    )
    ctx = _context([item], tanggal_fkp=datetime(2026, 5, 20, 3, 0, tzinfo=timezone.utc),
                   asal_fkp="CV Salim Jaya Makmur Tegal", tanggal_investigasi=date(2026, 6, 3))
    html = _render(ctx)
    assert "DATA INVESTIGASI KOMPLAIN" in html
    assert "12,50 %" in html and "14,10 %" in html
    assert "0,31" in html
    assert "30 hari" in html and "7 hari" in html
    assert "Rabu, 3 Juni 2026" in html              # hari/tanggal investigasi
    assert "Umur Tepung Terigu" in html
    assert "UD Maju Bersama" in html
    assert html.count("CV Salim Jaya Makmur Tegal") >= 3   # asal FKP, tujuan kiriman, baris tabel
    assert "1. Tepung Roti A - 3 (zak)" in html


def test_render_konteks_kosong_tampil_strip():
    html = _render(_context([_item()]))
    assert "DATA INVESTIGASI KOMPLAIN" in html
    assert "Umur Tepung Terigu" not in html          # baris opsional hanya bila terisi
    assert re.search(r"Kadar Air Awal</td>\s*<td class=\"val\">-</td>", html)
    assert re.search(r"<td class=\"c\" colspan=\"4\">-</td>", html)   # baris kiriman kosong -> satu baris "-"


def test_render_tanpa_item():
    assert "DATA INVESTIGASI KOMPLAIN" in _render(_context([]))


def test_dua_item_dua_blok_produk():
    html = _render(_context([_item(nama_produk="Produk Satu"), _item(nama_produk="Produk Dua")]))
    assert len(re.findall(r'class="produk-title">Produk \d+ - ', html)) == 2


def test_jumlah_baris_kiriman_sesuai():
    baris = [KirimanBarisOut(id=uuid4(), tanggal_kirim=date(2026, 5, 11), distributor_id=uuid4(),
                             distributor_nama=f"Dist {i}", jumlah=i + 1, satuan="zak") for i in range(3)]
    html = _render(_context([_item(kiriman=KirimanOut(baris=baris))]))
    assert html.count('<td class="c">') == 3


def test_tidak_ada_elemen_terlarang():
    html = _render(_context([_item()]))
    assert "SPP/QC/FORM" not in html
    assert "Revisi" not in html
    assert "QR" not in html and "qr_code" not in html
    assert "<img" not in html                        # tanpa logo (logo_base64 None) dan tanpa QR/foto


# ─── Template BAPKP (setelah patch TAHAP3_PATCH.md) ─────────────────────────
def _bapkp_context(**item_over):
    item = dict(
        id="x", nama_produk="Tepung A", jenis_kemasan="zak", qty=5, batch_number="B1",
        deskripsi_keluhan="Berkutu", ada_sample_keluhan="ada", kondisi_sample="utuh",
        kondisi_lainnya_aktif=False, kondisi_lainnya_teks="", tanggal_kadaluarsa=date(2026, 12, 1),
        expired_date=date(2026, 12, 1), umur_produk="30 hari", tanggal_dikirim=date(2026, 5, 11),
        lama_di_gudang_spp="7 hari", foto_types=[], attachments=[],
    )
    item.update(item_over)
    return {
        "fkp": {"nomor_fkp": "FKP/1", "tanggal_pengajuan": datetime(2026, 5, 20, tzinfo=timezone.utc),
                "lokasi_pembelian": "Toko", "catatan_distributor": "-",
                "approved_by_direktur": None, "approved_by_rsm_final": uuid4()},
        "ba": {"nomor_ba": "001/BAPKP", "hari_pemeriksaan": "Selasa", "tanggal_pemeriksaan": date(2026, 6, 2),
               "tanggal_diterima_qc": date(2026, 5, 25), "tenggat_terpenuhi": True,
               "sumber_ketidaksesuaian": "internal"},
        "outlet": {"nama_toko": "Toko A", "alamat_lengkap": "Jl. A", "no_hp": "08", "email": "a@b.c",
                   "distributor_name": "CV X"},
        "items": [item],
        "submitted_by_name": "Pengaju", "apsm_name": "Apsm Nama", "marketing_name": "Mkt Nama",
        "direktur_name": "Dir Nama", "rsm_final_name": "Rsm Nama",
        "generated_at": datetime.now(timezone.utc), "logo_base64": None,
    }


def _render_bapkp(ctx):
    env = build_jinja_env([BAPKP_DIR, FKP_DIR])
    return env.get_template("bapkp_template.html").render(**ctx)


def test_bapkp_render_dan_perbaikan():
    html = _render_bapkp(_bapkp_context())
    assert "5 zak" in html and " pcs" not in html            # satuan dari jenis_kemasan
    assert "Tidak Ada" not in html                            # cabang 'tidak_ada' dihapus
    assert "Sumber Ketidaksesuaian" in html and "Internal" in html
    for nama in ("Pengaju", "Apsm Nama", "Mkt Nama", "Rsm Nama"):   # TTD kolom 1-4
        assert nama in html
    assert "Dir Nama" not in html                             # direktur tidak approve -> kolom 4 = RSM


def test_bapkp_tabel_ttd_utuh():
    html = _render_bapkp(_bapkp_context())
    assert html.count('class="tbl-ttd"') == 1
    for judul in ("Diajukan Oleh", "Direview Oleh", "Diketahui Oleh", "Disetujui Oleh"):
        assert judul in html
    # semua <tr> tanda tangan harus berada di dalam tabel .tbl-ttd
    blok = html.split('class="tbl-ttd"', 1)[1].split("</table>", 1)[0]
    assert blok.count("<td>") == 4 and blok.count("<th>") == 4


def test_bapkp_kondisi_kemasan_plastik_dan_lainnya():
    html = _render_bapkp(_bapkp_context(
        kondisi_sample="kemasan_plastik", kondisi_lainnya_aktif=True,
        kondisi_lainnya_teks="Kemasan Plastik (sample kecil untuk analisa QC)"))
    assert "Kemasan Plastik (sample kecil untuk analisa QC)" in html
    assert "kemasan_plastik" not in html                      # bukan teks mentah
    html2 = _render_bapkp(_bapkp_context(
        kondisi_sample="lainnya", kondisi_lainnya_aktif=True, kondisi_lainnya_teks="Karung robek"))
    assert "Karung robek" in html2


def test_bapkp_sumber_kosong_tampil_strip():
    ctx = _bapkp_context()
    ctx["ba"]["sumber_ketidaksesuaian"] = None
    html = _render_bapkp(ctx)
    assert re.search(r"Sumber Ketidaksesuaian</td>\s*<td class=\"val\">\s*-\s*</td>", html)


# ─── Route: terdaftar ───────────────────────────────────────────────────────
# Bukti "tidak tertimpa route lain" ada di test_role_eksternal_403_di_get_patch_pdf,
# yang menembus sampai guard router investigasi-qc.
def test_route_investigasi_qc_terdaftar():
    from app.main import app
    paths = app.openapi()["paths"]
    for suffix, methods in (("", {"get", "patch"}), ("/pdf", {"get"})):
        key = f"/api/fkp/{{fkp_id}}/investigasi-qc{suffix}"
        assert key in paths and methods <= set(paths[key]), f"{key} belum terdaftar di app/main.py"


# ─── Router: auth & guard role (tanpa DB; permission DB di-patch) ───────────
@pytest.fixture
def client(monkeypatch):
    from app.main import app
    from app.core.database import get_db
    from app.core.dependencies import get_current_user, get_kode_role
    from app.api.endpoints import investigasi_qc_router as router_mod

    async def _noop(*a, **k):
        return None

    async def _fake_db():
        yield None

    monkeypatch.setattr(isvc, "require_permission", _noop)
    monkeypatch.setattr(router_mod, "require_permission", _noop)
    app.dependency_overrides[get_db] = _fake_db
    app.dependency_overrides[get_current_user] = lambda: SimpleNamespace(id=uuid4())
    holder = {"role": "outlet"}
    app.dependency_overrides[get_kode_role] = lambda: holder["role"]
    c = TestClient(app)
    c.holder = holder
    yield c
    app.dependency_overrides.clear()


def test_tanpa_login_401():
    from app.main import app
    from app.core.database import get_db

    async def _fake_db():
        yield None

    app.dependency_overrides[get_db] = _fake_db
    try:
        r = TestClient(app).get(f"/api/fkp/{uuid4()}/investigasi-qc")
        # Skema auth proyek ini (get_current_user) mengembalikan 403 untuk token kosong
        # (perilaku global, bukan dari router ini). Yang diuji: request anonim DITOLAK.
        assert r.status_code in (401, 403)
    finally:
        app.dependency_overrides.clear()


@pytest.mark.parametrize("role", ["outlet", "distributor", "sc_spv", "apsm"])
def test_role_eksternal_403_di_get_patch_pdf(client, role):
    client.holder["role"] = role
    fid = uuid4()
    assert client.get(f"/api/fkp/{fid}/investigasi-qc").status_code == 403
    assert client.patch(f"/api/fkp/{fid}/investigasi-qc", json={}).status_code == 403
    assert client.get(f"/api/fkp/{fid}/investigasi-qc/pdf").status_code == 403


def test_admin_ho_tidak_boleh_patch(client):
    client.holder["role"] = "admin_ho"
    assert client.patch(f"/api/fkp/{uuid4()}/investigasi-qc", json={}).status_code == 403


# ─── PDF: tidak menyimpan ke disk / FkpDocument ─────────────────────────────
def test_service_pdf_tidak_menulis_disk_atau_fkpdocument():
    src = inspect.getsource(pdf_svc)
    assert "FkpDocument" not in src.replace("FkpDocument,", "").split('"""', 2)[2]
    for kata in ("open(", "write_bytes", "write_text", "upload_dir", "settings.UPLOAD"):
        assert kata not in src.split('"""', 2)[2]


def test_pdf_penuh_bila_weasyprint_tersedia():
    try:
        pdf = pdf_svc.generate_investigasi_pdf_from_context(_context([_item(), _item()]))
    except (ImportError, OSError):
        pytest.skip("WeasyPrint/lib sistemnya tidak tersedia di lingkungan test")
    assert pdf.startswith(b"%PDF")