"""
Tahap 5: verifikasi publik tanda tangan digital — layanan, endpoint (rate limit verify:{ip}),
QR di PDF, dan IP audit. PostgreSQL; fungsi fkp_service ASLI (RBAC lama dan notifikasi diganti).
"""
import re
from unittest.mock import AsyncMock

import pytest
import pytest_asyncio
from sqlalchemy import text, update

from app.core.config import settings
from app.models.fkp import FkpStatus
from app.models.signature import FkpSignature, UserSignatureAsset
from app.schemas.fkp import RevisionRequest
from app.schemas.verifikasi import (
    HasilVerifikasiPublik, PenandatanganPublik, TandaTanganDipindai,
)
from app.services import attempt_limiter_service as limiter
from app.services import fkp_pdf_service as pdf
from app.services import fkp_service as fs
from app.services import verifikasi_service as vs
from tests.conftest import PASSWORD_BENAR, auth_header, make_resolusi
from tests.test_ttd_flow_integration import Dunia

pytestmark = pytest.mark.asyncio

BASE = "/api/public/verifikasi"
HEADER_WAJIB = {
    "cache-control": "no-store",
    "x-robots-tag": "noindex, nofollow, noarchive",
    "referrer-policy": "no-referrer",
    "x-content-type-options": "nosniff",
}
TOKEN_ACAK_VALID = "A" * 43          # bentuk valid, tidak ada di DB


@pytest.fixture(autouse=True)
def _tanpa_rbac_dan_notifikasi(monkeypatch):
    monkeypatch.setattr(fs, "require_permission", AsyncMock())
    monkeypatch.setattr(fs, "_check_apsm_area_scope", AsyncMock())
    monkeypatch.setattr(fs, "kirim_notifikasi_transisi", AsyncMock())
    monkeypatch.setattr(fs, "trigger_email_after_transition", AsyncMock())


@pytest_asyncio.fixture(autouse=True)
async def _bersihkan_limiter_verifikasi(session_factory):
    """Tabel limiter persisten antar tes dan semua tes memakai peer 127.0.0.1: bersihkan kunci verify:*."""
    async with session_factory() as s:
        await s.execute(text("delete from auth_attempt_limits where key like 'verify:%'"))
        await s.commit()
    yield


@pytest_asyncio.fixture
async def d(db):
    return await Dunia(db).siap()


async def lengkap(d):
    """FKP jalur RSM selesai dengan 4 ttd."""
    await d.submit()
    await d.review_apsm()
    await d.review_admin()
    await make_resolusi(d.db, d.fkp_id, d.admin.id)
    await d.rsm_final()


async def token_pengaju(d):
    return (await d.aktif())["pengaju"].verify_token


async def get_json(c, token, **kw):
    return await c.get(f"{BASE}/{token}", params={"format": "json"}, **kw)


def pakai_proxy(monkeypatch, daftar="127.0.0.1/32"):
    monkeypatch.setattr(settings, "TRUSTED_PROXIES", daftar)


# ─── Daftar putih data publik ────────────────────────────────────────────────

async def test_model_publik_hanya_berisi_field_yang_disetujui():
    assert set(HasilVerifikasiPublik.model_fields) == {
        "nomor_fkp", "status", "pesan", "diperiksa_pada", "tanda_tangan_dipindai", "penandatangan"}
    assert set(PenandatanganPublik.model_fields) == {
        "peran", "nama_terang", "instansi", "ditandatangani_pada", "status"}
    assert set(TandaTanganDipindai.model_fields) == {"peran", "status"}


