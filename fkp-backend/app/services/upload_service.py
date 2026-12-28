"""
Upload Service — menangani upload file foto bukti FKP ke local storage.
Fase 1: simpan di folder uploads/. Fase selanjutnya: migrasi ke S3/MinIO.

[FIX #7] Sebelumnya upload_attachment() tidak melakukan pengecekan akses
sama sekali — siapa pun dengan token valid bisa upload ke fkp_id manapun
selama dia tahu UUID-nya. Sekarang ditambahkan scope check berbasis
FkpComplaint.distributor_id, konsisten dengan aturan scoping section 3
dokumen (distributor_id sebagai anchor utama).

[FIX #3 turunan] delete_attachment() sebelumnya bandingkan kode_role dengan
string "superadmin" — diganti memakai is_superadmin() berbasis flag.

FIX sebelumnya: Upload sekarang mendukung fkp_item_id opsional sehingga foto
bisa dikaitkan langsung ke item tertentu (bukan hanya level FKP).

[L3] delete_attachment() diperkokoh:
  - fkp_id WAJIB dan harus cocok dengan attachment.fkp_id (404 jika tidak).
  - Urutan: hapus record DB + commit dulu, baru hapus file fisik.
  - Penghapusan file fisik dilindungi guard realpath/commonpath
    (tidak bisa keluar dari UPLOAD_DIR) dan tidak pernah memicu 500.
  - Non-superadmin harus masih berada dalam scope distributor FKP dan
    tidak bisa menghapus lampiran dari FKP yang sudah CLOSED/REJECTED.
"""
import logging
import os
import uuid
import aiofiles
from datetime import datetime, timezone
from typing import Optional

from fastapi import HTTPException, UploadFile
from sqlmodel import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.models.fkp import FkpAttachment, FkpComplaint, FkpItem, FkpStatus
from app.models.user import User
from app.models.fkp import TipeDokumen
from app.models.sample import SampleShipment
from app.services.authz_helpers import (
    is_superadmin,
    has_global_access,
    assert_distributor_in_scope,
)

logger = logging.getLogger(__name__)

ALLOWED_IMAGE_TYPES = {"image/jpeg", "image/png", "image/webp"}
ALLOWED_VIDEO_TYPES = {"video/mp4", "video/quicktime"}
MAX_SIZE_BYTES = settings.MAX_FILE_SIZE_MB * 1024 * 1024
ALLOWED_DOC_TYPES = {"application/pdf", "application/msword",
                     "application/vnd.openxmlformats-officedocument.wordprocessingml.document"}
ALLOWED_TYPES = ALLOWED_IMAGE_TYPES | ALLOWED_VIDEO_TYPES | ALLOWED_DOC_TYPES

UPLOAD_URL_PREFIX = "/uploads/"

# Tipe dokumen yang hanya boleh diunggah role internal.
TIPE_DOKUMEN_INTERNAL = set(
    TipeDokumen.UNTUK_SAMPLE_INBOUND + TipeDokumen.UNTUK_SAMPLE_QC
) | {TipeDokumen.BA_PEMERIKSAAN, TipeDokumen.INVOICE_PENJUALAN}
ROLE_EKSTERNAL_UPLOAD = {"outlet", "distributor", "sc_spv", "apsm"}

CONTENT_TYPE_EXT = {
    "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp",
    "video/mp4": "mp4", "video/quicktime": "mov",
    "application/pdf": "pdf", "application/msword": "doc",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
}
_MAGIC = {
    "image/jpeg": (b"\xff\xd8\xff",),
    "image/png": (b"\x89PNG\r\n\x1a\n",),
    "application/pdf": (b"%PDF-",),
    "application/msword": (b"\xd0\xcf\x11\xe0",),
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": (b"PK\x03\x04",),
}


def _magic_cocok(content_type: str, head: bytes) -> bool:
    if content_type in ("video/mp4", "video/quicktime"):
        return head[4:8] == b"ftyp"
    if content_type == "image/webp":
        return head[:4] == b"RIFF" and head[8:12] == b"WEBP"
    return any(head.startswith(m) for m in _MAGIC.get(content_type, ()))


def hapus_file_fisik(attachment_id: uuid.UUID, url: str) -> None:
    """
    Hapus file fisik milik attachment dengan aman.

    - URL tanpa prefix /uploads/ → file dilewati (di-log), tidak error.
    - Path hasil resolve harus berada di dalam UPLOAD_DIR (anti path traversal).
    - Kegagalan OS hanya di-log; record DB sudah terhapus sehingga request
      tidak boleh gagal karena file yatim.
    """
    if not url.startswith(UPLOAD_URL_PREFIX):
        logger.warning(
            "URL attachment %s tidak berprefix %s, file fisik dilewati",
            attachment_id, UPLOAD_URL_PREFIX,
        )
        return

    base = os.path.realpath(settings.UPLOAD_DIR)
    file_path = os.path.realpath(os.path.join(base, url[len(UPLOAD_URL_PREFIX):]))

    try:
        di_dalam_base = os.path.commonpath([base, file_path]) == base
    except ValueError:  # mis. beda drive di Windows
        di_dalam_base = False

    if not di_dalam_base or file_path == base:
        logger.warning(
            "Path file attachment %s berada di luar UPLOAD_DIR, file fisik dilewati",
            attachment_id,
        )
        return

    try:
        if os.path.exists(file_path):
            os.remove(file_path)
    except OSError:
        logger.exception("Gagal menghapus file fisik attachment %s", attachment_id)


