"""
Signature Assets — kelola aset tanda tangan digital MILIK SENDIRI.

  GET  /api/signature-assets/me                       → daftar aset aktif milik user login
  POST /api/signature-assets/                         → buat aset (wajib password_konfirmasi)
  POST /api/signature-assets/{asset_id}/nonaktifkan   → nonaktifkan (wajib password_konfirmasi)
  GET  /api/signature-assets/{asset_id}/preview       → PNG pratinjau, owner-only

Semua endpoint memakai permission `signature.manage_own`. Gambar ttd HANYA keluar lewat
endpoint preview (owner-only, aset aktif, no-store); tidak ada static mount untuk
SIGNATURE_DIR.

Password salah -> 403 (bukan 401); terkunci -> 429. Pada nonaktifkan, kepemilikan
dicek DULU (404) sebelum password, supaya non-pemilik tidak bisa menguji password.
"""
import logging
import uuid
from typing import List

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from fastapi.concurrency import run_in_threadpool
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.testing.config import db

from app.core.client_ip import get_client_ip_atau_none
from app.core.database import get_db
from app.core.dependencies import require_permission_dep
from app.models.signature import StatusAsetTtd, SumberAsetTtd
from app.models.user import User
from app.schemas.signature import (
    SignatureAssetCreate,
    SignatureAssetDeactivate,
    SignatureAssetResponse,
)
from app.services import signature_asset_service as svc
from app.services.password_confirm_service import konfirmasi_password

logger = logging.getLogger(__name__)

router = APIRouter()

PERMISSION_KELOLA_TTD = "signature.manage_own"


def _client_ip(request: Request) -> str | None:
    return get_client_ip_atau_none(request)


@router.get("/me", response_model=List[SignatureAssetResponse], summary="Daftar ttd aktif milik saya")
async def list_my_assets(
    current_user: User = Depends(require_permission_dep(PERMISSION_KELOLA_TTD)),
    db: AsyncSession = Depends(get_db),
):
    return await svc.list_assets(db, current_user.id, hanya_aktif=True)


@router.post(
    "/",
    response_model=SignatureAssetResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Tambah ttd baru (nama terang + gambar)",
)
async def create_my_asset(
    body: SignatureAssetCreate,
    request: Request,
    current_user: User = Depends(require_permission_dep(PERMISSION_KELOLA_TTD)),
    db: AsyncSession = Depends(get_db),
):
    await konfirmasi_password(db, current_user, body.password_konfirmasi.get_secret_value())
    asset = await svc.create_asset(
        db,
        current_user,
        nama_terang=body.nama_terang,
        png_base64=body.png_base64,
        sumber=SumberAsetTtd.MANUAL,
        created_by=current_user.id,
        status=StatusAsetTtd.ACTIVE,
    )
    logger.info(
        "signature_asset.created user_id=%s asset_id=%s ip=%s",
        current_user.id, asset.id, _client_ip(request),
    )
    return asset


@router.post(
    "/{asset_id}/nonaktifkan",
    response_model=SignatureAssetResponse,
    summary="Nonaktifkan ttd (file tidak dihapus)",
)
async def deactivate_my_asset(
    asset_id: uuid.UUID,
    body: SignatureAssetDeactivate,
    request: Request,
    current_user: User = Depends(require_permission_dep(PERMISSION_KELOLA_TTD)),
    db: AsyncSession = Depends(get_db),
):
    # URUTAN: kepemilikan (404) -> password (403/429) -> nonaktifkan.
    await svc.get_asset_milik_user(db, current_user, asset_id)
    await konfirmasi_password(db, current_user, body.password_konfirmasi.get_secret_value())
    asset = await svc.nonaktifkan_asset(db, current_user, asset_id)
    logger.info(
        "signature_asset.deactivated user_id=%s asset_id=%s ip=%s",
        current_user.id, asset.id, _client_ip(request),
    )
    return asset


@router.get("/{asset_id}/preview", summary="Pratinjau PNG ttd (hanya pemilik)")
async def preview_my_asset(
    asset_id: uuid.UUID,
    current_user: User = Depends(require_permission_dep(PERMISSION_KELOLA_TTD)),
    db: AsyncSession = Depends(get_db),
):
    asset = await svc.get_asset_milik_user(db, current_user, asset_id)
    try:
        data = await run_in_threadpool(svc.load_asset_bytes, asset)
    except svc.SignatureAssetError:
        # Detail sudah di-log oleh service; jangan bocorkan ke klien.
        raise HTTPException(
            status.HTTP_500_INTERNAL_SERVER_ERROR, "Berkas ttd tidak dapat dibaca."
        )
    return Response(
        content=data,
        media_type="image/png",
        headers={
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
        },
    )
