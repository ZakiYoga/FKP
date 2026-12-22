"""
Service aset tanda tangan digital (pasangan [gambar ttd + nama terang]).

Aturan keras:
  - File aset disimpan di SIGNATURE_DIR/{user_id}/{asset_id}.png (di LUAR UPLOAD_DIR).
  - File TIDAK PERNAH dihapus atau ditimpa setelah terdaftar. Aset hanya dinonaktifkan,
    karena PDF dirender ulang tiap diunduh dan FKP lama butuh gambar yang dulu dipakai.
    Satu-satunya penghapusan file di modul ini: membersihkan file BARU yang gagal
    didaftarkan ke DB (belum direferensikan siapa pun).
  - bcrypt dan Pillow sinkron/CPU-bound: pemanggil async WAJIB lewat run_in_threadpool
    (create_asset sudah melakukannya untuk normalisasi_png).
  - Jangan pakai pdf_utils.load_file_base64 (membaca path absolut sembarang); pakai
    load_asset_base64 di bawah.
"""
import base64
import binascii
import hashlib
import hmac
import logging
import os
import tempfile
import unicodedata
import uuid
from datetime import datetime, timezone
from io import BytesIO
from pathlib import Path
from typing import List, Optional

from fastapi import HTTPException, status as http_status
from fastapi.concurrency import run_in_threadpool
from PIL import Image, ImageOps
from sqlalchemy import func
from sqlalchemy.ext.asyncio import AsyncSession
from sqlmodel import select

from app.core.config import settings
from app.models.signature import StatusAsetTtd, UserSignatureAsset
from app.models.user import User

logger = logging.getLogger(__name__)

MAX_UPLOAD_BYTES = 200 * 1024
# Panjang string base64 (setelah prefix data URL dibuang), dicek SEBELUM decode.
MAX_BASE64_CHARS = MAX_UPLOAD_BYTES * 4 // 3 + 4
MAX_ASET_AKTIF_PER_USER = 5

OUTPUT_MAX_WIDTH = 600
MIN_WIDTH, MIN_HEIGHT = 50, 20
MAX_WIDTH, MAX_HEIGHT = 2000, 2000
# ~16 MB RGBA di memori. Bila dimensi maks (2000x2000) tidak diubah, batas ini = 4_000_000
# persis dan tidak tercapai lebih dulu; tetap dipertahankan sebagai batas independen.
MAX_TOTAL_PIXELS = 4_000_000

NAMA_MIN, NAMA_MAX = 3, 100

# Kanvas kosong: piksel "tinta" (alpha > 20) minimal 200 DAN minimal 0,2% dari total.
INK_ALPHA_THRESHOLD = 20
INK_MIN_PIXELS = 200
INK_MIN_FRACTION = 0.002

_PNG_MAGIC = b"\x89PNG\r\n\x1a\n"
_DATA_URL_PREFIX = "data:image/png;base64,"

PESAN_GAMBAR_TIDAK_VALID = "Gambar ttd tidak valid."


class SignatureAssetError(Exception):
    """
    File aset tidak bisa dipakai. Basis dari tiga jenis masalah di bawah (tangkap basis ini
    bila jenisnya tidak penting). Tiap jenis punya `kode` yang STABIL (aman dikirim ke
    klien) dan `pesan_klien` tanpa path/hash. Detail teknis hanya untuk log server
    (`detail_log()`).
    """
    kode = "TTD_ASET_BERMASALAH"
    pesan_klien = (
        "Berkas tanda tangan digital pada formulir ini bermasalah. Hubungi administrator "
        "dan sebutkan request ID."
    )

    def __init__(self, pesan: str, *, asset_id=None, path=None,
                 expected_hash: Optional[str] = None, actual_hash: Optional[str] = None):
        super().__init__(pesan)
        self.asset_id = asset_id
        self.path = str(path) if path is not None else None
        self.expected_hash = expected_hash
        self.actual_hash = actual_hash

    def detail_log(self) -> dict:
        return {
            "kode": self.kode, "asset_id": self.asset_id, "path": self.path,
            "hash_diharapkan": self.expected_hash, "hash_aktual": self.actual_hash,
        }


class AsetPathTidakValid(SignatureAssetError):
    """file_path aset mengarah keluar dari SIGNATURE_DIR (traversal/symlink/absolut)."""
    kode = "TTD_ASET_PATH_TIDAK_VALID"
    pesan_klien = (
        "Lokasi berkas tanda tangan digital tidak valid. Hubungi administrator dan "
        "sebutkan request ID."
    )