async def test_json_sah_isi_dan_tidak_membocorkan_data_sensitif(d, client_publik):
    await lengkap(d)
    aktif = await d.aktif()
    r = await get_json(client_publik, aktif["pengaju"].verify_token)
    assert r.status_code == 200
    j = r.json()
    assert set(j) == {"nomor_fkp", "status", "pesan", "diperiksa_pada", "tanda_tangan_dipindai", "penandatangan"}
    assert j["status"] == "sah" and j["nomor_fkp"] == (await d.fkp()).nomor_fkp
    assert j["tanda_tangan_dipindai"] == {"peran": "Pengaju", "status": "sah"}
    assert [p["peran"] for p in j["penandatangan"]] == ["Pengaju", "APSM", "Marketing", "MSM"]
    assert [p["nama_terang"] for p in j["penandatangan"]] == ["Nama Pengaju", "Nama Apsm", "Nama Admin", "Nama Rsm"]
    assert j["penandatangan"][0]["instansi"] == "Outlet Toko Makmur"
    assert all(p["instansi"] is None for p in j["penandatangan"][1:])               # hanya pengaju
    assert all(set(p) == {"peran", "nama_terang", "instansi", "ditandatangani_pada", "status"}
               for p in j["penandatangan"]) and all(p["status"] == "sah" for p in j["penandatangan"])

    # tidak ada rahasia/isi formulir di respons
    larangan = ["Karung sobek", "Produk ", "10.0.0.1", "pytest", "image", "png", "password"]
    for sig in aktif.values():
        larangan += [sig.verify_token, sig.signature_hmac, sig.content_hash, sig.asset_hash,
                     str(sig.signer_user_id), str(sig.id), str(sig.fkp_id), str(sig.asset_id)]
    larangan += [d.pengaju.email, str(d.fkp_id)]
    for kata in larangan:
        assert kata not in r.text, kata


async def test_header_aman_pada_json_html_dan_galat(d, client_publik):
    await d.submit()
    t = await token_pengaju(d)
    for r in (await get_json(client_publik, t), await client_publik.get(f"{BASE}/{t}"),
              await client_publik.get(f"{BASE}/{TOKEN_ACAK_VALID}")):
        for k, v in HEADER_WAJIB.items():
            assert r.headers[k] == v, (k, r.status_code)
    html = await client_publik.get(f"{BASE}/{t}")
    csp = html.headers["content-security-policy"]
    assert "default-src 'none'" in csp and "script-src" not in csp and "frame-ancestors 'none'" in csp
    assert "set-cookie" not in html.headers


async def test_negosiasi_format_json_html(d, client_publik):
    await d.submit()
    t = await token_pengaju(d)
    assert (await client_publik.get(f"{BASE}/{t}")).headers["content-type"].startswith("text/html")        # default
    assert (await client_publik.get(f"{BASE}/{t}", headers={"Accept": "text/html,application/json"})
            ).headers["content-type"].startswith("text/html")                                               # browser
    assert (await client_publik.get(f"{BASE}/{t}", headers={"Accept": "application/json"})
            ).headers["content-type"].startswith("application/json")
    assert (await get_json(client_publik, t)).headers["content-type"].startswith("application/json")
    assert (await client_publik.get(f"{BASE}/{t}", params={"format": "html"},
                                    headers={"Accept": "application/json"})).headers["content-type"].startswith("text/html")


async def test_halaman_html_isi_escape_dan_tanpa_script_atau_token(d, client_publik, db):
    aset = await db.get(UserSignatureAsset, d.aset["pengaju"].asset_id)
    aset.nama_terang = '<script>alert(1)</script> & "X"'
    db.add(aset)
    await db.commit()
    await d.submit()
    t = await token_pengaju(d)
    r = await client_publik.get(f"{BASE}/{t}")
    assert r.status_code == 200
    h = r.text
    assert "<script>alert(1)</script>" not in h and "&lt;script&gt;" in h
    assert "<script" not in h.lower().replace("&lt;script", "")             # tidak ada tag script sama sekali
    assert t not in h                                                         # token tidak digaungkan
    assert (await d.fkp()).nomor_fkp in h and "Sah" in h and "noindex" in h


async def test_waktu_ditampilkan_wib_di_html(d, client_publik):
    await d.submit()
    sig = (await d.aktif())["pengaju"]
    r = await client_publik.get(f"{BASE}/{sig.verify_token}")
    from datetime import timedelta, timezone
    harapan = sig.signed_at.astimezone(timezone(timedelta(hours=7))).strftime("%d-%m-%Y %H:%M") + " WIB"
    assert harapan in r.text


# ─── Status keabsahan ────────────────────────────────────────────────────────

async def test_status_digantikan_untuk_salinan_lama_setelah_revisi(d, client_publik, db):
    await d.submit()
    token_lama = await token_pengaju(d)
    await d.set_status(FkpStatus.SUBMITTED)
    await fs.request_revision(d.fkp_id, RevisionRequest(catatan="ulang"), d.apsm, "apsm", db)   # semua ttd batal
    j = (await get_json(client_publik, token_lama)).json()
    assert j["status"] == "digantikan" and "TIDAK BERLAKU" in j["pesan"]
    assert j["tanda_tangan_dipindai"] == {"peran": "Pengaju", "status": "digantikan"}
    assert j["penandatangan"] == []
    html = (await client_publik.get(f"{BASE}/{token_lama}")).text
    assert "Belum ada tanda tangan yang berlaku" in html and "Tidak berlaku (digantikan)" in html


