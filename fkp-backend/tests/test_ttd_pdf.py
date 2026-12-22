"""
Tahap 4: kolom tanda tangan digital pada PDF/HTML Formulir FKP.

Bagian atas: fungsi murni (tanpa DB). Bagian bawah: data nyata di PostgreSQL, alur
fkp_service ASLI (RBAC lama dan notifikasi diganti seperti tes Tahap 2/3), template
Jinja2 asli, dan WeasyPrint asli untuk PDF.
"""
import re
from io import BytesIO
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pdfplumber
import pytest
import pytest_asyncio

from app.core.config import settings
from app.models.fkp import FkpStatus, JalurFkp
from app.schemas.fkp import RevisionRequest
from app.services import fkp_pdf_service as pdf
from app.services import fkp_service as fs
from app.services import signature_asset_service as asset_svc
from app.services.pdf_utils import format_date
from tests.conftest import auth_header, make_resolusi
from tests.test_ttd_flow_integration import Dunia

pytestmark = pytest.mark.asyncio

B64_A = "QUFBQQ=="   # "AAAA"
B64_B = "QkJCQg=="   # "BBBB"


@pytest.fixture(autouse=True)
def _tanpa_rbac_dan_notifikasi(monkeypatch):
    monkeypatch.setattr(fs, "require_permission", AsyncMock())
    monkeypatch.setattr(fs, "_check_apsm_area_scope", AsyncMock())
    monkeypatch.setattr(fs, "kirim_notifikasi_transisi", AsyncMock())
    monkeypatch.setattr(fs, "trigger_email_after_transition", AsyncMock())


# ═════════════════════════════════════════════════════════════════════════════
# Fungsi murni
# ═════════════════════════════════════════════════════════════════════════════

def item(qty, kemasan=None, produk_kemasan=None):
    produk = SimpleNamespace(jenis_kemasan=produk_kemasan) if produk_kemasan is not None else None
    return SimpleNamespace(qty=qty, jenis_kemasan=kemasan, product=produk)


def test_total_qty_jalur_hanya_zak_ball_karton_seperti_backend():
    items = [item(4, "zak"), item(3, "ball"), item(2, "karton"), item(50, "pcs"), item(9, "renceng")]
    assert pdf.hitung_total_qty_jalur_tampilan(items) == 9          # pcs/renceng tidak dihitung


def test_total_qty_jalur_fallback_kemasan_produk_dan_tanpa_produk():
    assert pdf.hitung_total_qty_jalur_tampilan([item(5, None, "zak")]) == 5
    assert pdf.hitung_total_qty_jalur_tampilan([item(5, "pcs", "zak")]) == 0   # item menang atas produk
    assert pdf.hitung_total_qty_jalur_tampilan([item(5, None, None)]) == 0
    assert pdf.hitung_total_qty_jalur_tampilan([]) == 0


def test_jalur_tampilan_membaca_fkp_jalur_bukan_menjumlah():
    # jalur terisi dihormati walau jumlah qty "berkata lain"
    assert pdf.tentukan_jalur_tampilan(JalurFkp.APPROVAL_DIREKTUR, 1) == JalurFkp.APPROVAL_DIREKTUR
    assert pdf.tentukan_jalur_tampilan(JalurFkp.APPROVAL_RSM, 500) == JalurFkp.APPROVAL_RSM


def test_jalur_tampilan_sementara_sebelum_admin_ho_review_batas_10():
    assert pdf.tentukan_jalur_tampilan(None, 0) == JalurFkp.APPROVAL_RSM
    assert pdf.tentukan_jalur_tampilan(None, 10) == JalurFkp.APPROVAL_RSM      # tepat 10 → RSM (kendala #8)
    assert pdf.tentukan_jalur_tampilan(None, 11) == JalurFkp.APPROVAL_DIREKTUR