class AsetFileHilang(SignatureAssetError):
    """File aset tidak ada / tidak bisa dibaca di SIGNATURE_DIR."""
    kode = "TTD_ASET_FILE_HILANG"
    pesan_klien = (
        "Berkas tanda tangan digital tidak ditemukan di server. Hubungi administrator "
        "dan sebutkan request ID."
    )


class AsetHashTidakCocok(SignatureAssetError):
    """Isi file aset berbeda dari hash yang tercatat (file diubah / rusak)."""
    kode = "TTD_ASET_HASH_TIDAK_COCOK"
    pesan_klien = (
        "Berkas tanda tangan digital gagal verifikasi integritas. Hubungi administrator "
        "dan sebutkan request ID."
    )


def _gambar_tidak_valid(detail: str = PESAN_GAMBAR_TIDAK_VALID) -> HTTPException:
    return HTTPException(http_status.HTTP_400_BAD_REQUEST, detail)


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _signature_root() -> Path:
    return Path(settings.SIGNATURE_DIR).resolve()


# ─── Validasi input ──────────────────────────────────────────────────────────

def validasi_nama_terang(nama: str) -> str:
    """NFC, strip, rapikan spasi ganda, panjang 3..100, tolak karakter kontrol."""
    nama = unicodedata.normalize("NFC", nama or "")
    if any(unicodedata.category(ch).startswith("C") for ch in nama):
        raise HTTPException(
            http_status.HTTP_400_BAD_REQUEST, "Nama terang tidak boleh mengandung karakter kontrol."
        )
    nama = " ".join(nama.split())
    if len(nama) < NAMA_MIN:
        raise HTTPException(
            http_status.HTTP_400_BAD_REQUEST, f"Nama terang minimal {NAMA_MIN} karakter."
        )
    if len(nama) > NAMA_MAX:
        raise HTTPException(
            http_status.HTTP_400_BAD_REQUEST, f"Nama terang maksimal {NAMA_MAX} karakter."
        )
    return nama


def normalisasi_png(png_base64: str) -> bytes:
    """
    SINKRON (panggil lewat run_in_threadpool dari kode async).

    Terima base64 mentah ATAU data URL "data:image/png;base64,...". Urutan pemeriksaan
    dibuat supaya memori dibatasi sebelum decode penuh: panjang string -> ukuran bytes ->
    header PNG (format, dimensi, total piksel lewat img.size) -> baru load()/convert().
    Keluaran: PNG RGBA baru dari data piksel (semua metadata dan frame tambahan APNG
    terbuang). Gambar opaque dijadikan transparan (alpha = luminance terbalik).
    """
    if not isinstance(png_base64, str):
        raise _gambar_tidak_valid()

    raw = png_base64.strip()
    if raw[:5].lower() == "data:":
        if raw[: len(_DATA_URL_PREFIX)].lower() != _DATA_URL_PREFIX:
            raise _gambar_tidak_valid()
        raw = raw[len(_DATA_URL_PREFIX):]

    if len(raw) > MAX_BASE64_CHARS:
        raise _gambar_tidak_valid(
            f"Ukuran gambar ttd melebihi {MAX_UPLOAD_BYTES // 1024} KB."
        )

    try:
        data = base64.b64decode(raw, validate=True)
    except (binascii.Error, ValueError):
        raise _gambar_tidak_valid()

    if len(data) > MAX_UPLOAD_BYTES:
        raise _gambar_tidak_valid(
            f"Ukuran gambar ttd melebihi {MAX_UPLOAD_BYTES // 1024} KB."
        )
    if not data.startswith(_PNG_MAGIC):
        raise _gambar_tidak_valid()

    try:
        img = Image.open(BytesIO(data))
        if img.format != "PNG":
            raise _gambar_tidak_valid()

        # Dimensi dari header, SEBELUM load()/convert().
        lebar, tinggi = img.size
        if not (MIN_WIDTH <= lebar <= MAX_WIDTH and MIN_HEIGHT <= tinggi <= MAX_HEIGHT):
            raise _gambar_tidak_valid(
                f"Dimensi gambar ttd harus {MIN_WIDTH}x{MIN_HEIGHT} sampai "
                f"{MAX_WIDTH}x{MAX_HEIGHT} piksel."
            )
        if lebar * tinggi > MAX_TOTAL_PIXELS:
            raise _gambar_tidak_valid("Gambar ttd terlalu besar (total piksel melebihi batas).")

        img.load()  # hanya frame pertama untuk APNG
        rgba = img.convert("RGBA")
    except HTTPException:
        raise
    except Exception:  # Pillow bisa melempar banyak jenis error untuk PNG rusak
        logger.info("Decode PNG ttd gagal", exc_info=True)
        raise _gambar_tidak_valid()

    alpha = rgba.getchannel("A")
    alpha_min, _ = alpha.getextrema()
    if alpha_min == 255:
        # Sepenuhnya opaque: hanya tinta yang dipertahankan (latar putih -> transparan).
        alpha = ImageOps.invert(rgba.convert("L"))
        r, g, b, _ = rgba.split()
        rgba = Image.merge("RGBA", (r, g, b, alpha))

    total = lebar * tinggi
    piksel_tinta = sum(alpha.histogram()[INK_ALPHA_THRESHOLD + 1:])
    if piksel_tinta < INK_MIN_PIXELS or piksel_tinta < INK_MIN_FRACTION * total:
        raise _gambar_tidak_valid("Kanvas ttd kosong. Silakan gambar tanda tangan.")

    # Bangun gambar baru dari data piksel: tidak ada metadata/frame warisan.
    bersih = Image.frombytes("RGBA", rgba.size, rgba.tobytes())

    if bersih.width > OUTPUT_MAX_WIDTH:
        tinggi_baru = max(1, round(bersih.height * OUTPUT_MAX_WIDTH / bersih.width))
        bersih = bersih.resize((OUTPUT_MAX_WIDTH, tinggi_baru), Image.LANCZOS)

    out = BytesIO()
    bersih.save(out, format="PNG", optimize=True)
    return out.getvalue()