async def test_ttd_lama_digantikan_tetapi_ttd_baru_pada_fkp_sama_terlihat(d, client_publik, db):
    await d.submit()
    token_lama = await token_pengaju(d)
    await d.set_status(FkpStatus.SUBMITTED)
    await fs.request_revision(d.fkp_id, RevisionRequest(catatan="ulang"), d.apsm, "apsm", db)
    await d.submit()                                     # ajukan ulang → ttd pengaju baru
    j = (await get_json(client_publik, token_lama)).json()
    assert j["status"] == "digantikan"
    assert [p["peran"] for p in j["penandatangan"]] == ["Pengaju"]                       # ttd BARU yang aktif
    token_baru = await token_pengaju(d)
    assert token_baru != token_lama
    assert (await get_json(client_publik, token_baru)).json()["status"] == "sah"


async def test_status_data_diubah_bila_data_pengajuan_berubah_setelah_ttd(d, client_publik, db):
    await d.submit()
    t = await token_pengaju(d)
    d.item.qty = 777
    db.add(d.item)
    await db.commit()
    j = (await get_json(client_publik, t)).json()
    assert j["status"] == "data_diubah" and "berbeda" in j["pesan"]
    assert j["penandatangan"][0]["status"] == "data_diubah"


async def test_status_tidak_valid_bila_baris_ttd_diubah_di_db(d, client_publik, session_factory):
    await d.submit()
    sig = (await d.aktif())["pengaju"]
    async with session_factory() as s:
        await s.execute(update(FkpSignature).where(FkpSignature.id == sig.id)
                        .values(signer_nama_terang="Nama Palsu"))
        await s.commit()
    j = (await get_json(client_publik, sig.verify_token)).json()
    assert j["status"] == "tidak_valid" and "segel" in j["pesan"]
    assert j["tanda_tangan_dipindai"]["status"] == "tidak_valid"


async def test_satu_ttd_rusak_membuat_status_keseluruhan_tidak_valid_walau_yang_dipindai_sah(d, client_publik, session_factory):
    await lengkap(d)
    aktif = await d.aktif()
    async with session_factory() as s:
        await s.execute(update(FkpSignature).where(FkpSignature.id == aktif["admin"].id)
                        .values(signer_nama_terang="Admin Palsu"))
        await s.commit()
    j = (await get_json(client_publik, aktif["pengaju"].verify_token)).json()
    assert j["tanda_tangan_dipindai"]["status"] == "sah"
    assert j["status"] == "tidak_valid"
    assert {p["peran"]: p["status"] for p in j["penandatangan"]} == {
        "Pengaju": "sah", "APSM": "sah", "Marketing": "tidak_valid", "MSM": "sah"}


async def test_prioritas_status_keseluruhan():
    k = vs.status_keseluruhan
    assert k("sah", ["sah", "sah"]) == "sah"
    assert k("digantikan", ["sah"]) == "digantikan"
    assert k("sah", ["data_diubah"]) == "data_diubah"
    assert k("digantikan", ["data_diubah"]) == "data_diubah"
    assert k("sah", ["data_diubah", "tidak_valid"]) == "tidak_valid"
    assert k("tidak_valid", []) == "tidak_valid"


# ─── 404 seragam ─────────────────────────────────────────────────────────────

@pytest.mark.parametrize("token", [TOKEN_ACAK_VALID, "abc", "x" * 200, "a b c d e f g h i j k l", "é" * 30])
async def test_token_tidak_ada_atau_rusak_404_dengan_pesan_sama(client_publik, token):
    ref = await get_json(client_publik, TOKEN_ACAK_VALID)
    r = await get_json(client_publik, token)
    assert r.status_code == 404 == ref.status_code
    assert r.json() == ref.json() == {"detail": vs.PESAN_TIDAK_DITEMUKAN}
    html = await client_publik.get(f"{BASE}/{token}")
    assert html.status_code == 404 and vs.PESAN_TIDAK_DITEMUKAN in html.text


