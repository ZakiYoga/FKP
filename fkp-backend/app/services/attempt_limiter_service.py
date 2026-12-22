"""
Limiter percobaan gagal berbasis DATABASE (tabel auth_attempt_limits).

Kenapa DB, bukan dict/lock di memori: produksi berjalan di Gunicorn dengan beberapa
worker; state di memori proses tidak dibagi sehingga batas efektif menjadi N x batas.
Di sini penambahan hitungan dilakukan SATU statement atomik
(INSERT ... ON CONFLICT DO UPDATE) memakai jam database, jadi akurat lintas worker
dan tidak ada lost update.

Generik: key bebas ("confirm_pw:{user_id}", nanti mis. "login:{email}", "verify:{ip}").

Urutan pemakaian yang benar:
    await cek_terkunci(db, key)        # 429 bila terkunci, SEBELUM verifikasi bcrypt
    ok = <verifikasi>
    if ok: await reset(db, key) else: await catat_gagal(db, key) lalu raise 403

catat_gagal dan reset melakukan COMMIT sendiri. Ini disengaja: dependency get_db
melakukan rollback saat request berakhir dengan exception (mis. HTTPException 403),
sehingga kegagalan yang belum di-commit akan hilang dan limiter tidak pernah terkunci.
"""
import math

from fastapi import HTTPException, status
from sqlalchemy import case, delete, func, literal_column, null, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.auth_attempt import AuthAttemptLimit

MAX_GAGAL = 5
JENDELA_MENIT = 15
KUNCI_MENIT = 15

_T = AuthAttemptLimit.__table__


PESAN_TERKUNCI_PASSWORD = (
    "Terlalu banyak percobaan password yang salah. Coba lagi dalam {menit} menit."
)


async def cek_terkunci(
    db: AsyncSession, key: str, *, pesan: str = PESAN_TERKUNCI_PASSWORD
) -> None:
    """
    Raise 429 (+ header Retry-After, detik) bila key sedang terkunci. Tidak mengubah data.
    `pesan` boleh memakai {menit}; default = pesan password.
    """
    row = (
        await db.execute(
            select(_T.c.locked_until, func.now()).where(_T.c.key == key)
        )
    ).first()
    if row is None:
        return
    locked_until, sekarang = row
    if locked_until is not None and locked_until > sekarang:
        sisa = max(1, math.ceil((locked_until - sekarang).total_seconds()))
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=pesan.format(menit=max(1, math.ceil(sisa / 60))),
            headers={"Retry-After": str(sisa)},
        )


async def catat_gagal(
    db: AsyncSession,
    key: str,
    *,
    max_gagal: int = MAX_GAGAL,
    jendela_menit: int = JENDELA_MENIT,
    kunci_menit: int = KUNCI_MENIT,
) -> None:
    """
    Catat satu kegagalan secara atomik, lalu COMMIT.

    - Jendela (window_started_at + jendela_menit) sudah lewat -> hitungan dimulai lagi dari 1.
    - Selain itu fail_count + 1.
    - Bila fail_count hasilnya >= max_gagal -> locked_until = now + kunci_menit.

    Default = batas password (5 gagal / 15 menit, kunci 15 menit). Pemakai lain (mis.
    verifikasi publik "verify:{ip}") memberi batasnya sendiri; cek_terkunci() tidak
    bergantung pada batas karena hanya membaca locked_until.
    """
    jendela = literal_column(f"interval '{int(jendela_menit)} minutes'")
    kunci = literal_column(f"interval '{int(kunci_menit)} minutes'")

    jendela_lewat = (_T.c.window_started_at + jendela) <= func.now()
    count_baru = case((jendela_lewat, 1), else_=_T.c.fail_count + 1)

    stmt = pg_insert(AuthAttemptLimit).values(
        key=key,
        fail_count=1,
        window_started_at=func.now(),
        locked_until=None,
    )
    stmt = stmt.on_conflict_do_update(
        index_elements=[_T.c.key],
        set_={
            "fail_count": count_baru,
            "window_started_at": case(
                (jendela_lewat, func.now()), else_=_T.c.window_started_at
            ),
            "locked_until": case(
                (count_baru >= int(max_gagal), func.now() + kunci),
                (jendela_lewat, null()),
                else_=_T.c.locked_until,
            ),
        },
    )
    await db.execute(stmt)
    await db.commit()


async def reset(db: AsyncSession, key: str) -> None:
    """Hapus hitungan untuk key (dipanggil saat password benar), lalu COMMIT."""
    await db.execute(delete(AuthAttemptLimit).where(_T.c.key == key))
    await db.commit()
