"""
Handler 422 yang tidak membocorkan rahasia.

FastAPI menyertakan `input` (nilai yang dikirim klien) pada tiap error validasi. Untuk
error di tingkat model (mis. validator "ttd + password harus berpasangan") `input`
adalah SELURUH body mentah, jadi password ikut tercetak di respons (dan di log proxy
yang merekam respons). Di sini nilai yang kuncinya mengandung "password" disamarkan,
begitu juga `png_base64` (ratusan KB, tidak berguna di pesan error). Format respons
tetap sama dengan bawaan FastAPI: {"detail": [...]}.

Berlaku untuk SEMUA endpoint (login, ganti password, kelola ttd, approval FKP, ...).
"""
from typing import Any

from fastapi import FastAPI, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

MASK = "***"
KUNCI_TERLARANG_PERSIS = {"png_base64"}


def _kunci_sensitif(kunci: Any) -> bool:
    k = str(kunci).lower()
    return "password" in k or k in KUNCI_TERLARANG_PERSIS


def samarkan(nilai: Any) -> Any:
    """Salinan `nilai` dengan isi kunci sensitif diganti MASK (rekursif; tidak mengubah asli)."""
    if isinstance(nilai, dict):
        return {k: (MASK if _kunci_sensitif(k) else samarkan(v)) for k, v in nilai.items()}
    if isinstance(nilai, (list, tuple)):
        return [samarkan(v) for v in nilai]
    return nilai


def samarkan_error(err: dict) -> dict:
    bersih = dict(err)
    # Error pada field sensitif itu sendiri: `input` adalah nilainya langsung.
    if any(_kunci_sensitif(bagian) for bagian in err.get("loc", ()) if isinstance(bagian, str)):
        bersih["input"] = MASK
    else:
        bersih["input"] = samarkan(err.get("input"))
    if "ctx" in bersih:
        bersih["ctx"] = samarkan(bersih["ctx"])
    return bersih


async def handler_validasi(request: Request, exc: RequestValidationError) -> JSONResponse:
    return JSONResponse(
        status_code=422,
        content={"detail": jsonable_encoder([samarkan_error(e) for e in exc.errors()])},
    )


def daftarkan_handler_validasi(app: FastAPI) -> None:
    app.add_exception_handler(RequestValidationError, handler_validasi)