# ─── Penyimpanan file ────────────────────────────────────────────────────────

def _tulis_file_atomik(path: Path, data: bytes) -> None:
    """Tulis ke file temp di folder yang sama lalu os.replace (atomik)."""
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=".tmp-", suffix=".png")
    try:
        with os.fdopen(fd, "wb") as f:
            f.write(data)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, path)
    except BaseException:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise


def _hapus_file_baru(path: Path) -> None:
    """Hanya untuk file yang baru ditulis dan GAGAL didaftarkan ke DB."""
    try:
        os.unlink(path)
    except FileNotFoundError:
        pass
    except OSError:
        logger.exception("Gagal membersihkan file aset ttd yatim: %s", path)


def resolve_asset_path(asset: UserSignatureAsset) -> Path:
    """Gabung SIGNATURE_DIR + file_path; WAJIB berada di dalam SIGNATURE_DIR (anti traversal/symlink)."""
    root = _signature_root()
    path = (root / asset.file_path).resolve()
    if root not in path.parents:
        logger.error("Path aset ttd %s keluar dari SIGNATURE_DIR", asset.id)
        raise AsetPathTidakValid(
            "Path aset ttd tidak valid.", asset_id=asset.id, path=path,
            expected_hash=asset.file_hash,
        )
    return path


def load_asset_bytes(asset: UserSignatureAsset) -> bytes:
    """
    Baca file aset dan verifikasi sha256 terhadap asset.file_hash (deteksi file diubah).
    SINKRON: dari kode async panggil lewat run_in_threadpool.
    """
    path = resolve_asset_path(asset)
    try:
        data = path.read_bytes()
    except OSError as exc:
        logger.error("File aset ttd %s tidak bisa dibaca: %s", asset.id, exc)
        raise AsetFileHilang(
            "File aset ttd tidak ditemukan.", asset_id=asset.id, path=path,
            expected_hash=asset.file_hash,
        ) from exc

    hash_aktual = hashlib.sha256(data).hexdigest()
    if not hmac.compare_digest(hash_aktual, asset.file_hash):
        logger.error("Hash file aset ttd %s TIDAK COCOK (file diubah?)", asset.id)
        raise AsetHashTidakCocok(
            "Integritas file aset ttd gagal diverifikasi.", asset_id=asset.id, path=path,
            expected_hash=asset.file_hash, actual_hash=hash_aktual,
        )
    return data


def load_asset_base64(asset: UserSignatureAsset) -> str:
    """Base64 PNG aset (untuk render PDF di tahap berikutnya). SINKRON, hash diverifikasi."""
    return base64.b64encode(load_asset_bytes(asset)).decode("ascii")


