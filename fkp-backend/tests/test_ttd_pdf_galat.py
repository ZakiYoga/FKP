"""
Revisi Tahap 4: kegagalan aset ttd saat render PDF (exception per jenis, log ERROR lengkap,
respons klien = kode stabil + request ID), HMAC tidak cocok = WARNING saja, dan penguncian
tanggal kolom APSM bila APSM juga pengaju.
"""
import hashlib
import logging
import re
from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock

import pytest
import pytest_asyncio
from sqlalchemy import update
from sqlmodel import select

from app.models.fkp import FkpStatus, FkpStatusLog
from app.models.signature import FkpSignature, UserSignatureAsset
from app.services import fkp_pdf_service as pdf
from app.services import fkp_service as fs
from app.services import signature_asset_service as asset_svc
from app.services.pdf_utils import format_date
from tests.conftest import auth_header
from tests.test_ttd_flow_integration import Dunia
from tests.test_ttd_pdf import blok_ttd, html_dari, jumlah_gambar_ttd

pytestmark = pytest.mark.asyncio

LOGGER_PDF = "app.services.fkp_pdf_service"
RID = "tes-req-0001abcd"


@pytest.fixture(autouse=True)
def _tanpa_rbac_dan_notifikasi(monkeypatch):
    monkeypatch.setattr(fs, "require_permission", AsyncMock())
    monkeypatch.setattr(fs, "_check_apsm_area_scope", AsyncMock())
    monkeypatch.setattr(fs, "kirim_notifikasi_transisi", AsyncMock())
    monkeypatch.setattr(fs, "trigger_email_after_transition", AsyncMock())


@pytest_asyncio.fixture
async def d(db):
    dunia = await Dunia(db).siap()
    dunia.pengaju.first_name = "AkunPengaju"
    db.add(dunia.pengaju)
    await db.commit()
    await dunia.submit()
    return dunia


async def file_pengaju(d, folder_tmp):
    return next((folder_tmp["sig"] / str(d.pengaju.id)).glob("*.png"))


async def hash_tercatat(d):
    return (await d.aktif())["pengaju"].asset_hash


def catatan_error(caplog):
    return [r for r in caplog.records if r.name == LOGGER_PDF and r.levelno == logging.ERROR]


def catatan_warning(caplog):
    return [r for r in caplog.records if r.name == LOGGER_PDF and r.levelno == logging.WARNING]


# ─── Tiga jenis masalah: exception + log ERROR lengkap ───────────────────────

async def test_hash_tidak_cocok_exception_khusus_dan_log_error_lengkap(db, d, folder_tmp, caplog):
    f = await file_pengaju(d, folder_tmp)
    diharapkan = await hash_tercatat(d)
    f.write_bytes(f.read_bytes() + b"x")
    aktual = hashlib.sha256(f.read_bytes()).hexdigest()
    sig = (await d.aktif())["pengaju"]

    with caplog.at_level(logging.ERROR, logger=LOGGER_PDF):
        with pytest.raises(asset_svc.AsetHashTidakCocok) as e:
            await pdf.generate_fkp_pdf(d.fkp_id, db, request_id=RID)

    exc = e.value
    assert isinstance(exc, asset_svc.SignatureAssetError)                 # basis lama tetap menangkap
    assert exc.kode == "TTD_ASET_HASH_TIDAK_COCOK"
    assert exc.expected_hash == diharapkan and exc.actual_hash == aktual and exc.request_id == RID
    [rec] = catatan_error(caplog)
    log = rec.getMessage()
    for harapan in ("TTD_ASET_HASH_TIDAK_COCOK", f"request_id={RID}", f"fkp_id={d.fkp_id}", "slot=pengaju",
                    f"signature_id={sig.id}", f"penandatangan_id={d.pengaju.id}", "'Nama Pengaju'",
                    f"asset_id={sig.asset_id}", f"path={exc.path}", str(f.resolve()),
                    f"hash_diharapkan={diharapkan}", f"hash_aktual={aktual}"):
        assert harapan in log, harapan


async def test_file_hilang_exception_khusus_dan_log_error_lengkap(db, d, folder_tmp, caplog):
    f = await file_pengaju(d, folder_tmp)
    diharapkan = await hash_tercatat(d)
    f.unlink()
    sig = (await d.aktif())["pengaju"]

    with caplog.at_level(logging.ERROR, logger=LOGGER_PDF):
        with pytest.raises(asset_svc.AsetFileHilang) as e:
            await pdf.generate_fkp_pdf(d.fkp_id, db, request_id=RID)

    exc = e.value
    assert exc.kode == "TTD_ASET_FILE_HILANG" and exc.expected_hash == diharapkan and exc.actual_hash is None
    [rec] = catatan_error(caplog)
    log = rec.getMessage()
    for harapan in ("TTD_ASET_FILE_HILANG", f"request_id={RID}", f"fkp_id={d.fkp_id}", f"signature_id={sig.id}",
                    f"penandatangan_id={d.pengaju.id}", str(f.resolve()), f"hash_diharapkan={diharapkan}",
                    "hash_aktual=-"):
        assert harapan in log, harapan


