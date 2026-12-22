"""
Verifikasi publik tanda tangan digital FKP — app/api/endpoints/public_verifikasi.py

    GET /api/public/verifikasi/{token}            → halaman HTML (tujuan QR di PDF)
    GET /api/public/verifikasi/{token}?format=json → JSON (juga bila Accept: application/json)

Tanpa login. Token = fkp_signatures.verify_token (acak, 43 karakter). Yang ditampilkan:
lihat schemas/verifikasi.py (daftar putih) dan services/verifikasi_service.py.

Rate limit: kunci "verify:{ip}" pada tabel auth_attempt_limits (limiter Tahap 1). HANYA
pencarian gagal (token tidak ada / bentuk tidak valid) yang dihitung: 10 per 15 menit per IP,
lalu 429 + Retry-After selama 15 menit. Sukses TIDAK dihitung dan TIDAK mereset (agar
penebak tidak bisa mereset dengan menyelipkan token sah). IP dibaca lewat get_client_ip
(TRUSTED_PROXIES); IPv6 per /64.

Respons selalu no-store, noindex, Referrer-Policy no-referrer (token ada di URL), dan HTML
dilindungi CSP ketat (tanpa script, tanpa sumber luar).
"""
from datetime import timezone, timedelta
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import HTMLResponse, JSONResponse, Response
from jinja2 import Environment, FileSystemLoader, select_autoescape
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.client_ip import get_client_ip, kunci_ip_limiter
from app.core.dependencies import get_db
from app.schemas.verifikasi import HasilVerifikasiPublik
from app.services import attempt_limiter_service as limiter
from app.services import verifikasi_service as svc

router = APIRouter()

_WIB = timezone(timedelta(hours=7))
_TEMPLATES = Path(__file__).resolve().parents[2] / "templates" / "verifikasi"

LABEL_STATUS = {
    "sah": "Sah",
    "digantikan": "Tidak berlaku (digantikan)",
    "data_diubah": "Data berubah setelah ditandatangani",
    "tidak_valid": "Tidak valid",
}

HEADER_AMAN = {
    "Cache-Control": "no-store",
    "X-Robots-Tag": "noindex, nofollow, noarchive",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": (
        "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; "
        "form-action 'none'; frame-ancestors 'none'"
    ),
}


def _waktu_wib(nilai) -> str:
    if nilai is None:
        return "-"
    if nilai.tzinfo is None:
        nilai = nilai.replace(tzinfo=timezone.utc)
    return nilai.astimezone(_WIB).strftime("%d-%m-%Y %H:%M") + " WIB"


_env = Environment(
    loader=FileSystemLoader(str(_TEMPLATES)),
    autoescape=select_autoescape(["html"]),
)
_env.filters["waktu_wib"] = _waktu_wib


def _ingin_json(request: Request, fmt: Optional[str]) -> bool:
    if fmt:
        return fmt.lower() == "json"
    accept = request.headers.get("accept", "").lower()
    return "application/json" in accept and "text/html" not in accept


def _galat(request: Request, fmt, status_code: int, judul: str, pesan: str,
           headers: Optional[dict] = None) -> Response:
    semua = {**HEADER_AMAN, **(headers or {})}
    if _ingin_json(request, fmt):
        return JSONResponse(status_code=status_code, content={"detail": pesan}, headers=semua)
    html = _env.get_template("galat.html").render(judul=judul, pesan=pesan)
    return HTMLResponse(html, status_code=status_code, headers=semua)


@router.get(
    "/{token}",
    response_model=HasilVerifikasiPublik,
    summary="Verifikasi publik tanda tangan digital FKP (tujuan QR)",
    responses={
        200: {"content": {"text/html": {}}, "description": "Halaman verifikasi (JSON bila ?format=json)"},
        404: {"description": "Kode verifikasi tidak ditemukan atau tidak valid"},
        429: {"description": "Terlalu banyak percobaan gagal dari IP ini"},
    },
)
async def verifikasi_publik(
    token: str,
    request: Request,
    fmt: Optional[str] = Query(None, alias="format", max_length=10),
    db: AsyncSession = Depends(get_db),
):
    key = f"verify:{kunci_ip_limiter(get_client_ip(request))}"

    try:
        await limiter.cek_terkunci(db, key, pesan=svc.PESAN_TERKUNCI_VERIFIKASI)
    except HTTPException as exc:                      # 429
        return _galat(request, fmt, 429, "Terlalu banyak percobaan", exc.detail, exc.headers)

    sig = await svc.cari_ttd_by_token(db, token)
    if sig is None:
        await limiter.catat_gagal(
            db, key,
            max_gagal=svc.MAX_GAGAL_VERIFIKASI,
            jendela_menit=svc.JENDELA_MENIT_VERIFIKASI,
            kunci_menit=svc.KUNCI_MENIT_VERIFIKASI,
        )
        # Pesan SAMA untuk token rusak maupun tidak ada: tidak membantu enumerasi.
        return _galat(request, fmt, 404, "Tidak ditemukan", svc.PESAN_TIDAK_DITEMUKAN)

    hasil = await svc.susun_hasil(db, sig)             # sukses: TIDAK dihitung / TIDAK reset

    if _ingin_json(request, fmt):
        return JSONResponse(content=hasil.model_dump(mode="json"), headers=HEADER_AMAN)
    html = _env.get_template("verifikasi.html").render(hasil=hasil, label_status=LABEL_STATUS)
    return HTMLResponse(html, headers=HEADER_AMAN)
