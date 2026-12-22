from datetime import datetime, timedelta, timezone

import pytest
from jose import jwt
from pydantic import ValidationError

from app.core.config import settings
from app.core.security import (
    create_access_token,
    decode_access_token,
    generate_urlsafe_token,
    hash_token,
    normalize_email,
)
from app.schemas.auth import LoginRequest, ResetPasswordRequest, UserResponse
from app.schemas.user import UserCreate


def test_normalize_email():
    assert normalize_email("  Budi@SaktiPangan.co.id ") == "budi@saktipangan.co.id"


def test_token_acak_dan_hash():
    a, b = generate_urlsafe_token(), generate_urlsafe_token()
    assert a != b and len(a) >= 40
    assert hash_token(a) == hash_token(a)
    assert len(hash_token(a)) == 64 and hash_token(a) != hash_token(b)


def test_jwt_memuat_iat():
    payload = decode_access_token(create_access_token({"sub": "1", "role": "qc"}))
    assert payload["sub"] == "1"
    assert isinstance(payload["iat"], int) and payload["iat"] <= payload["exp"]


def test_jwt_lama_tanpa_iat_tetap_terdecode():
    lama = jwt.encode(
        {"sub": "1", "exp": datetime.now(timezone.utc) + timedelta(minutes=5)},
        settings.SECRET_KEY,
        algorithm=settings.ALGORITHM,
    )
    payload = decode_access_token(lama)
    assert payload is not None and "iat" not in payload


def test_login_request_normalisasi_email():
    r = LoginRequest(email="  Budi@SaktiPangan.CO.ID ", password="x")
    assert r.email == "budi@saktipangan.co.id"
    with pytest.raises(ValidationError):
        LoginRequest(email="bukan-email", password="x")


def test_user_create_normalisasi_email():
    u = UserCreate(
        role_id="00000000-0000-0000-0000-000000000001",
        first_name="Budi",
        email="Budi@SaktiPangan.co.id",
        password="12345678",
    )
    assert u.email == "budi@saktipangan.co.id"


def test_reset_password_token_terlalu_pendek_ditolak():
    with pytest.raises(ValidationError):
        ResetPasswordRequest(token="pendek", password_baru="a", password_baru_konfirmasi="a")


def test_user_response_field_baru_default_none():
    r = UserResponse(
        id="00000000-0000-0000-0000-000000000001",
        first_name="Budi",
        full_name="Budi",
        email="budi@saktipangan.co.id",
        no_telepon=None,
        is_active=True,
        last_login=None,
        created_at=datetime.now(timezone.utc),
    )
    assert r.email_verified_at is None and r.pending_email is None