async def test_path_tidak_valid_exception_khusus(db, d, caplog):
    aset = await db.get(UserSignatureAsset, d.aset["pengaju"].asset_id)
    aset.file_path = "../../etc/passwd"
    db.add(aset)
    await db.commit()
    with caplog.at_level(logging.ERROR, logger=LOGGER_PDF):
        with pytest.raises(asset_svc.AsetPathTidakValid) as e:
            await pdf.generate_fkp_pdf(d.fkp_id, db, request_id=RID)
    assert e.value.kode == "TTD_ASET_PATH_TIDAK_VALID"
    [rec] = catatan_error(caplog)
    assert "TTD_ASET_PATH_TIDAK_VALID" in rec.getMessage() and f"fkp_id={d.fkp_id}" in rec.getMessage()


async def test_kode_error_stabil_dan_berbeda_per_jenis():
    kode = {c.kode for c in (asset_svc.AsetPathTidakValid, asset_svc.AsetFileHilang, asset_svc.AsetHashTidakCocok)}
    assert kode == {"TTD_ASET_PATH_TIDAK_VALID", "TTD_ASET_FILE_HILANG", "TTD_ASET_HASH_TIDAK_COCOK"}
    for c in (asset_svc.AsetPathTidakValid, asset_svc.AsetFileHilang, asset_svc.AsetHashTidakCocok):
        assert "request ID" in c.pesan_klien and "/" not in c.pesan_klien      # tanpa path


async def test_tidak_ada_log_error_bila_semua_aset_sehat(db, d, caplog):
    with caplog.at_level(logging.WARNING, logger=LOGGER_PDF):
        pdf_bytes, _ = await pdf.generate_fkp_pdf(d.fkp_id, db, request_id=RID)
    assert pdf_bytes.startswith(b"%PDF") and catatan_error(caplog) == [] and catatan_warning(caplog) == []


# ─── Respons HTTP: kode stabil + request ID, tanpa kebocoran ─────────────────

@pytest.fixture
def lewati_rbac_pdf(monkeypatch):
    import app.api.endpoints.fkp as ep
    monkeypatch.setattr(ep, "validate_fkp_formulir_access", AsyncMock())


JALUR = ["formulir-pdf", "pdf"]


@pytest.mark.parametrize("jalur", JALUR)
async def test_respons_hash_tidak_cocok_kode_stabil_request_id_tanpa_bocor(
    client_fkp, d, folder_tmp, lewati_rbac_pdf, caplog, jalur
):
    f = await file_pengaju(d, folder_tmp)
    diharapkan = await hash_tercatat(d)
    f.write_bytes(f.read_bytes() + b"x")
    aktual = hashlib.sha256(f.read_bytes()).hexdigest()

    with caplog.at_level(logging.ERROR, logger=LOGGER_PDF):
        r = await client_fkp.get(f"/api/fkp/{d.fkp_id}/{jalur}",
                                 headers={**auth_header(d.pengaju), "X-Request-ID": RID})
    assert r.status_code == 500
    assert r.json()["detail"] == {
        "kode": "TTD_ASET_HASH_TIDAK_COCOK",
        "pesan": asset_svc.AsetHashTidakCocok.pesan_klien,
        "request_id": RID,
    }
    assert r.headers["x-request-id"] == RID
    for rahasia in (str(folder_tmp["sig"]), str(f), f.name, diharapkan, aktual, "Nama Pengaju", str(d.pengaju.id)):
        assert rahasia not in r.text, rahasia
    assert RID in catatan_error(caplog)[0].getMessage()               # korelasi dengan log server


@pytest.mark.parametrize("jalur", JALUR)
async def test_respons_file_hilang_kode_stabil_request_id_tanpa_bocor(
    client_fkp, d, folder_tmp, lewati_rbac_pdf, caplog, jalur
):
    f = await file_pengaju(d, folder_tmp)
    f.unlink()
    with caplog.at_level(logging.ERROR, logger=LOGGER_PDF):
        r = await client_fkp.get(f"/api/fkp/{d.fkp_id}/{jalur}",
                                 headers={**auth_header(d.pengaju), "X-Request-ID": RID})
    assert r.status_code == 500
    assert r.json()["detail"]["kode"] == "TTD_ASET_FILE_HILANG"
    assert r.json()["detail"]["request_id"] == RID and r.headers["x-request-id"] == RID
    assert str(folder_tmp["sig"]) not in r.text and f.name not in r.text


