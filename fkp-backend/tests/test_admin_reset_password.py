import asyncio
import uuid
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from fastapi import BackgroundTasks, HTTPException

from app.core.security import verify_password
from app.models.auth_token import PURPOSE_RESET_PASSWORD
from app.services import account_security_service as svc

PW = "PasswordBaru123"


class FakeDB:
    def __init__(self, target=None):
        self._target = target
        self.commits = 0
        self.get_calls = 0

    async def get(self, model, pk):
        self.get_calls += 1
        return self._target

    def add(self, obj):
        pass

    async def commit(self):
        self.commits += 1


def _user(verified=True, superadmin=False):
    return SimpleNamespace(
        id=uuid.uuid4(), email="budi@contoh.co.id", full_name="Budi",
        email_verified_at=datetime.now(timezone.utc) if verified else None,
        password_hash="hash-lama", password_changed_at=None, updated_at=None,
        is_super=superadmin,
    )


@pytest.fixture(autouse=True)
def _patch(monkeypatch):
    monkeypatch.setattr(svc.tokens, "invalidate_tokens", AsyncMock())
    monkeypatch.setattr(svc, "is_superadmin", AsyncMock(side_effect=lambda u, db: u.is_super))


def _jalankan(target, actor, pw=PW, konf=None):
    db, bg = FakeDB(target), BackgroundTasks()
    target_id = target.id if target is not None else uuid.uuid4()
    hasil = asyncio.run(svc.admin_reset_password(target_id, pw, konf or pw, actor, db, bg))
    return hasil, db, bg


def test_reset_sukses_user_terverifikasi_kirim_email():
    target, actor = _user(verified=True), _user(superadmin=True)
    hasil, db, bg = _jalankan(target, actor)

    assert "berhasil direset" in hasil["message"]
    assert verify_password(PW, target.password_hash)
    assert target.password_changed_at is not None and target.updated_at is not None
    svc.tokens.invalidate_tokens.assert_awaited_once_with(db, target.id, PURPOSE_RESET_PASSWORD)
    assert db.commits == 1
    assert len(bg.tasks) == 1 and bg.tasks[0].func is svc.kirim_email_password_diubah
    assert bg.tasks[0].args == ("budi@contoh.co.id", "Budi")


def test_reset_user_belum_terverifikasi_tanpa_email():
    target, actor = _user(verified=False), _user(superadmin=True)
    _, db, bg = _jalankan(target, actor)

    assert verify_password(PW, target.password_hash) and db.commits == 1
    assert bg.tasks == []


def test_password_lemah_ditolak_sebelum_akses_db():
    db = FakeDB(_user())
    with pytest.raises(HTTPException) as e:
        asyncio.run(svc.admin_reset_password(uuid.uuid4(), "pendek", "pendek", _user(superadmin=True), db, BackgroundTasks()))
    assert e.value.status_code == 400 and db.get_calls == 0


def test_reset_akun_sendiri_ditolak():
    actor = _user(superadmin=True)
    db = FakeDB(actor)
    with pytest.raises(HTTPException) as e:
        asyncio.run(svc.admin_reset_password(actor.id, PW, PW, actor, db, BackgroundTasks()))
    assert e.value.status_code == 400 and db.commits == 0 and db.get_calls == 0


def test_user_tidak_ditemukan():
    with pytest.raises(HTTPException) as e:
        _jalankan(None, _user(superadmin=True))
    assert e.value.status_code == 404


def test_non_superadmin_tidak_boleh_reset_superadmin():
    target, actor = _user(superadmin=True), _user(superadmin=False)
    db = FakeDB(target)
    with pytest.raises(HTTPException) as e:
        asyncio.run(svc.admin_reset_password(target.id, PW, PW, actor, db, BackgroundTasks()))
    assert e.value.status_code == 403
    assert target.password_hash == "hash-lama" and db.commits == 0


def test_superadmin_boleh_reset_superadmin():
    target, actor = _user(superadmin=True), _user(superadmin=True)
    _, db, _ = _jalankan(target, actor)
    assert verify_password(PW, target.password_hash) and db.commits == 1