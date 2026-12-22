"""Konfigurasi SIGNATURE_DIR: wajib di non-DEBUG, tidak di dalam UPLOAD_DIR, startup check."""
import os
from pathlib import Path

import pytest
from pydantic import ValidationError

from app.core import signature_storage
from app.core.config import Settings

BASE = dict(
    DATABASE_URL="postgresql+asyncpg://u:p@localhost/x_test",
    DATABASE_URL_SYNC="postgresql://u:p@localhost/x_test",
    SECRET_KEY="k",
    SUPERADMIN_EMAIL="a@b.co",
    SUPERADMIN_PASSWORD="x",
    SUPERADMIN_NAMA="x",
    SIGNATURE_HMAC_KEY="h" * 40,
)


def buat(**kw) -> Settings:
    # _env_file=None: jangan baca .env nyata; kwargs init mengalahkan env var.
    return Settings(_env_file=None, **{**BASE, **kw})


def test_non_debug_tanpa_signature_dir_gagal_start(tmp_path):
    with pytest.raises(ValidationError, match="SIGNATURE_DIR wajib diisi"):
        buat(DEBUG=False, FRONTEND_BASE_URL="https://fkp.example.com",
             UPLOAD_DIR=str(tmp_path / "uploads"), SIGNATURE_DIR="")


def test_non_debug_pesan_menyebut_volume_persisten(tmp_path):
    with pytest.raises(ValidationError, match="volume persisten"):
        buat(DEBUG=False, FRONTEND_BASE_URL="https://fkp.example.com",
             UPLOAD_DIR=str(tmp_path / "uploads"), SIGNATURE_DIR="   ")


def test_signature_dir_di_dalam_upload_dir_gagal_start(tmp_path):
    upload = tmp_path / "uploads"
    with pytest.raises(ValidationError, match="tidak boleh sama dengan atau berada di dalam UPLOAD_DIR"):
        buat(DEBUG=True, UPLOAD_DIR=str(upload), SIGNATURE_DIR=str(upload / "signatures"))


def test_signature_dir_sama_dengan_upload_dir_gagal_start(tmp_path):
    upload = tmp_path / "uploads"
    with pytest.raises(ValidationError, match="tidak boleh sama dengan atau berada di dalam UPLOAD_DIR"):
        buat(DEBUG=True, UPLOAD_DIR=str(upload), SIGNATURE_DIR=str(upload))


def test_symlink_ke_dalam_upload_dir_juga_ditolak(tmp_path):
    upload = tmp_path / "uploads"
    upload.mkdir(exist_ok=True)
    link = tmp_path / "link_ke_upload"
    link.symlink_to(upload, target_is_directory=True)
    with pytest.raises(ValidationError):
        buat(DEBUG=True, UPLOAD_DIR=str(upload), SIGNATURE_DIR=str(link / "sig"))


def test_debug_tanpa_env_memakai_default_sejajar_upload_dir(tmp_path):
    upload = tmp_path / "uploads"
    s = buat(DEBUG=True, UPLOAD_DIR=str(upload), SIGNATURE_DIR="")
    assert s.SIGNATURE_DIR == os.path.join(str(tmp_path), "signature_store")
    # sejajar, BUKAN di dalam
    assert Path(s.SIGNATURE_DIR).parent == upload.parent
    assert upload not in Path(s.SIGNATURE_DIR).parents


def test_non_debug_dengan_signature_dir_valid_lolos(tmp_path):
    s = buat(DEBUG=False, FRONTEND_BASE_URL="https://fkp.example.com",
             UPLOAD_DIR=str(tmp_path / "uploads"), SIGNATURE_DIR=str(tmp_path / "sig"))
    assert s.SIGNATURE_DIR == str(tmp_path / "sig")


# ─── siapkan_signature_dir (startup, butuh filesystem / daftar static mount) ───

def test_startup_menolak_signature_dir_di_dalam_static_mount(tmp_path):
    avatars = tmp_path / "avatars_publik"
    with pytest.raises(RuntimeError, match="static mount"):
        signature_storage.siapkan_signature_dir(
            static_dirs=[avatars],
            signature_dir=str(avatars / "sig"),
            upload_dir=str(tmp_path / "uploads"),
            debug=True,
        )


def test_startup_menolak_signature_dir_di_dalam_upload_dir(tmp_path):
    with pytest.raises(RuntimeError, match="UPLOAD_DIR"):
        signature_storage.siapkan_signature_dir(
            signature_dir=str(tmp_path / "uploads" / "sig"),
            upload_dir=str(tmp_path / "uploads"),
            debug=True,
        )