# ─── Operasi DB ──────────────────────────────────────────────────────────────

async def create_asset(
    db: AsyncSession,
    user: User,
    nama_terang: str,
    png_base64: str,
    sumber: str,
    created_by: uuid.UUID,
    status: str = StatusAsetTtd.ACTIVE,
) -> UserSignatureAsset:
    """
    Buat aset ttd milik `user`. `created_by` = id user pembuat (sama dengan user.id
    untuk upload sendiri). Commit dilakukan di sini.
    """
    # 1. Validasi & proses berat DULU, supaya row lock tidak ditahan selama itu.
    nama = validasi_nama_terang(nama_terang)
    png = await run_in_threadpool(normalisasi_png, png_base64)

    # 2. Row lock user, LALU hitung aset aktif: dua request bersamaan tidak bisa
    #    sama-sama lolos cek hitung.
    await db.execute(
        select(User.id).where(User.id == user.id).with_for_update()
    )
    jumlah = (
        await db.execute(
            select(func.count())
            .select_from(UserSignatureAsset)
            .where(
                UserSignatureAsset.user_id == user.id,
                UserSignatureAsset.status == StatusAsetTtd.ACTIVE,
            )
        )
    ).scalar_one()
    if jumlah >= MAX_ASET_AKTIF_PER_USER:
        # Row lock dilepas saat transaksi pemanggil berakhir (get_db rollback pada exception).
        raise HTTPException(
            http_status.HTTP_400_BAD_REQUEST,
            f"Maksimal {MAX_ASET_AKTIF_PER_USER} ttd aktif per akun. "
            "Nonaktifkan salah satu ttd terlebih dahulu.",
        )

    # 3. ID dari SERVER; tulis file atomik; simpan baris + commit.
    asset_id = uuid.uuid4()
    relatif = f"{user.id}/{asset_id}.png"
    path = _signature_root() / relatif
    await run_in_threadpool(_tulis_file_atomik, path, png)

    asset = UserSignatureAsset(
        id=asset_id,
        user_id=user.id,
        nama_terang=nama,
        sumber=sumber,
        file_path=relatif,
        file_hash=hashlib.sha256(png).hexdigest(),
        status=status,
        created_by=created_by,
        created_at=_utcnow(),
    )
    try:
        db.add(asset)
        await db.commit()
    except BaseException:
        # 4. File BARU belum direferensikan siapa pun: aman dibersihkan.
        await db.rollback()
        _hapus_file_baru(path)
        raise
    return asset


async def list_assets(
    db: AsyncSession, user_id: uuid.UUID, hanya_aktif: bool = True
) -> List[UserSignatureAsset]:
    q = select(UserSignatureAsset).where(UserSignatureAsset.user_id == user_id)
    if hanya_aktif:
        q = q.where(UserSignatureAsset.status == StatusAsetTtd.ACTIVE)
    q = q.order_by(UserSignatureAsset.created_at, UserSignatureAsset.id)
    return list((await db.execute(q)).scalars().all())


async def get_asset_milik_user(
    db: AsyncSession, user: User, asset_id: uuid.UUID, *, for_update: bool = False
) -> UserSignatureAsset:
    """Aset AKTIF milik user. Bukan pemilik / tidak ada / tidak aktif -> 404 (anti enumerasi)."""
    q = select(UserSignatureAsset).where(
        UserSignatureAsset.id == asset_id,
        UserSignatureAsset.user_id == user.id,
        UserSignatureAsset.status == StatusAsetTtd.ACTIVE,
    )
    if for_update:
        q = q.with_for_update().execution_options(populate_existing=True)
    asset = (await db.execute(q)).scalar_one_or_none()
    if asset is None:
        raise HTTPException(http_status.HTTP_404_NOT_FOUND, "Ttd tidak ditemukan.")
    return asset


async def nonaktifkan_asset(
    db: AsyncSession, user: User, asset_id: uuid.UUID
) -> UserSignatureAsset:
    """Hanya pemilik. JANGAN menghapus file. Commit dilakukan di sini."""
    asset = await get_asset_milik_user(db, user, asset_id, for_update=True)
    asset.status = StatusAsetTtd.INACTIVE
    asset.deactivated_at = _utcnow()
    db.add(asset)
    await db.commit()
    return asset