def test_jalur_pcs_memakai_tata_letak_jalur_rsm():
    assert pdf.tentukan_jalur_tampilan(JalurFkp.PCS, 99) == JalurFkp.APPROVAL_RSM


def ttd(nama, user_id=None, instansi=None, gambar=B64_A, tgl=None):
    from datetime import datetime, timezone
    return {"nama": nama, "instansi": instansi, "user_id": user_id, "image_base64": gambar,
            "signed_at": tgl or datetime(2026, 11, 20, 18, 30, tzinfo=timezone.utc)}


def test_kolom_empat_dan_lima_dengan_lebar_100_per_n():
    k4 = pdf.susun_kolom_ttd(["pengaju", "apsm", "admin", "rsm"], {}, {})
    k5 = pdf.susun_kolom_ttd(["pengaju", "apsm", "admin", "rsm", "direktur"], {}, {})
    assert [k["slot"] for k in k4] == ["pengaju", "apsm", "admin", "rsm"] and {k["lebar"] for k in k4} == {"25"}
    assert [k["slot"] for k in k5][-1] == "direktur" and {k["lebar"] for k in k5} == {"20"}


def test_header_kolom_sesuai_template_lama_dan_direktur_tidak_berlabel_msm():
    k = {x["slot"]: x for x in pdf.susun_kolom_ttd(["pengaju", "apsm", "admin", "rsm", "direktur"], {}, {})}
    assert (k["pengaju"]["judul"], k["pengaju"]["kecil"]) == ("Diajukan Oleh", "(Outlet / Distributor)")
    assert (k["apsm"]["judul"], k["apsm"]["kecil"]) == ("Direview Oleh", "(APSM)")
    assert (k["admin"]["judul"], k["admin"]["kecil"]) == ("Diketahui Oleh", "(Marketing)")
    assert (k["rsm"]["judul"], k["rsm"]["kecil"]) == ("Disetujui Oleh", "(MSM)")
    assert (k["direktur"]["judul"], k["direktur"]["kecil"]) == ("Disetujui Oleh", "(Direktur)")


def test_kolom_dengan_ttd_memakai_nama_terang_gambar_tanggal_signed_at():
    t = ttd("Siti Aminah", instansi="Outlet Maju")
    k = pdf.susun_kolom_ttd(["pengaju", "apsm"], {"pengaju": t, "apsm": ttd("Pak Budi", instansi="TIDAK DIPAKAI")},
                            {"pengaju": "Akun Outlet Bersama", "apsm": "Nama Lama"})
    pengaju, apsm = k
    assert pengaju["nama"] == "Siti Aminah"                      # nama terang, bukan nama akun
    assert pengaju["instansi"] == "Outlet Maju" and pengaju["gambar"] == B64_A
    assert pengaju["tanggal"] == t["signed_at"]
    assert apsm["nama"] == "Pak Budi" and apsm["instansi"] is None   # approver: tanpa baris instansi


def test_kolom_tanpa_ttd_tampilan_lama():
    from datetime import datetime, timezone
    pengajuan = datetime(2026, 11, 1, tzinfo=timezone.utc)
    k = pdf.susun_kolom_ttd(["pengaju", "apsm", "admin", "rsm"], {},
                            {"pengaju": "Akun A", "apsm": "APSM A", "admin": "", "rsm": "RSM A"}, pengajuan)
    assert [x["nama"] for x in k] == ["Akun A", "APSM A", "", "RSM A"]
    assert all(x["gambar"] is None and x["instansi"] is None for x in k)
    assert k[0]["tanggal"] == pengajuan and all(x["tanggal"] is None for x in k[1:])


def test_kolom_campuran_sebagian_slot_bertanda_tangan():
    k = pdf.susun_kolom_ttd(["pengaju", "apsm"], {"pengaju": ttd("Siti")}, {"pengaju": "x", "apsm": "APSM Lama"})
    assert k[0]["gambar"] and k[0]["nama"] == "Siti"
    assert k[1]["gambar"] is None and k[1]["nama"] == "APSM Lama"


