import asyncio
import uuid
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from fastapi import BackgroundTasks

from app.schemas.outlet_register import OutletRegisterRequest
from app.services import outlet_register_service as svc


class _Result:
    def __init__(self, value=None, items=None):
        self._value, self._items = value, items or []

    def scalar_one_or_none(self):
        return self._value

    def scalars(self):
        return self

    def all(self):
        return self._items


class FakeSession:
    """Sesi palsu: execute() mengembalikan hasil berurutan sesuai urutan query di register_outlet."""

    def __init__(self, results):
        self._results = list(results)
        self.added, self.commits, self.rollbacks = [], 0, 0

    async def execute(self, *args, **kwargs):
        return self._results.pop(0)

    def add(self, obj):
        self.added.append(obj)

    async def flush(self):
        pass

    async def commit(self):
        self.commits += 1

    async def refresh(self, obj):
        pass

    async def rollback(self):
        self.rollbacks += 1


def _payload(email="  Toko.Baru@Contoh.CO.ID "):
    return OutletRegisterRequest(
        email=email, password="12345678", retype_password="12345678",
        nama_toko="Toko Baru", first_name="Budi", tipe_toko="grosir",
        no_hp="08123456789", distributor_id=uuid.uuid4(),
    )


def _session_sukses():
    return FakeSession([
        _Result(None),                                  # cek email: belum ada
        _Result(SimpleNamespace(status="aktif")),       # distributor aktif
        _Result(SimpleNamespace(id=uuid.uuid4())),      # role outlet
        _Result(items=[]),                              # _generate_kode_outlet
    ])


def test_schema_menormalisasi_email():
    assert _payload().email == "toko.baru@contoh.co.id"


def test_registrasi_simpan_email_lowercase_dan_jadwalkan_verifikasi(monkeypatch):
    mock = AsyncMock()
    monkeypatch.setattr(svc, "request_email_verification", mock)
    session, bg = _session_sukses(), BackgroundTasks()

    resp = asyncio.run(svc.register_outlet(_payload(), session, bg))

    user = next(o for o in session.added if o.__class__.__name__ == "User")
    outlet = next(o for o in session.added if o.__class__.__name__ == "Outlet")
    assert user.email == "toko.baru@contoh.co.id" and outlet.email == user.email
    assert resp.kode_outlet.startswith("OTL-") and resp.user_id == user.id
    mock.assert_awaited_once()
    args, kwargs = mock.await_args
    assert args[0] is user and args[2] is bg and kwargs == {"enforce_cooldown": False}


def test_kegagalan_email_tidak_menggagalkan_registrasi(monkeypatch, caplog):
    monkeypatch.setattr(
        svc, "request_email_verification", AsyncMock(side_effect=RuntimeError("smtp mati"))
    )
    session = _session_sukses()

    resp = asyncio.run(svc.register_outlet(_payload(), session, BackgroundTasks()))

    assert resp.outlet_id is not None and resp.user_id is not None
    assert session.rollbacks == 1
    assert "Gagal menjadwalkan email verifikasi" in caplog.text


def test_tanpa_background_tasks_tidak_kirim_verifikasi(monkeypatch):
    mock = AsyncMock()
    monkeypatch.setattr(svc, "request_email_verification", mock)
    asyncio.run(svc.register_outlet(_payload(), _session_sukses()))
    mock.assert_not_awaited()


def test_email_sudah_terdaftar_ditolak():
    session = FakeSession([_Result(object())])
    with pytest.raises(ValueError, match="Email sudah terdaftar"):
        asyncio.run(svc.register_outlet(_payload(), session, BackgroundTasks()))