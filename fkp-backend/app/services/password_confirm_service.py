"""
Konfirmasi ulang password (re-auth) untuk aksi sensitif tanda tangan digital.

Dipakai endpoint kelola aset ttd (Tahap 1) dan nanti penandatanganan di fungsi
approval (Tahap 3). Memakai verify_password yang sama dengan login/ganti password,
dijalankan lewat run_in_threadpool (bcrypt sinkron dan CPU-bound).

Password salah -> 403 (BUKAN 401, supaya interceptor frontend tidak mengira sesi habis).
Terkunci -> 429 tanpa menjalankan bcrypt.
"""
from fastapi import HTTPException, status
from fastapi.concurrency import run_in_threadpool
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import verify_password
from app.models.user import User
from app.services import attempt_limiter_service as limiter

PESAN_PASSWORD_SALAH = "Password konfirmasi salah."
MAX_PASSWORD_BYTES = 72  # batas bcrypt; password tersimpan tidak mungkin lebih panjang


def key_konfirmasi_password(user_id) -> str:
    return f"confirm_pw:{user_id}"


async def konfirmasi_password(db: AsyncSession, user: User, password: str) -> None:
    key = key_konfirmasi_password(user.id)

    await limiter.cek_terkunci(db, key)  # 429 SEBELUM bcrypt

    # Password > 72 byte tidak mungkin cocok; hitung sebagai gagal tanpa memanggil bcrypt.
    if len((password or "").encode("utf-8")) > MAX_PASSWORD_BYTES:
        cocok = False
    else:
        cocok = await run_in_threadpool(verify_password, password or "", user.password_hash)

    if not cocok:
        await limiter.catat_gagal(db, key)  # sudah commit sebelum exception dilempar
        raise HTTPException(status.HTTP_403_FORBIDDEN, PESAN_PASSWORD_SALAH)

    await limiter.reset(db, key)