def test_aturan_apsm_satu_slot_menampilkan_ttd_pengaju_di_kolom_apsm():
    apsm_id = object()
    asli = {"pengaju": ttd("APSM Satu", user_id=apsm_id)}
    hasil = pdf.terapkan_aturan_apsm_satu_slot(asli, apsm_id)
    assert hasil["apsm"]["nama"] == "APSM Satu" and hasil["apsm"]["image_base64"] == B64_A
    assert "apsm" not in asli                                    # argumen tidak diubah
    assert hasil["apsm"] is not hasil["pengaju"]


def test_aturan_apsm_satu_slot_tidak_berlaku_bila_orang_berbeda_atau_belum_review():
    a, b = object(), object()
    asli = {"pengaju": ttd("P", user_id=a)}
    assert "apsm" not in pdf.terapkan_aturan_apsm_satu_slot(asli, b)
    assert "apsm" not in pdf.terapkan_aturan_apsm_satu_slot(asli, None)      # APSM belum me-review
    assert pdf.terapkan_aturan_apsm_satu_slot({}, a) == {}


def test_aturan_apsm_satu_slot_tidak_menimpa_ttd_apsm_yang_sudah_ada():
    a = object()
    asli = {"pengaju": ttd("P", user_id=a), "apsm": ttd("Asli APSM", user_id=a, gambar=B64_B)}
    assert pdf.terapkan_aturan_apsm_satu_slot(asli, a)["apsm"]["nama"] == "Asli APSM"


# ═════════════════════════════════════════════════════════════════════════════
# Data nyata
# ═════════════════════════════════════════════════════════════════════════════

@pytest_asyncio.fixture
async def d(db):
    dunia = await Dunia(db).siap()
    for nama in ("pengaju", "apsm", "admin", "rsm", "direktur"):
        u = getattr(dunia, nama)
        u.first_name = f"Akun{nama.title()}"
        db.add(u)
    await db.commit()
    return dunia


async def html_dari(d):
    ctx, _ = await pdf.bangun_context_fkp(d.fkp_id, d.db)
    return pdf.render_fkp_html(ctx), ctx


def blok_ttd(html: str) -> str:
    a = html.index('<table class="tbl-ttd">')
    return html[a:html.index("</table>", a)]


def th_lebar(html):
    return re.findall(r'<th style="width: ([\d.]+)%"', blok_ttd(html))


def jumlah_gambar_ttd(html):
    return len(re.findall(r'class="ttd-img"', blok_ttd(html)))


async def sampai_rsm_final(d):
    await d.submit()
    await d.review_apsm()
    await d.review_admin()
    await make_resolusi(d.db, d.fkp_id, d.admin.id)


async def b64_aset(d, nama):
    from app.models.signature import UserSignatureAsset
    a = await d.db.get(UserSignatureAsset, d.aset[nama].asset_id)
    return asset_svc.load_asset_base64(a)


async def test_jalur_rsm_empat_kolom_semua_bertanda_tangan(d):
    await sampai_rsm_final(d)
    await d.rsm_final()
    html, ctx = await html_dari(d)
    assert th_lebar(html) == ["25"] * 4
    assert jumlah_gambar_ttd(html) == 4
    b = blok_ttd(html)
    for nama in ("Nama Pengaju", "Nama Apsm", "Nama Admin", "Nama Rsm"):     # nama terang dari aset
        assert nama in b
    assert "AkunPengaju" not in b and "AkunApsm" not in b                      # bukan nama akun
    assert "Nama Direktur" not in b and "(Direktur)" not in b
    assert "(MSM)" in b and b.count("Outlet Toko Makmur") == 1                 # instansi hanya di pengaju
    assert ctx["is_jalur_cepat"] is True and ctx["jalur_tampilan"] == JalurFkp.APPROVAL_RSM
    # gambar di HTML = bytes file aset yang tersimpan
    assert await b64_aset(d, "pengaju") in b and await b64_aset(d, "rsm") in b


