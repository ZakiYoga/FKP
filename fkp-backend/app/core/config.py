import os
from pathlib import Path

from pydantic import model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict
from functools import lru_cache


# Hanya untuk DEBUG/dev dan tes. Di luar DEBUG kunci WAJIB dari env var.
DEV_SIGNATURE_HMAC_KEY = "dev-only-signature-hmac-key-ganti-di-production-0123456789"


def path_sama_atau_di_dalam(anak: str | Path, induk: str | Path) -> bool:
    """True bila `anak` (setelah resolve) sama dengan atau berada di dalam `induk`."""
    a = Path(anak).resolve()
    i = Path(induk).resolve()
    return a == i or i in a.parents


class Settings(BaseSettings):
    # Database
    DATABASE_URL: str
    DATABASE_URL_SYNC: str
    TEST_DATABASE_URL: str | None = None

    # JWT
    SECRET_KEY: str
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 480

    # App
    APP_NAME: str = "FKP SaktiFood"
    APP_VERSION: str = "3.0.0"
    DEBUG: bool = True
    # "development" / "local" memasang router Debug dan membuka /docs, /redoc,
    # /openapi.json; selain itu dianggap production (fail-closed). Di .env
    # production isi APP_ENV=production (atau jangan diisi) bersama DEBUG=False.
    APP_ENV: str = "production"

    # File storage
    UPLOAD_DIR: str = "uploads"
    MAX_FILE_SIZE_MB: int = 10
    # Folder aset tanda tangan digital. SENGAJA terpisah dari UPLOAD_DIR (tidak
    # boleh sama atau berada di dalamnya) supaya tidak ikut terekspos lewat
    # static mount / reverse proxy yang memetakan folder upload.
    # Di luar DEBUG WAJIB diisi dan harus menunjuk ke volume persisten + backup
    # (file aset tidak pernah dihapus; PDF lama dirender ulang dari file ini).
    # Saat DEBUG dan kosong: <induk UPLOAD_DIR>/signature_store.
    SIGNATURE_DIR: str = ""
    # Kunci HMAC untuk segel tiap tanda tangan (fkp_signatures.signature_hmac).
    # WAJIB env var tersendiri, BUKAN SECRET_KEY/JWT (rotasi dan kebocorannya
    # berdampak berbeda). Di luar DEBUG: wajib, minimal 32 karakter, tidak boleh
    # sama dengan SECRET_KEY. Saat DEBUG dan kosong dipakai kunci dev tetap.
    SIGNATURE_HMAC_KEY: str = ""
    # True (default): aksi yang menandatangani (submit non-pcs, review APSM, review Admin HO,
    # approve RSM/Direktur) DITOLAK 400 bila ttd + password konfirmasi tidak dikirim.
    # False hanya untuk masa transisi/darurat; di production biarkan True.
    SIGNATURE_REQUIRED: bool = True
    # Proxy tepercaya (CIDR dipisah koma, mis. "127.0.0.1/32,172.18.0.0/16"). HANYA bila peer
    # langsung ada di daftar ini, X-Forwarded-For dipercaya untuk membaca IP klien
    # (app.core.client_ip.get_client_ip). Kosong = pakai IP peer apa adanya (kompatibel
    # dengan uvicorn --proxy-headers). Dipakai untuk rate limit verifikasi publik dan IP audit.
    TRUSTED_PROXIES: str = ""
    # Basis URL halaman verifikasi publik yang dikodekan ke QR di PDF (tanpa slash akhir).
    # Kosong = {FRONTEND_BASE_URL}/api/public/verifikasi (dilayani backend; butuh nginx
    # meneruskan /api ke backend, yang memang sudah dipakai API lain).
    VERIFIKASI_BASE_URL: str = ""

    # Superadmin seeder
    SUPERADMIN_EMAIL: str
    SUPERADMIN_PASSWORD: str
    SUPERADMIN_NAMA: str

    SMTP_HOST: str = "smtp.hostinger.com"
    SMTP_PORT: int = 465
    SMTP_USERNAME: str = ""
    SMTP_PASSWORD: str = ""
    SMTP_FROM_NAME: str = "FKP SaktiFood"
    SMTP_FROM_EMAIL: str = ""
    FRONTEND_BASE_URL: str = "http://localhost:5173"

    # Token auth (verifikasi email & reset password)
    VERIFY_EMAIL_TOKEN_EXPIRE_HOURS: int = 24
    RESET_PASSWORD_TOKEN_EXPIRE_MINUTES: int = 30
    # Jeda minimum antar pengiriman ulang email (per user). Frontend memakai
    # angka yang sama untuk hitung mundur tombol "Kirim ulang".
    AUTH_EMAIL_RESEND_COOLDOWN_SECONDS: int = 60

    model_config = SettingsConfigDict(
        env_file=".env",
        case_sensitive=True,
    )

    @model_validator(mode="after")
    def _validasi_url_production(self):
        """
        Cegah tautan localhost ikut terkirim di email verifikasi/reset
        password saat aplikasi berjalan di production (DEBUG=False).
        """
        url = self.FRONTEND_BASE_URL.lower()
        if not self.DEBUG and ("localhost" in url or "127.0.0.1" in url):
            raise ValueError(
                "FRONTEND_BASE_URL tidak boleh localhost ketika DEBUG=False "
                "(tautan di email verifikasi/reset akan salah)."
            )
        return self

    @model_validator(mode="after")
    def _validasi_signature_dir(self):
        """
        SIGNATURE_DIR: wajib di luar DEBUG (fail fast), default hanya untuk dev,
        dan tidak boleh sama dengan / di dalam UPLOAD_DIR. Pengecekan terhadap
        folder static mount dan writable-nya ada di
        app.core.signature_storage.siapkan_signature_dir() (dipanggil saat startup).
        """
        if not self.SIGNATURE_DIR.strip():
            if not self.DEBUG:
                raise ValueError(
                    "SIGNATURE_DIR wajib diisi ketika DEBUG=False dan harus menunjuk "
                    "ke volume persisten (di luar UPLOAD_DIR). Tanpa volume persisten, "
                    "aset tanda tangan hilang saat redeploy dan PDF FKP lama tidak "
                    "bisa dirender ulang."
                )
            self.SIGNATURE_DIR = os.path.join(
                os.path.dirname(os.path.abspath(self.UPLOAD_DIR)), "signature_store"
            )
        if path_sama_atau_di_dalam(self.SIGNATURE_DIR, self.UPLOAD_DIR):
            raise ValueError(
                "SIGNATURE_DIR tidak boleh sama dengan atau berada di dalam UPLOAD_DIR "
                f"(SIGNATURE_DIR={self.SIGNATURE_DIR!r}, UPLOAD_DIR={self.UPLOAD_DIR!r})."
            )
        return self


    @model_validator(mode="after")
    def _validasi_signature_hmac_key(self):
        """SIGNATURE_HMAC_KEY: wajib & kuat di luar DEBUG; kunci dev tetap bila DEBUG."""
        kunci = (self.SIGNATURE_HMAC_KEY or "").strip()
        if not kunci:
            if not self.DEBUG:
                raise ValueError(
                    "SIGNATURE_HMAC_KEY wajib diisi ketika DEBUG=False (minimal 32 "
                    "karakter acak, berbeda dari SECRET_KEY). Contoh pembuatan: "
                    "python -c \"import secrets; print(secrets.token_urlsafe(48))\""
                )
            self.SIGNATURE_HMAC_KEY = DEV_SIGNATURE_HMAC_KEY
        elif not self.DEBUG:
            if len(kunci) < 32:
                raise ValueError("SIGNATURE_HMAC_KEY minimal 32 karakter.")
            if kunci == self.SECRET_KEY:
                raise ValueError("SIGNATURE_HMAC_KEY tidak boleh sama dengan SECRET_KEY (JWT).")
        return self


    @model_validator(mode="after")
    def _validasi_trusted_proxies_dan_url_verifikasi(self):
        import ipaddress
        for bagian in self.TRUSTED_PROXIES.split(","):
            bagian = bagian.strip()
            if not bagian:
                continue
            try:
                ipaddress.ip_network(bagian, strict=False)
            except ValueError:
                raise ValueError(f"TRUSTED_PROXIES berisi CIDR/IP tidak valid: {bagian!r}")
        if not self.VERIFIKASI_BASE_URL.strip():
            self.VERIFIKASI_BASE_URL = (
                self.FRONTEND_BASE_URL.rstrip("/") + "/api/public/verifikasi"
            )
        else:
            self.VERIFIKASI_BASE_URL = self.VERIFIKASI_BASE_URL.strip().rstrip("/")
        return self


@lru_cache()
def get_settings() -> Settings:
    return Settings()


settings = get_settings()