"""
Dashboard Endpoints — FKP SaktiFood (read-only).

GET /api/dashboard/summary                          -> kondisi saat ini (antrian, KPI snapshot, tahapan, umur)
GET /api/dashboard/analytics?dari=&sampai=          -> data periode (grafik, kategori, peringkat, KPI periodik)
GET /api/dashboard/calendar?bulan=YYYY-MM           -> FKP yang masuk pada satu bulan (WIB)

Role & scope diturunkan dari token (tanpa parameter role). Spesifikasi: docs/DOKUMENTASI_API_DASHBOARD.md.
"""
from datetime import date
from typing import List

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.dependencies import get_current_user, get_kode_role
from app.models.user import User
from app.schemas.dashboard import CalendarFkp, DashboardAnalytics, DashboardSummary
from app.services import dashboard_service

router = APIRouter()


def _guard_role(kode_role: str) -> None:
    if dashboard_service.resolve_role(kode_role) is None:
        raise HTTPException(status_code=403, detail="Dashboard belum tersedia untuk role ini.")


@router.get("/summary", response_model=DashboardSummary, response_model_exclude_none=True)
async def get_summary(
    response: Response,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
    kode_role: str = Depends(get_kode_role),
):
    _guard_role(kode_role)
    response.headers["Cache-Control"] = "private, max-age=15"
    return await dashboard_service.build_summary(db, user, kode_role)


@router.get("/analytics", response_model=DashboardAnalytics, response_model_exclude_none=True)
async def get_analytics(
    response: Response,
    dari: date = Query(..., description="Hari pertama (WIB), inklusif"),
    sampai: date = Query(..., description="Hari terakhir (WIB), inklusif"),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
    kode_role: str = Depends(get_kode_role),
):
    _guard_role(kode_role)
    try:
        dashboard_service._validate_period(dari, sampai)
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e))
    response.headers["Cache-Control"] = "private, max-age=60"
    return await dashboard_service.build_analytics(db, user, kode_role, dari, sampai)


@router.get("/calendar", response_model=List[CalendarFkp], response_model_exclude_none=True)
async def get_calendar(
    response: Response,
    bulan: str = Query(..., pattern=r"^\d{4}-(0[1-9]|1[0-2])$", description="Bulan kalender WIB, YYYY-MM"),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
    kode_role: str = Depends(get_kode_role),
):
    _guard_role(kode_role)
    response.headers["Cache-Control"] = "private, max-age=30"
    return await dashboard_service.build_calendar(db, user, kode_role, bulan)