async def test_tanggal_dari_signed_at_dalam_wib_bukan_placeholder(d):
    await sampai_rsm_final(d)
    await d.rsm_final()
    html, _ = await html_dari(d)
    aktif = await d.aktif()
    b = blok_ttd(html)
    for slot, sig in aktif.items():
        assert f"Tgl: {format_date(sig.signed_at)}" in b
    assert "____/____/20___" not in b


async def test_jalur_direktur_lima_kolom_rsm_dan_direktur_tercetak(db):
    d = await Dunia(db).siap(qty=11)
    await d.submit()
    await d.review_apsm()
    await d.review_admin()
    await make_resolusi(db, d.fkp_id, d.admin.id)
    await d.set_status(FkpStatus.RSM_APPROVAL_RESOLUSI)
    from app.services import fkp_service as fsvc
    from app.schemas.fkp import DirekturApproveRequest, RsmApproveRequest
    await fsvc.rsm_approve_resolusi(d.fkp_id, RsmApproveRequest(disetujui=True), d.rsm, "rsm", db, ttd=d.aset["rsm"])
    await fsvc.direktur_approve(d.fkp_id, DirekturApproveRequest(disetujui=True), d.direktur, "direktur", db,
                                ttd=d.aset["direktur"])
    html, ctx = await html_dari(d)
    assert th_lebar(html) == ["20"] * 5 and jumlah_gambar_ttd(html) == 5
    b = blok_ttd(html)
    assert "Nama Rsm" in b and "Nama Direktur" in b and "(MSM)" in b and "(Direktur)" in b
    assert ctx["is_jalur_cepat"] is False and ctx["label_catatan_msm_final"] == "Catatan MSM (Resolusi)"


async def test_jalur_direktur_belum_disetujui_direktur_tidak_lagi_tercetak_msm(db):
    """Bug lama: kolom ke-4 bergantung approved_by_direktur sehingga tercetak 'MSM' dan RSM hilang."""
    d = await Dunia(db).siap(qty=11)
    await d.submit()
    await d.review_apsm()
    await d.review_admin()
    await make_resolusi(db, d.fkp_id, d.admin.id)
    await d.set_status(FkpStatus.RSM_APPROVAL_RESOLUSI)
    from app.schemas.fkp import RsmApproveRequest
    await fs.rsm_approve_resolusi(d.fkp_id, RsmApproveRequest(disetujui=True), d.rsm, "rsm", db, ttd=d.aset["rsm"])
    html, _ = await html_dari(d)           # status direktur_approval: Direktur belum approve
    b = blok_ttd(html)
    assert th_lebar(html) == ["20"] * 5
    assert b.count("(MSM)") == 1 and b.count("(Direktur)") == 1                # keduanya hadir, tidak saling menimpa
    assert "Nama Rsm" in b and "Nama Direktur" not in b                        # RSM bertanda tangan, Direktur kosong
    assert jumlah_gambar_ttd(html) == 4


async def test_jalur_belum_ditentukan_fallback_empat_kolom_dan_lima_bila_qty_besar(db, d):
    await d.submit()                                # status submitted, jalur None
    assert (await d.fkp()).jalur is None
    html, ctx = await html_dari(d)
    assert th_lebar(html) == ["25"] * 4 and jumlah_gambar_ttd(html) == 1       # hanya pengaju
    assert "Nama Pengaju" in blok_ttd(html) and ctx["jalur_tampilan"] == JalurFkp.APPROVAL_RSM

    d2 = await Dunia(db).siap(qty=11)
    await d2.submit()
    html2, ctx2 = await html_dari(d2)
    assert th_lebar(html2) == ["20"] * 5 and ctx2["jalur_tampilan"] == JalurFkp.APPROVAL_DIREKTUR