async def upload_attachment(
    fkp_id: uuid.UUID,
    file: UploadFile,
    user: User,
    db: AsyncSession,
    kode_role: str,
    fkp_item_id: Optional[uuid.UUID] = None,
    tipe_dokumen: Optional[str] = None,
    keterangan: Optional[str] = None,
    sample_shipment_id: Optional[uuid.UUID] = None,
) -> FkpAttachment:

    # Validasi FKP ada
    result = await db.execute(select(FkpComplaint).where(FkpComplaint.id == fkp_id))
    fkp = result.scalar_one_or_none()
    if not fkp:
        raise HTTPException(status_code=404, detail="FKP tidak ditemukan.")

    # [FIX #7] Scope check — user harus berada dalam scope distributor_id FKP
    # ini sesuai aturan section 3 dokumen. Tanpa ini, siapa pun bisa upload
    # attachment ke FKP siapa saja asal tahu UUID-nya.
    if not await has_global_access(user, kode_role, db):
        try:
            await assert_distributor_in_scope(
                fkp.distributor_id,
                user,
                kode_role,
                db,
                forbidden_message="Anda tidak berhak mengunggah lampiran ke FKP ini.",
            )
        except PermissionError as e:
            raise HTTPException(status_code=403, detail=str(e))

    if fkp.status in [FkpStatus.CLOSED, FkpStatus.REJECTED]:
        raise HTTPException(
            status_code=400,
            detail="Tidak bisa upload file ke FKP yang sudah ditutup/ditolak.",
        )

    if tipe_dokumen is None:
        tipe_dokumen = TipeDokumen.FOTO_KELUHAN
    elif tipe_dokumen not in TipeDokumen.ALL:
        raise HTTPException(
            status_code=400,
            detail=(
                f"tipe_dokumen tidak valid: '{tipe_dokumen}'. "
                f"Pilihan: {', '.join(TipeDokumen.ALL)}"
            ),
        )

    if tipe_dokumen in TIPE_DOKUMEN_INTERNAL and kode_role in ROLE_EKSTERNAL_UPLOAD:
        raise HTTPException(
            status_code=403,
            detail="Tipe dokumen ini hanya dapat diunggah oleh role internal.",
        )

    # Upload bukti resolusi hanya bisa saat accepted ke atas
    BUKTI_RESOLUSI = (
        TipeDokumen.UNTUK_TUKAR_BARANG
        + TipeDokumen.UNTUK_POTONG_TAGIHAN
        + TipeDokumen.UNTUK_PEMUSNAHAN
        + TipeDokumen.UNTUK_PEMUSNAHAN_TUKAR_BARANG
        + [TipeDokumen.INVOICE_PENJUALAN]
    )
    STATUS_BOLEH_UPLOAD_BUKTI = [
        FkpStatus.ACCEPTED, FkpStatus.IN_PROCESS,
    ]
    if tipe_dokumen in BUKTI_RESOLUSI and fkp.status not in STATUS_BOLEH_UPLOAD_BUKTI:
        raise HTTPException(
            status_code=400,
            detail=(
                f"Bukti resolusi hanya bisa diupload saat status "
                f"'accepted' atau 'in_process'. Status saat ini: '{fkp.status}'."
            ),
        )

    if fkp_item_id is not None:
        r_item = await db.execute(
            select(FkpItem).where(
                FkpItem.id == fkp_item_id,
                FkpItem.fkp_id == fkp_id,
            )
        )
        if not r_item.scalar_one_or_none():
            raise HTTPException(
                status_code=404,
                detail="Item tidak ditemukan atau tidak termasuk dalam FKP ini.",
            )

    # [BARU — Sample Shipment] Validasi sample_shipment_id milik FKP ini
    if sample_shipment_id is not None:
        r_sample = await db.execute(
            select(SampleShipment).where(
                SampleShipment.id == sample_shipment_id,
                SampleShipment.fkp_id == fkp_id,
            )
        )
        if not r_sample.scalar_one_or_none():
            raise HTTPException(
                status_code=404,
                detail="Sample shipment tidak ditemukan atau tidak termasuk dalam FKP ini.",
            )

    # Validasi tipe file
    if file.content_type not in ALLOWED_TYPES:
        raise HTTPException(
            status_code=400,
            detail=(
                f"Tipe file tidak diizinkan: {file.content_type}. "
                f"Gunakan: JPEG, PNG, WebP, MP4, MOV, PDF, atau DOCX."
            ),
        )

    # Baca file per chunk; berhenti begitu melewati batas (tidak memuat file raksasa ke memori)
    chunks, total = [], 0
    while True:
        chunk = await file.read(1024 * 1024)
        if not chunk:
            break
        total += len(chunk)
        if total > MAX_SIZE_BYTES:
            raise HTTPException(
                status_code=400,
                detail=f"Ukuran file melebihi batas {settings.MAX_FILE_SIZE_MB}MB.",
            )
        chunks.append(chunk)
    file_bytes = b"".join(chunks)

    # Isi file harus cocok dengan content_type yang dikirim
    if not _magic_cocok(file.content_type, file_bytes[:16]):
        raise HTTPException(status_code=400, detail="Isi file tidak sesuai dengan tipe yang dikirim.")

    # Ekstensi dari content_type, bukan dari nama file pengguna
    ext = CONTENT_TYPE_EXT[file.content_type]
    nama_file = os.path.basename((file.filename or "file").replace("\\", "/"))[:255]

    # Generate nama file unik
    unique_name = f"{fkp_id}_{uuid.uuid4().hex[:8]}.{ext}"

    # Buat subfolder per FKP (dan per item/sample jika ada)
    if sample_shipment_id:
        fkp_dir = os.path.join(settings.UPLOAD_DIR, "fkp", str(fkp_id), "samples", str(sample_shipment_id))
        url = f"/uploads/fkp/{fkp_id}/samples/{sample_shipment_id}/{unique_name}"
    elif fkp_item_id:
        fkp_dir = os.path.join(settings.UPLOAD_DIR, "fkp", str(fkp_id), "items", str(fkp_item_id))
        url = f"/uploads/fkp/{fkp_id}/items/{fkp_item_id}/{unique_name}"
    else:
        fkp_dir = os.path.join(settings.UPLOAD_DIR, "fkp", str(fkp_id))
        url = f"/uploads/fkp/{fkp_id}/{unique_name}"

    os.makedirs(fkp_dir, exist_ok=True)
    file_path = os.path.join(fkp_dir, unique_name)

    async with aiofiles.open(file_path, "wb") as f:
        await f.write(file_bytes)

    if file.content_type in ALLOWED_IMAGE_TYPES:
        tipe_file = "image"
    elif file.content_type in ALLOWED_VIDEO_TYPES:
        tipe_file = "video"
    else:
        tipe_file = "document"

    attachment = FkpAttachment(
        fkp_id=fkp_id,
        fkp_item_id=fkp_item_id,
        sample_shipment_id=sample_shipment_id,
        tipe_dokumen=tipe_dokumen,
        nama_file=nama_file,
        url=url,
        ukuran_bytes=len(file_bytes),
        tipe_file=tipe_file,
        keterangan=keterangan,
        uploaded_by=user.id,
    )
    db.add(attachment)
    await db.commit()
    await db.refresh(attachment)
    return attachment


