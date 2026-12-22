"""
Request ID untuk korelasi laporan pengguna dengan log server.

Dipakai endpoint yang perlu menyertakannya di respons error. Header `X-Request-ID` dari
klien/proxy dipakai HANYA bila bentuknya aman (huruf/angka/_-. 8-64 karakter); selain itu
dibuat baru. Ini mencegah log injection dan nilai aneh lewat header.
"""
import re
import uuid

from fastapi import Request

_VALID = re.compile(r"[A-Za-z0-9_.\-]{8,64}")


def ambil_request_id(request: Request) -> str:
    rid = request.headers.get("x-request-id", "")
    if not _VALID.fullmatch(rid):
        rid = uuid.uuid4().hex
    request.state.request_id = rid
    return rid