async def test_jalur_dibaca_dari_fkp_jalur_bukan_jumlah_qty(db, d):
    """qty 3 zak = jalur RSM menurut jumlah, tetapi fkp.jalur = approval_direktur → 5 kolom."""
    await d.submit()
    await d.set_status(FkpStatus.APSM_REVIEWED, jalur=JalurFkp.APPROVAL_DIREKTUR)
    html, ctx = await html_dari(d)
    assert th_lebar(html) == ["20"] * 5 and ctx["is_jalur_cepat"] is False

    d2 = await Dunia(db).siap(qty=50)               # kebalikannya
    await d2.submit()
    await d2.set_status(FkpStatus.APSM_REVIEWED, jalur=JalurFkp.APPROVAL_RSM)
    html2, ctx2 = await html_dari(d2)
    assert th_lebar(html2) == ["25"] * 4 and ctx2["is_jalur_cepat"] is True


async def test_jumlah_pcs_tidak_ikut_menentukan_jalur_tampilan(db):
    d = await Dunia(db).siap(qty=8)
    from tests.conftest import make_item, make_produk
    await make_item(db, d.fkp_id, await make_produk(db, "pcs"), qty=100, kemasan="pcs")
    ctx, _ = await pdf.bangun_context_fkp(d.fkp_id, db)
    assert ctx["jalur_tampilan"] == JalurFkp.APPROVAL_RSM       # 8 zak + 100 pcs → 8 ≤ 10 (aturan backend)


async def test_fkp_lama_tanpa_ttd_tampilan_lama_nama_dari_sumber_lama(db, d, monkeypatch):
    monkeypatch.setattr(settings, "SIGNATURE_REQUIRED", False)
    await d.submit(ttd=None)
    await d.review_apsm(ttd=None)
    await d.review_admin(ttd=None)
    await make_resolusi(db, d.fkp_id, d.admin.id)
    await d.rsm_final(ttd=None)
    assert await d.sigs() == []
    html, _ = await html_dari(d)
    b = blok_ttd(html)
    assert th_lebar(html) == ["25"] * 4 and jumlah_gambar_ttd(html) == 0
    for nama in ("AkunPengaju", "AkunApsm", "AkunAdmin", "AkunRsm"):
        assert nama in b, nama
    assert b.count("____/____/20___") == 3                      # approver tanpa tanggal; pengaju tanggal pengajuan


async def test_fkp_lama_jalur_direktur_nama_rsm_dari_status_log(db):
    d = await Dunia(db).siap(qty=11)
    d.rsm.first_name = "RsmResolusi"
    db.add(d.rsm)
    await db.commit()
    import app.core.config as cfg
    cfg.settings.SIGNATURE_REQUIRED = False
    try:
        await d.submit(ttd=None)
        await d.review_apsm(ttd=None)
        await d.review_admin(ttd=None)
        await make_resolusi(db, d.fkp_id, d.admin.id)
        await d.set_status(FkpStatus.RSM_APPROVAL_RESOLUSI)
        from app.schemas.fkp import RsmApproveRequest
        await fs.rsm_approve_resolusi(d.fkp_id, RsmApproveRequest(disetujui=True), d.rsm, "rsm", db)
    finally:
        cfg.settings.SIGNATURE_REQUIRED = True
    html, _ = await html_dari(d)
    assert th_lebar(html) == ["20"] * 5 and "RsmResolusi" in blok_ttd(html)    # RSM tercetak di jalur Direktur


async def test_ttd_superseded_tidak_tercetak(db, d):
    await sampai_rsm_final(d)
    await d.set_status(FkpStatus.RSM_APPROVAL_FINAL)
    await fs.request_revision(d.fkp_id, RevisionRequest(catatan="ulang"), d.rsm, "rsm", db)   # admin batal
    html, _ = await html_dari(d)
    b = blok_ttd(html)
    assert "Nama Admin" not in b and jumlah_gambar_ttd(html) == 2        # tinggal pengaju + APSM
    assert "AkunAdmin" in b                                              # tampilan lama utk slot tanpa ttd aktif