async def test_token_berisi_slash_ditolak_router_tanpa_menyentuh_limiter(client_publik, session_factory):
    for jahat in ("..%2f..%2fetc", "%2e%2e/%2e%2e/etc/passwd", "a/b"):
        r = await client_publik.get(f"{BASE}/{jahat}")
        assert r.status_code == 404
    assert await baris_limiter(session_factory, "verify:127.0.0.1") is None       # tidak dihitung


async def test_bentuk_token_dicek_sebelum_query(monkeypatch, db):
    from sqlalchemy.ext.asyncio import AsyncSession
    async def jangan_dipanggil(*a, **k):
        raise AssertionError("tidak boleh query untuk token berbentuk salah")
    monkeypatch.setattr(AsyncSession, "execute", jangan_dipanggil)
    for buruk in ("", "abc", "x" * 65, "a" * 30 + "!", "a" * 19):
        assert await vs.cari_ttd_by_token(db, buruk) is None


# ─── Rate limit verify:{ip} ──────────────────────────────────────────────────

async def baris_limiter(session_factory, key):
    async with session_factory() as s:
        return (await s.execute(text("select fail_count, locked_until from auth_attempt_limits where key=:k"),
                                {"k": key})).first()


async def test_sepuluh_gagal_lalu_429_retry_after_bahkan_untuk_token_sah(d, client_publik, session_factory):
    await d.submit()
    sah = await token_pengaju(d)
    for i in range(10):
        r = await get_json(client_publik, TOKEN_ACAK_VALID)
        assert r.status_code == 404, i
    row = await baris_limiter(session_factory, "verify:127.0.0.1")
    assert row[0] == 10 and row[1] is not None

    r = await get_json(client_publik, sah)                              # token SAH tetap diblokir
    assert r.status_code == 429
    assert 1 <= int(r.headers["retry-after"]) <= 15 * 60
    assert "verifikasi" in r.json()["detail"] and "password" not in r.json()["detail"]
    html = await client_publik.get(f"{BASE}/{sah}")
    assert html.status_code == 429 and "Terlalu banyak" in html.text and "retry-after" in html.headers


async def test_sembilan_gagal_belum_terkunci(d, client_publik):
    await d.submit()
    sah = await token_pengaju(d)
    for _ in range(9):
        assert (await get_json(client_publik, TOKEN_ACAK_VALID)).status_code == 404
    assert (await get_json(client_publik, sah)).status_code == 200


async def test_sukses_tidak_dihitung_dan_tidak_mereset(d, client_publik, session_factory):
    await d.submit()
    sah = await token_pengaju(d)
    for _ in range(25):                                                  # 25 sukses: tidak mengunci
        assert (await get_json(client_publik, sah)).status_code == 200
    assert await baris_limiter(session_factory, "verify:127.0.0.1") is None

    for _ in range(5):
        await get_json(client_publik, TOKEN_ACAK_VALID)
    assert (await get_json(client_publik, sah)).status_code == 200      # sukses di tengah TIDAK mereset
    for _ in range(5):
        await get_json(client_publik, TOKEN_ACAK_VALID)
    assert (await baris_limiter(session_factory, "verify:127.0.0.1"))[0] == 10
    assert (await get_json(client_publik, sah)).status_code == 429


async def test_ip_berbeda_lewat_proxy_tepercaya_tidak_saling_mengunci(d, client_publik, monkeypatch, session_factory):
    pakai_proxy(monkeypatch)
    await d.submit()
    sah = await token_pengaju(d)
    penyerang = {"X-Forwarded-For": "203.0.113.10"}
    for _ in range(10):
        await get_json(client_publik, TOKEN_ACAK_VALID, headers=penyerang)
    assert (await get_json(client_publik, sah, headers=penyerang)).status_code == 429
    assert (await get_json(client_publik, sah, headers={"X-Forwarded-For": "203.0.113.11"})).status_code == 200
    assert (await baris_limiter(session_factory, "verify:203.0.113.10"))[0] == 10
    assert await baris_limiter(session_factory, "verify:127.0.0.1") is None       # bukan IP proxy


async def test_xff_palsu_dari_peer_tidak_tepercaya_tidak_menghindari_rate_limit(d, client_publik, monkeypatch):
    pakai_proxy(monkeypatch, "")                                          # tidak ada proxy tepercaya
    await d.submit()
    sah = await token_pengaju(d)
    for i in range(10):
        await get_json(client_publik, TOKEN_ACAK_VALID, headers={"X-Forwarded-For": f"203.0.113.{i + 1}"})
    r = await get_json(client_publik, sah, headers={"X-Forwarded-For": "198.51.100.200"})
    assert r.status_code == 429                                           # semua dihitung ke IP peer


