"""
app/api/endpoints/investigasi_qc_router.py

Endpoint REST "Data Investigasi Komplain" (lampiran BAPKP). Pola sama dengan
bapkp_router.py: router TANPA prefix di dalam file; prefix "/api/fkp" ditambahkan
saat di-mount di app/main.py (di samping bapkp_router):

    from app.api.endpoints import investigasi_qc_router
    app.include_router(investigasi_qc_router.router, prefix="/api/fkp", tags=["Investigasi QC"])

Route:
    GET   /api/fkp/{fkp_id}/investigasi-qc       -> InvestigasiResponse (draft kosong bila belum ada)
    PATCH /api/fkp/{fkp_id}/investigasi-qc       -> InvestigasiResponse (partial; panggilan pertama membuat header)
    GET   /api/fkp/{fkp_id}/investigasi-qc/pdf   -> PDF (on-demand, tidak disimpan)

Segmen yang dipakai "investigasi-qc" (BUKAN "investigasi") supaya tidak bentrok dengan
route investigasi yang sudah ada di fkp.py.
"""

from __future__ import annotations

import logging
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.dependencies import get_current_user, get_kode_role
from app.models.user import User
from app.schemas.investigasi_qc import InvestigasiResponse, InvestigasiUpsert
from app.services import investigasi_qc_service
from app.services.investigasi_qc_pdf_service import generate_investigasi_pdf
from app.services.permission_service import require_permission

logger = logging.getLogger(__name__)

router = APIRouter()


@router.get("/{fkp_id}/investigasi-qc", response_model=InvestigasiResponse)
async def get_investigasi_qc(
    fkp_id: UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
    kode_role: str = Depends(get_kode_role),
):
    """Data investigasi FKP. Bila belum pernah diisi: bentuk sama, semua bagian kosong (bukan 404)."""
    return await investigasi_qc_service.get_investigasi(fkp_id, user, kode_role, db)


@router.patch("/{fkp_id}/investigasi-qc", response_model=InvestigasiResponse)
async def upsert_investigasi_qc(
    fkp_id: UUID,
    data: InvestigasiUpsert,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
    kode_role: str = Depends(get_kode_role),
):
    """Simpan parsial. Field yang tidak dikirim tidak diubah; null mengosongkan."""
    return await investigasi_qc_service.upsert_investigasi(fkp_id, data, user, kode_role, db)


@router.get("/{fkp_id}/investigasi-qc/pdf")
async def download_investigasi_qc_pdf(
    fkp_id: UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
    kode_role: str = Depends(get_kode_role),
):
    # generate_investigasi_pdf() tidak cek permission/scope -- cek eksplisit di sini,
    # pola sama dengan download_bapkp_pdf(); guard role memakai fungsi service yang sama.
    await require_permission(kode_role, "fkp.investigasi_qc.view", db)
    investigasi_qc_service.assert_boleh_lihat_investigasi(kode_role)

    try:
        pdf_bytes, nomor_fkp = await generate_investigasi_pdf(fkp_id, db)
    except HTTPException:
        raise  # 404 FKP tidak ada / 400 draft: pesan sudah aman
    except Exception:
        logger.exception("Gagal membuat PDF Data Investigasi Komplain (fkp_id=%s)", fkp_id)
        raise HTTPException(status_code=500, detail="Gagal membuat PDF.")

    filename = f"Data-Investigasi-{nomor_fkp.replace('/', '-')}.pdf"
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )