import uuid

import pytest
from fastapi import HTTPException
from pydantic import ValidationError

from app.schemas.outlet_register import OutletRegisterRequest
from app.schemas.user import UserCreate
from app.services.auth_service import validate_password_baru

EMOJI = "\U0001F600"    # 4 byte UTF-8
E_AKUT = "\u00e9"       # 2 byte UTF-8

# (password, valid?) — selaras dengan src/lib/password.ts di frontend
# Aturan: minimal 8 KARAKTER, maksimal 72 BYTE UTF-8.
KASUS = [
    ("a" * 8, True),
    ("a" * 7, False),
    ("a" * 72, True),
    ("a" * 73, False),

    (EMOJI * 2, False),   # 2 karakter (< 8), meski 8 byte
    (EMOJI * 8, True),    # 8 karakter, 32 byte
    (EMOJI * 1, False),   # 1 karakter, 4 byte
    (EMOJI * 18, True),   # 18 karakter, 72 byte
    (EMOJI * 19, False),  # 76 byte (> 72)

    (E_AKUT * 4, False),  # 4 karakter (< 8), meski 8 byte
    (E_AKUT * 8, True),   # 8 karakter, 16 byte
    (E_AKUT * 3, False),  # 3 karakter, 6 byte
    (E_AKUT * 36, True),  # 36 karakter, 72 byte
    (E_AKUT * 37, False), # 74 byte (> 72)
]


def _outlet(password: str) -> OutletRegisterRequest:
    return OutletRegisterRequest(
        email="toko@contoh.co.id", password=password, retype_password=password,
        nama_toko="Toko", first_name="Budi", tipe_toko="grosir",
        no_hp="08123456789", distributor_id=uuid.uuid4(),
    )


def _user_create(password: str) -> UserCreate:
    return UserCreate(
        role_id=uuid.uuid4(), first_name="Budi",
        email="budi@contoh.co.id", password=password,
    )


@pytest.mark.parametrize("password,valid", KASUS)
def test_validate_password_baru(password, valid):
    if valid:
        assert validate_password_baru(password, password) is None
    else:
        with pytest.raises(HTTPException) as e:
            validate_password_baru(password, password)
        assert e.value.status_code == 400


@pytest.mark.parametrize("password,valid", KASUS)
def test_outlet_register_request(password, valid):
    if valid:
        assert _outlet(password).password == password
    else:
        with pytest.raises(ValidationError):
            _outlet(password)


@pytest.mark.parametrize("password,valid", KASUS)
def test_user_create(password, valid):
    if valid:
        assert _user_create(password).password == password
    else:
        with pytest.raises(ValidationError):
            _user_create(password)