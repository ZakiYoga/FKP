"""Limiter percobaan gagal berbasis DB (HARUS PostgreSQL)."""
import asyncio
from unittest.mock import MagicMock

import pytest
from fastapi import HTTPException
from sqlalchemy import text

from app.models.auth_attempt import AuthAttemptLimit
from app.services import attempt_limiter_service as limiter
from app.services import password_confirm_service as pcs
from tests.conftest import PASSWORD_BENAR, make_user

pytestmark = pytest.mark.asyncio


def key_baru() -> str:
    import uuid
    return f"confirm_pw:{uuid.uuid4()}"


async def baris(session_factory, key):
    async with session_factory() as s:
        return (await s.execute(
            text("select fail_count, window_started_at, locked_until from auth_attempt_limits where key=:k"),
            {"k": key},
        )).first()


async def test_lima_kegagalan_mengunci_dan_keenam_429_dengan_retry_after(db):
    key = key_baru()
    for _ in range(4):
        await limiter.cek_terkunci(db, key)
        await limiter.catat_gagal(db, key)
    await limiter.cek_terkunci(db, key)       # kegagalan ke-4 belum mengunci
    await limiter.catat_gagal(db, key)        # ke-5 -> terkunci

    with pytest.raises(HTTPException) as e:
        await limiter.cek_terkunci(db, key)
    assert e.value.status_code == 429
    retry = int(e.value.headers["Retry-After"])
    assert 1 <= retry <= limiter.KUNCI_MENIT * 60
    assert retry > (limiter.KUNCI_MENIT * 60) - 30  # baru saja terkunci: ~15 menit


async def test_429_tanpa_memanggil_verifikasi_bcrypt(db, monkeypatch):
    user = await make_user(db)
    key = pcs.key_konfirmasi_password(user.id)
    for _ in range(limiter.MAX_GAGAL):
        await limiter.catat_gagal(db, key)

    mock = MagicMock(return_value=True)
    monkeypatch.setattr(pcs, "verify_password", mock)
    with pytest.raises(HTTPException) as e:
        await pcs.konfirmasi_password(db, user, PASSWORD_BENAR)   # bahkan password BENAR ditolak
    assert e.value.status_code == 429 and "Retry-After" in e.value.headers
    mock.assert_not_called()


async def test_password_salah_403_dan_dicatat_password_benar_mereset(db, session_factory):
    user = await make_user(db)
    key = pcs.key_konfirmasi_password(user.id)

    for i in range(1, 4):
        with pytest.raises(HTTPException) as e:
            await pcs.konfirmasi_password(db, user, "salah-salah")
        assert e.value.status_code == 403 and e.value.detail == "Password konfirmasi salah."
        assert (await baris(session_factory, key))[0] == i

    await pcs.konfirmasi_password(db, user, PASSWORD_BENAR)       # benar: tidak raise
    assert await baris(session_factory, key) is None              # hitungan di-reset


async def test_password_lebih_dari_72_byte_dihitung_gagal_tanpa_bcrypt(db, monkeypatch, session_factory):
    user = await make_user(db)
    mock = MagicMock(return_value=True)
    monkeypatch.setattr(pcs, "verify_password", mock)
    with pytest.raises(HTTPException) as e:
        await pcs.konfirmasi_password(db, user, "x" * 73)
    assert e.value.status_code == 403
    mock.assert_not_called()
    assert (await baris(session_factory, pcs.key_konfirmasi_password(user.id)))[0] == 1


async def test_kunci_berakhir_setelah_waktunya(db, session_factory):
    key = key_baru()
    for _ in range(limiter.MAX_GAGAL):
        await limiter.catat_gagal(db, key)
    with pytest.raises(HTTPException):
        await limiter.cek_terkunci(db, key)

    await db.execute(text("update auth_attempt_limits set locked_until = now() - interval '1 second' where key=:k"), {"k": key})
    await db.commit()
    await limiter.cek_terkunci(db, key)   # tidak raise lagi