async def test_xff_palsu_di_kiri_dari_proxy_tepercaya_tidak_menghindari_rate_limit(d, client_publik, monkeypatch):
    pakai_proxy(monkeypatch)
    await d.submit()
    sah = await token_pengaju(d)
    for i in range(10):      # klien menyuntik IP acak di kiri; nginx menambahkan IP aslinya di kanan
        await get_json(client_publik, TOKEN_ACAK_VALID, headers={"X-Forwarded-For": f"9.9.9.{i}, 203.0.113.10"})
    assert (await get_json(client_publik, sah, headers={"X-Forwarded-For": "1.2.3.4, 203.0.113.10"})).status_code == 429


async def test_ipv6_satu_prefix_64_berbagi_satu_bucket(d, client_publik, monkeypatch, session_factory):
    pakai_proxy(monkeypatch)
    await d.submit()
    sah = await token_pengaju(d)
    for i in range(10):
        await get_json(client_publik, TOKEN_ACAK_VALID, headers={"X-Forwarded-For": f"2001:db8:1:2::{i + 1:x}"})
    assert (await get_json(client_publik, sah, headers={"X-Forwarded-For": "2001:db8:1:2:abcd::9"})).status_code == 429
    assert (await baris_limiter(session_factory, "verify:2001:db8:1:2::/64"))[0] == 10
    assert (await get_json(client_publik, sah, headers={"X-Forwarded-For": "2001:db8:1:3::1"})).status_code == 200


async def test_rate_limit_verifikasi_terpisah_dari_limiter_password(d, client_publik, session_factory):
    await d.submit()
    for _ in range(10):
        await get_json(client_publik, TOKEN_ACAK_VALID)
    async with session_factory() as s:
        keys = {r[0] for r in (await s.execute(text("select key from auth_attempt_limits"))).all()}
    assert "verify:127.0.0.1" in keys and not any(k.startswith("confirm_pw:") and str(d.pengaju.id) in k for k in keys)


async def test_batas_limiter_dapat_diatur_per_pemakai_default_password_tidak_berubah(db):
    k_baru, k_default = "tes:param:1", "tes:param:2"
    for _ in range(3):
        await limiter.catat_gagal(db, k_baru, max_gagal=3)
        await limiter.catat_gagal(db, k_default)
    with pytest.raises(Exception) as e:
        await limiter.cek_terkunci(db, k_baru, pesan="X {menit}")
    assert getattr(e.value, "status_code", None) == 429 and e.value.detail.startswith("X ")
    await limiter.cek_terkunci(db, k_default)                           # default masih 5 → belum terkunci
    for _ in range(2):
        await limiter.catat_gagal(db, k_default)
    with pytest.raises(Exception) as e2:
        await limiter.cek_terkunci(db, k_default)
    assert "password" in e2.value.detail


async def test_endpoint_publik_tanpa_login(d, client_publik):
    await d.submit()
    r = await get_json(client_publik, await token_pengaju(d))              # tidak ada header Authorization
    assert r.status_code == 200


# ─── QR verifikasi di PDF ────────────────────────────────────────────────────

@pytest.fixture
def qr_dipanggil(monkeypatch):
    asli = pdf.generate_qr_base64
    daftar = []
    def rekam(data):
        daftar.append(data)
        return asli(data)
    monkeypatch.setattr(pdf, "generate_qr_base64", rekam)
    return daftar


async def test_pdf_memuat_qr_verifikasi_dengan_token_pengaju_dan_url_tercetak(d, db, qr_dipanggil):
    await lengkap(d)
    token = await token_pengaju(d)
    ctx, _ = await pdf.bangun_context_fkp(d.fkp_id, db)
    url = f"{settings.VERIFIKASI_BASE_URL}/{token}"
    assert ctx["url_verifikasi"] == url and ctx["qr_verifikasi_base64"]
    assert url in qr_dipanggil and any("/track/" in u for u in qr_dipanggil)       # QR tracking lama tetap ada
    html = pdf.render_fkp_html(ctx)
    assert html.count('class="verif-qr"') == 1 and url in html and "Verifikasi tanda tangan digital" in html
    assert ctx["url_verifikasi"].startswith("http") and "/api/public/verifikasi/" in url


