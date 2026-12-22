import asyncio
import time
import uuid
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from fastapi import HTTPException
from fastapi.security import HTTPAuthorizationCredentials
from jose import jwt

from app.core import dependencies as deps
from app.core.config import settings

UID = uuid.uuid4()


class _Result:
    def __init__(self, user):
        self._user = user

    def scalar_one_or_none(self):
        return self._user


class FakeDB:
    def __init__(self, user):
        self._user = user

    async def execute(self, *args, **kwargs):
        return _Result(self._user)


def _user(password_changed_at=None):
    return SimpleNamespace(id=UID, is_active=True, password_changed_at=password_changed_at)


def _creds(token):
    return HTTPAuthorizationCredentials(scheme="Bearer", credentials=token)


def _token(iat_offset=None):
    """iat = sekarang + offset detik (negatif = terbit di masa lalu); None = tanpa claim iat."""
    now = int(time.time())
    claims = {"sub": str(UID), "role": "qc", "exp": now + 3600}
    if iat_offset is not None:
        claims["iat"] = now + iat_offset
    return jwt.encode(claims, settings.SECRET_KEY, algorithm=settings.ALGORITHM)


def _reset_60_detik_lalu():
    return datetime.now(timezone.utc) - timedelta(seconds=60)


def _via_current_user(token, user, mp):
    return asyncio.run(deps.get_current_user(_creds(token), FakeDB(user)))


def _via_require_roles(token, user, mp):
    return asyncio.run(deps.require_roles("qc")(_creds(token), FakeDB(user)))


def _via_require_permission(token, user, mp):
    mp.setattr("app.services.permission_service.require_permission", AsyncMock())
    return asyncio.run(deps.require_permission_dep("user.manage")(_creds(token), FakeDB(user)))


def _via_with_role(token, user, mp):
    return asyncio.run(deps.get_current_user_with_role(_creds(token), FakeDB(user)))


CALLERS = {
    "get_current_user": _via_current_user,
    "require_roles": _via_require_roles,
    "require_permission_dep": _via_require_permission,
    "get_current_user_with_role": _via_with_role,
}


@pytest.mark.parametrize("nama", CALLERS)
def test_token_lama_ditolak_setelah_reset(nama, monkeypatch):
    with pytest.raises(HTTPException) as e:
        CALLERS[nama](_token(-3600), _user(_reset_60_detik_lalu()), monkeypatch)
    assert e.value.status_code == 401
    assert "password telah diubah" in e.value.detail


@pytest.mark.parametrize("nama", CALLERS)
def test_token_baru_setelah_reset_diterima(nama, monkeypatch):
    hasil = CALLERS[nama](_token(0), _user(_reset_60_detik_lalu()), monkeypatch)
    assert hasil is not None


@pytest.mark.parametrize("nama", CALLERS)
def test_user_yang_belum_pernah_reset_tidak_terpengaruh(nama, monkeypatch):
    assert CALLERS[nama](_token(-3600), _user(None), monkeypatch) is not None


def test_token_tanpa_iat_ditolak_jika_user_pernah_reset(monkeypatch):
    with pytest.raises(HTTPException) as e:
        _via_current_user(_token(None), _user(_reset_60_detik_lalu()), monkeypatch)
    assert e.value.status_code == 401


def test_token_tanpa_iat_diterima_jika_user_belum_pernah_reset(monkeypatch):
    assert _via_current_user(_token(None), _user(None), monkeypatch) is not None

def _token_abs(iat: int) -> str:
    """Token dengan claim iat absolut (detik epoch), tidak bergantung pada pergantian detik."""
    claims = {"sub": str(UID), "role": "qc", "iat": iat, "exp": iat + 3600}
    return jwt.encode(claims, settings.SECRET_KEY, algorithm=settings.ALGORITHM)


@pytest.mark.parametrize("nama", CALLERS)
def test_token_di_detik_yang_sama_dengan_reset_ditolak(nama, monkeypatch):
    base = int(time.time()) - 10
    user = _user(datetime.fromtimestamp(base + 0.5, tz=timezone.utc))
    with pytest.raises(HTTPException) as e:
        CALLERS[nama](_token_abs(base), user, monkeypatch)
    assert e.value.status_code == 401


@pytest.mark.parametrize("nama", CALLERS)
def test_token_detik_berikutnya_setelah_reset_diterima(nama, monkeypatch):
    base = int(time.time()) - 10
    user = _user(datetime.fromtimestamp(base + 0.5, tz=timezone.utc))
    assert CALLERS[nama](_token_abs(base + 1), user, monkeypatch) is not None