async def delete_attachment(
    attachment_id: uuid.UUID,
    fkp_id: uuid.UUID,
    user: User,
    kode_role: str,
    db: AsyncSession,
) -> dict:
    """
    Hapus attachment (hanya oleh uploader atau superadmin).

    fkp_id wajib: attachment harus benar-benar milik FKP pada URL, kalau tidak
    dijawab 404 (tidak membocorkan keberadaan resource FKP lain).
    """
    result = await db.execute(
        select(FkpAttachment).where(FkpAttachment.id == attachment_id)
    )
    attachment = result.scalar_one_or_none()
    if not attachment or attachment.fkp_id != fkp_id:
        raise HTTPException(status_code=404, detail="File tidak ditemukan.")

    # [FIX #3 turunan] is_superadmin() berbasis flag, bukan string "superadmin"
    superadmin = await is_superadmin(user, db)
    if attachment.uploaded_by != user.id and not superadmin:
        raise HTTPException(status_code=403, detail="Tidak bisa menghapus file milik orang lain.")

    # Non-superadmin: harus masih dalam scope FKP dan FKP belum ditutup/ditolak.
    # (Hapus blok ini bila lampiran memang boleh dihapus kapan saja.)
    if not superadmin:
        fkp = await db.get(FkpComplaint, attachment.fkp_id)
        if fkp is None:
            raise HTTPException(status_code=404, detail="File tidak ditemukan.")

        if not await has_global_access(user, kode_role, db):
            try:
                await assert_distributor_in_scope(
                    fkp.distributor_id,
                    user,
                    kode_role,
                    db,
                    forbidden_message="Anda tidak berhak menghapus lampiran FKP ini.",
                )
            except PermissionError as e:
                raise HTTPException(status_code=403, detail=str(e))

        if fkp.status in (FkpStatus.CLOSED, FkpStatus.REJECTED):
            raise HTTPException(
                status_code=400,
                detail="Lampiran FKP yang sudah ditutup/ditolak tidak bisa dihapus.",
            )

    # Simpan dulu nilai yang dibutuhkan setelah commit (atribut bisa expired).
    att_id = attachment.id
    att_url = attachment.url

    # Hapus record DB dulu. Jika commit gagal, file fisik tetap utuh.
    await db.delete(attachment)
    await db.commit()

    # Baru hapus file fisik. Kegagalan di sini hanya meninggalkan file yatim.
    hapus_file_fisik(att_id, att_url)

    return {"message": "File berhasil dihapus."}