async def test_pdf_tanpa_ttd_tidak_memuat_qr_verifikasi(d, db, qr_dipanggil):
    ctx, _ = await pdf.bangun_context_fkp(d.fkp_id, db)
    assert ctx["url_verifikasi"] is None and ctx["qr_verifikasi_base64"] is None
    assert 'class="verif-qr"' not in pdf.render_fkp_html(ctx)
    assert len(qr_dipanggil) == 1                                                  # hanya QR tracking


async def test_token_qr_mengikuti_slot_paling_awal_dan_berganti_setelah_ttd_ulang(d, db):
    await d.submit()
    t1 = await token_pengaju(d)
    await d.review_apsm()
    ctx, _ = await pdf.bangun_context_fkp(d.fkp_id, db)
    assert ctx["url_verifikasi"].endswith(t1)                                      # tetap token pengaju
    assert pdf.pilih_token_verifikasi({"apsm": {"verify_token": "tok-apsm"}}) == "tok-apsm"
    assert pdf.pilih_token_verifikasi({"direktur": {"verify_token": "d"}, "rsm": {"verify_token": "r"}}) == "r"
    assert pdf.pilih_token_verifikasi({}) is None

    await d.set_status(FkpStatus.SUBMITTED)
    await fs.request_revision(d.fkp_id, RevisionRequest(catatan="x"), d.apsm, "apsm", db)
    await d.submit()
    ctx2, _ = await pdf.bangun_context_fkp(d.fkp_id, db)
    t2 = await token_pengaju(d)
    assert t2 != t1 and ctx2["url_verifikasi"].endswith(t2)


async def test_url_verifikasi_memakai_pengaturan_basis(d, db, monkeypatch):
    monkeypatch.setattr(settings, "VERIFIKASI_BASE_URL", "https://v.example.com/cek")
    await d.submit()
    ctx, _ = await pdf.bangun_context_fkp(d.fkp_id, db)
    assert ctx["url_verifikasi"] == f"https://v.example.com/cek/{await token_pengaju(d)}"


async def test_putaran_penuh_pdf_ke_halaman_verifikasi(d, db, client_publik):
    """Token yang tercetak di PDF (dibaca kembali dari teks PDF) membuka halaman verifikasi sah."""
    from tests.test_ttd_pdf import teks_pdf
    await lengkap(d)
    pdf_bytes, _ = await pdf.generate_fkp_pdf(d.fkp_id, db)
    teks = teks_pdf(pdf_bytes)
    token = (await token_pengaju(d))
    cocok = re.search(r"/api/public/verifikasi/([A-Za-z0-9_\-\s]+)", teks)
    assert cocok, teks[-400:]
    terbaca = re.sub(r"\s+", "", cocok.group(1))[: len(token)]                     # URL panjang bisa terbungkus baris
    assert terbaca == token
    j = (await get_json(client_publik, terbaca)).json()
    assert j["status"] == "sah" and len(j["penandatangan"]) == 4


# ─── IP audit ────────────────────────────────────────────────────────────────

def body_ttd(d, nama):
    return {"ttd_asset_id": str(d.aset[nama].asset_id), "password_konfirmasi": PASSWORD_BENAR}


async def test_ip_audit_ttd_memakai_ip_klien_di_belakang_proxy_tepercaya(d, client_fkp, monkeypatch):
    pakai_proxy(monkeypatch)
    r = await client_fkp.post(f"/api/fkp/{d.fkp_id}/submit", json=body_ttd(d, "pengaju"),
                              headers={**auth_header(d.pengaju), "X-Forwarded-For": "6.6.6.6, 203.0.113.77"})
    assert r.status_code == 200, r.text
    assert (await d.aktif())["pengaju"].ip_address == "203.0.113.77"


async def test_ip_audit_ttd_tanpa_proxy_tepercaya_memakai_ip_peer_bukan_xff(d, client_fkp, monkeypatch):
    pakai_proxy(monkeypatch, "")
    r = await client_fkp.post(f"/api/fkp/{d.fkp_id}/submit", json=body_ttd(d, "pengaju"),
                              headers={**auth_header(d.pengaju), "X-Forwarded-For": "6.6.6.6"})
    assert r.status_code == 200
    assert (await d.aktif())["pengaju"].ip_address == "127.0.0.1"