async def test_request_id_dibuat_bila_tidak_ada_atau_tidak_aman(client_fkp, d, folder_tmp, lewati_rbac_pdf):
    (await file_pengaju(d, folder_tmp)).unlink()
    url = f"/api/fkp/{d.fkp_id}/formulir-pdf"

    r1 = await client_fkp.get(url, headers=auth_header(d.pengaju))              # tanpa header
    rid1 = r1.json()["detail"]["request_id"]
    assert re.fullmatch(r"[0-9a-f]{32}", rid1) and r1.headers["x-request-id"] == rid1

    jahat = "bad id <script>alert(1)</script>"
    r2 = await client_fkp.get(url, headers={**auth_header(d.pengaju), "X-Request-ID": jahat})
    rid2 = r2.json()["detail"]["request_id"]
    assert rid2 != jahat and re.fullmatch(r"[0-9a-f]{32}", rid2) and "script" not in r2.text

    r3 = await client_fkp.get(url, headers={**auth_header(d.pengaju), "X-Request-ID": "x" * 200})
    assert re.fullmatch(r"[0-9a-f]{32}", r3.json()["detail"]["request_id"])


@pytest.mark.parametrize("jalur", JALUR)
async def test_respons_sukses_menyertakan_request_id(client_fkp, d, lewati_rbac_pdf, jalur):
    r = await client_fkp.get(f"/api/fkp/{d.fkp_id}/{jalur}",
                             headers={**auth_header(d.pengaju), "X-Request-ID": RID})
    assert r.status_code == 200 and r.content.startswith(b"%PDF") and r.headers["x-request-id"] == RID


# ─── HMAC tidak cocok: WARNING, PDF tetap dibuat ─────────────────────────────

async def test_hmac_tidak_cocok_hanya_warning_pdf_tetap_dibuat(db, d, session_factory, caplog):
    sig = (await d.aktif())["pengaju"]
    async with session_factory() as s:          # baris ttd diubah langsung di DB → segel rusak
        await s.execute(update(FkpSignature).where(FkpSignature.id == sig.id)
                        .values(signer_nama_terang="Nama Dipalsukan"))
        await s.commit()
    db.expunge_all()    # request nyata memakai session baru; buang objek lama dari identity map tes
    with caplog.at_level(logging.WARNING, logger=LOGGER_PDF):
        pdf_bytes, _ = await pdf.generate_fkp_pdf(d.fkp_id, db, request_id=RID)

    assert pdf_bytes.startswith(b"%PDF")                                    # tidak diblokir
    assert catatan_error(caplog) == []
    [rec] = catatan_warning(caplog)
    log = rec.getMessage()
    for harapan in ("HMAC", f"request_id={RID}", f"fkp_id={d.fkp_id}", f"signature_id={sig.id}", "slot=pengaju"):
        assert harapan in log, harapan


async def test_hmac_kunci_berganti_pdf_lama_tetap_bisa_diunduh(db, d, monkeypatch, caplog):
    from app.core.config import settings
    monkeypatch.setattr(settings, "SIGNATURE_HMAC_KEY", "kunci-baru-" + "z" * 40)
    with caplog.at_level(logging.WARNING, logger=LOGGER_PDF):
        pdf_bytes, _ = await pdf.generate_fkp_pdf(d.fkp_id, db)
    assert pdf_bytes.startswith(b"%PDF") and len(catatan_warning(caplog)) == 1


# ─── Kolom APSM bila APSM juga pengaju: tanggal = tanggal pengajuan ──────────

async def test_apsm_pengaju_reviewer_tanggal_kolom_apsm_adalah_tanggal_ttd_pengaju_bukan_review(db):
    d = await Dunia(db).siap(pengaju_role="apsm", dengan_outlet=False, apsm_adalah_pengaju=True)
    await d.submit()
    await d.review_apsm()
    sig_pengaju = (await d.aktif())["pengaju"]

    # Review APSM "terjadi" jauh setelah pengajuan: tanggalnya TIDAK boleh muncul di kolom APSM.
    tanggal_review = datetime.now(timezone.utc) + timedelta(days=40)
    log = (await db.execute(select(FkpStatusLog).where(
        FkpStatusLog.fkp_id == d.fkp_id, FkpStatusLog.status_baru == FkpStatus.APSM_REVIEWED))).scalar_one()
    log.changed_at = tanggal_review
    db.add(log)
    await db.commit()

    html, ctx = await html_dari(d)
    kolom = {k["slot"]: k for k in ctx["kolom_ttd"]}
    assert kolom["apsm"]["tanggal"] == kolom["pengaju"]["tanggal"] == sig_pengaju.signed_at
    assert kolom["apsm"]["nama"] == kolom["pengaju"]["nama"] and kolom["apsm"]["gambar"] == kolom["pengaju"]["gambar"]

    teks_pengaju = f"Tgl: {format_date(sig_pengaju.signed_at)}"
    b = blok_ttd(html)
    assert b.count(teks_pengaju) == 2                                        # kolom pengaju + kolom APSM
    assert format_date(tanggal_review) not in b                              # tanggal review tidak tercetak
    assert jumlah_gambar_ttd(html) == 2