async def test_apsm_pengaju_sekaligus_reviewer_kolom_apsm_menampilkan_ttd_yang_sama(db):
    d = await Dunia(db).siap(pengaju_role="apsm", dengan_outlet=False, apsm_adalah_pengaju=True)
    await d.submit()
    await d.review_apsm()
    assert [s.slot for s in await d.sigs()] == ["pengaju"]                  # tetap satu baris
    html, _ = await html_dari(d)
    b = blok_ttd(html)
    assert th_lebar(html) == ["25"] * 4 and jumlah_gambar_ttd(html) == 2     # pengaju + APSM (ttd sama)
    assert b.count('class="ttd-name">Nama Apsm</div>') == 2           # dua kolom, satu orang
    assert b.count(await b64_aset(d, "apsm")) == 2


async def test_instansi_hanya_pengaju_dan_dari_fkp(db):
    d = await Dunia(db).siap(pengaju_role="sc_spv", dengan_outlet=False)
    await d.submit()
    html, _ = await html_dari(d)
    b = blok_ttd(html)
    assert b.count("ttd-instansi") == 1 and "SC/SPV" in b


async def test_nama_dan_instansi_di_html_di_escape(db):
    d = await Dunia(db).siap()
    from app.models.signature import UserSignatureAsset
    aset = await db.get(UserSignatureAsset, d.aset["pengaju"].asset_id)
    aset.nama_terang = '<script>alert(1)</script> & "X"'
    db.add(aset)
    await db.commit()
    await d.submit()
    html, _ = await html_dari(d)
    assert "<script>alert(1)</script>" not in html
    assert "&lt;script&gt;" in blok_ttd(html)


async def test_file_aset_diubah_membatalkan_generate(db, d, folder_tmp):
    await d.submit()
    f = next((folder_tmp["sig"] / str(d.pengaju.id)).glob("*.png"))
    f.write_bytes(f.read_bytes() + b"x")                          # hash tidak cocok lagi
    with pytest.raises(asset_svc.SignatureAssetError):
        await pdf.bangun_context_fkp(d.fkp_id, db)


async def test_file_aset_hilang_membatalkan_generate(db, d, folder_tmp):
    await d.submit()
    next((folder_tmp["sig"] / str(d.pengaju.id)).glob("*.png")).unlink()
    with pytest.raises(asset_svc.SignatureAssetError):
        await pdf.bangun_context_fkp(d.fkp_id, db)


async def test_aset_dinonaktifkan_setelah_dipakai_ttd_lama_tetap_tercetak(db, d):
    await d.submit()
    await asset_svc.nonaktifkan_asset(db, d.pengaju, d.aset["pengaju"].asset_id)
    html, _ = await html_dari(d)
    assert jumlah_gambar_ttd(html) == 1 and "Nama Pengaju" in blok_ttd(html)


# ─── PDF nyata (WeasyPrint) ──────────────────────────────────────────────────

def gambar_di_pdf(pdf_bytes: bytes) -> int:
    with pdfplumber.open(BytesIO(pdf_bytes)) as doc:
        return sum(len(p.images) for p in doc.pages)


def teks_pdf(pdf_bytes: bytes) -> str:
    with pdfplumber.open(BytesIO(pdf_bytes)) as doc:
        return "\n".join((p.extract_text() or "") for p in doc.pages)