def test_startup_non_debug_membuat_folder_bila_belum_ada(tmp_path):
    target = tmp_path / "baru" / "sig"
    hasil = signature_storage.siapkan_signature_dir(
        signature_dir=str(target), upload_dir=str(tmp_path / "uploads"), debug=False
    )
    assert hasil == target.resolve() and target.is_dir()


def test_startup_non_debug_gagal_bila_folder_tidak_bisa_dibuat(tmp_path):
    # Path induknya adalah FILE biasa -> makedirs gagal (berlaku juga bila tes jalan sebagai root)
    file_biasa = tmp_path / "bukan_folder"
    file_biasa.write_text("x")
    with pytest.raises(RuntimeError, match="tidak bisa dibuat"):
        signature_storage.siapkan_signature_dir(
            signature_dir=str(file_biasa / "sig"),
            upload_dir=str(tmp_path / "uploads"),
            debug=False,
        )


def test_startup_non_debug_gagal_bila_tidak_writable(tmp_path, monkeypatch):
    monkeypatch.setattr(signature_storage.os, "access", lambda *_a, **_k: False)
    with pytest.raises(RuntimeError, match="tidak writable"):
        signature_storage.siapkan_signature_dir(
            signature_dir=str(tmp_path / "sig"),
            upload_dir=str(tmp_path / "uploads"),
            debug=False,
        )


def test_startup_debug_tidak_membuat_folder(tmp_path):
    target = tmp_path / "sig_dev"
    signature_storage.siapkan_signature_dir(
        signature_dir=str(target), upload_dir=str(tmp_path / "uploads"), debug=True
    )
    assert not target.exists()


def test_main_memanggil_validasi_startup_dan_router_terdaftar(tmp_path, monkeypatch):
    """main.py harus memanggil siapkan_signature_dir di lifespan dan memasang router."""
    import inspect
    monkeypatch.chdir(tmp_path)  # import app.main membuat folder uploads/avatars relatif ke CWD
    import app.main as main

    assert "siapkan_signature_dir" in inspect.getsource(main.lifespan)
    # /openapi.json dimatikan di production; bangun skema langsung dari routes.
    from fastapi.openapi.utils import get_openapi
    paths = set(get_openapi(title="t", version="1", routes=main.app.routes)["paths"])
    assert "/api/signature-assets/me" in paths
    assert "/api/signature-assets/" in paths
    assert "/api/signature-assets/{asset_id}/nonaktifkan" in paths
    assert "/api/signature-assets/{asset_id}/preview" in paths


# ─── SIGNATURE_HMAC_KEY (Tahap 2) ────────────────────────────────────────────

def _non_debug(tmp_path, **kw):
    return buat(DEBUG=False, FRONTEND_BASE_URL="https://fkp.example.com",
                UPLOAD_DIR=str(tmp_path / "uploads"), SIGNATURE_DIR=str(tmp_path / "sig"), **kw)


def test_non_debug_tanpa_hmac_key_gagal_start(tmp_path):
    with pytest.raises(ValidationError, match="SIGNATURE_HMAC_KEY wajib diisi"):
        _non_debug(tmp_path, SIGNATURE_HMAC_KEY="")


def test_non_debug_hmac_key_terlalu_pendek_gagal(tmp_path):
    with pytest.raises(ValidationError, match="minimal 32 karakter"):
        _non_debug(tmp_path, SIGNATURE_HMAC_KEY="pendek")


def test_non_debug_hmac_key_sama_dengan_secret_key_gagal(tmp_path):
    rahasia = "s" * 40
    with pytest.raises(ValidationError, match="tidak boleh sama dengan SECRET_KEY"):
        _non_debug(tmp_path, SECRET_KEY=rahasia, SIGNATURE_HMAC_KEY=rahasia)


def test_non_debug_hmac_key_valid_lolos(tmp_path):
    assert _non_debug(tmp_path).SIGNATURE_HMAC_KEY == "h" * 40


def test_debug_tanpa_hmac_key_memakai_kunci_dev(tmp_path):
    from app.core.config import DEV_SIGNATURE_HMAC_KEY
    s = buat(DEBUG=True, UPLOAD_DIR=str(tmp_path / "uploads"), SIGNATURE_DIR="", SIGNATURE_HMAC_KEY="")
    assert s.SIGNATURE_HMAC_KEY == DEV_SIGNATURE_HMAC_KEY