async def test_jendela_lewat_mereset_hitungan_dan_kunci_lama(db, session_factory):
    key = key_baru()
    for _ in range(limiter.MAX_GAGAL):
        await limiter.catat_gagal(db, key)
    # geser seluruh jendela & kunci ke masa lalu
    await db.execute(text("""update auth_attempt_limits
        set window_started_at = now() - interval '16 minutes',
            locked_until = now() - interval '1 minute' where key=:k"""), {"k": key})
    await db.commit()

    await limiter.catat_gagal(db, key)
    fail_count, _, locked_until = await baris(session_factory, key)
    assert fail_count == 1 and locked_until is None
    await limiter.cek_terkunci(db, key)


async def test_kegagalan_dalam_jendela_terus_menambah_hitungan(db, session_factory):
    key = key_baru()
    for _ in range(3):
        await limiter.catat_gagal(db, key)
    await db.execute(text("update auth_attempt_limits set window_started_at = now() - interval '14 minutes' where key=:k"), {"k": key})
    await db.commit()
    await limiter.catat_gagal(db, key)
    assert (await baris(session_factory, key))[0] == 4


async def test_reset_menghapus_baris(db, session_factory):
    key = key_baru()
    await limiter.catat_gagal(db, key)
    await limiter.reset(db, key)
    assert await baris(session_factory, key) is None
    await limiter.reset(db, key)   # idempoten


async def test_key_berbeda_tidak_saling_mengunci(db):
    a, b = key_baru(), key_baru()
    for _ in range(limiter.MAX_GAGAL):
        await limiter.catat_gagal(db, a)
    with pytest.raises(HTTPException):
        await limiter.cek_terkunci(db, a)
    await limiter.cek_terkunci(db, b)


async def test_dua_session_bersamaan_tidak_ada_lost_update(session_factory):
    key = key_baru()

    async def gagal():
        async with session_factory() as s:
            await limiter.catat_gagal(s, key)

    await asyncio.gather(*[gagal() for _ in range(12)])    # 12 koneksi/session terpisah
    fail_count, _, locked_until = await baris(session_factory, key)
    assert fail_count == 12
    assert locked_until is not None


async def test_upsert_pertama_dan_konkuren_tidak_melanggar_pk(session_factory):
    """Banyak INSERT pertama bersamaan pada key yang belum ada: ON CONFLICT menanganinya."""
    key = key_baru()

    async def gagal():
        async with session_factory() as s:
            await limiter.catat_gagal(s, key)

    hasil = await asyncio.gather(*[gagal() for _ in range(6)], return_exceptions=True)
    assert not [h for h in hasil if isinstance(h, Exception)]
    assert (await baris(session_factory, key))[0] == 6


async def test_kegagalan_tersimpan_walau_request_berakhir_exception_rollback(session_factory):
    """Meniru get_db: exception -> rollback. catat_gagal sudah commit sebelum raise."""
    user_key = key_baru()

    async def request_ala_get_db():
        async with session_factory() as session:
            try:
                await limiter.catat_gagal(session, user_key)
                raise HTTPException(403, "Password konfirmasi salah.")
            except Exception:
                await session.rollback()      # perilaku get_db
                raise

    with pytest.raises(HTTPException):
        await request_ala_get_db()
    assert (await baris(session_factory, user_key))[0] == 1   # dicek di session BARU


async def test_catat_gagal_satu_statement_atomik_di_sql_bukan_baca_tulis_python():
    import inspect
    sumber = inspect.getsource(limiter.catat_gagal)
    assert "on_conflict_do_update" in sumber and "func.now()" in sumber
    assert "scalar" not in sumber and "select(" not in sumber   # tidak baca-lalu-tulis di Python


async def test_model_generik_tanpa_fk():
    assert not AuthAttemptLimit.__table__.foreign_keys
    assert [c.name for c in AuthAttemptLimit.__table__.primary_key.columns] == ["key"]