async def test_pdf_nyata_memuat_gambar_ttd_nama_instansi_dan_tanggal(db, d):
    await sampai_rsm_final(d)
    await d.rsm_final()
    pdf_bytes, nomor = await pdf.generate_fkp_pdf(d.fkp_id, db)
    assert pdf_bytes.startswith(b"%PDF") and nomor.startswith("FKP/")
    teks = teks_pdf(pdf_bytes)
    for harapan in ("Nama Pengaju", "Nama Apsm", "Nama Admin", "Nama Rsm", "Outlet Toko Makmur", "Diajukan Oleh"):
        assert harapan in teks, harapan
    sig = (await d.aktif())["rsm"]
    assert format_date(sig.signed_at).split()[1] in teks            # nama bulan dari signed_at

    # selisih jumlah gambar vs FKP identik tanpa ttd = 4 gambar ttd + 1 QR verifikasi (Tahap 5)
    d2 = await Dunia(db).siap()
    pdf2, _ = await pdf.generate_fkp_pdf(d2.fkp_id, db)             # FKP draft tanpa ttd
    assert gambar_di_pdf(pdf_bytes) - gambar_di_pdf(pdf2) == 4 + 1


async def test_pdf_nyata_jalur_direktur_lima_ttd_dan_qr(db):
    d = await Dunia(db).siap(qty=11)
    await d.submit()
    await d.review_apsm()
    await d.review_admin()
    await make_resolusi(db, d.fkp_id, d.admin.id)
    await d.set_status(FkpStatus.RSM_APPROVAL_RESOLUSI)
    from app.schemas.fkp import DirekturApproveRequest, RsmApproveRequest
    await fs.rsm_approve_resolusi(d.fkp_id, RsmApproveRequest(disetujui=True), d.rsm, "rsm", db, ttd=d.aset["rsm"])
    await fs.direktur_approve(d.fkp_id, DirekturApproveRequest(disetujui=True), d.direktur, "direktur", db,
                              ttd=d.aset["direktur"])
    pdf_bytes, _ = await pdf.generate_fkp_pdf(d.fkp_id, db)
    d0 = await Dunia(db).siap(qty=11)
    base, _ = await pdf.generate_fkp_pdf(d0.fkp_id, db)
    assert gambar_di_pdf(pdf_bytes) - gambar_di_pdf(base) == 5 + 1      # 5 ttd + 1 QR verifikasi
    assert "Nama Direktur" in teks_pdf(pdf_bytes)


# ─── Endpoint ────────────────────────────────────────────────────────────────

async def test_endpoint_formulir_pdf_mengembalikan_pdf_bertanda_tangan(client_fkp, db, d, monkeypatch):
    import app.api.endpoints.fkp as ep
    monkeypatch.setattr(ep, "validate_fkp_formulir_access", AsyncMock())    # RBAC lama bukan objek uji
    await d.submit()
    r = await client_fkp.get(f"/api/fkp/{d.fkp_id}/formulir-pdf", headers=auth_header(d.pengaju))
    assert r.status_code == 200 and r.headers["content-type"] == "application/pdf"
    assert r.content.startswith(b"%PDF") and "Nama Pengaju" in teks_pdf(r.content)


async def test_endpoint_formulir_pdf_500_tanpa_bocor_path_bila_aset_rusak(client_fkp, d, monkeypatch, folder_tmp):
    import app.api.endpoints.fkp as ep
    monkeypatch.setattr(ep, "validate_fkp_formulir_access", AsyncMock())
    await d.submit()
    f = next((folder_tmp["sig"] / str(d.pengaju.id)).glob("*.png"))
    f.write_bytes(b"\x89PNG diganti")
    r = await client_fkp.get(f"/api/fkp/{d.fkp_id}/formulir-pdf", headers=auth_header(d.pengaju))
    assert r.status_code == 500
    assert str(folder_tmp["sig"]) not in r.text and str(f) not in r.text


async def test_pratinjau_html_memakai_builder_yang_sama_dengan_pdf():
    import inspect
    import app.api.endpoints.fkp as ep
    sumber = inspect.getsource(ep.preview_fkp_html)
    assert "bangun_context_fkp" in sumber and "build_fkp_context(" not in sumber
