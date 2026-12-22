import asyncio
import ssl
import uuid
from datetime import datetime, timezone
from types import SimpleNamespace

import pytest
from fastapi import HTTPException

from app.services import email_service
from app.services.auth_service import build_user_response, validate_password_baru


# ─── validate_password_baru ──────────────────────────────────────────────────

def test_password_valid():
    assert validate_password_baru("PasswordBaru123", "PasswordBaru123") is None


@pytest.mark.parametrize("baru,konf", [
    ("PasswordBaru123", "Beda12345"),     # konfirmasi tidak cocok
    ("pendek", "pendek"),                 # < 8 karakter
    ("a" * 73, "a" * 73),                 # > 72 byte
])
def test_password_ditolak(baru, konf):
    with pytest.raises(HTTPException) as e:
        validate_password_baru(baru, konf)
    assert e.value.status_code == 400


# ─── build_user_response ─────────────────────────────────────────────────────

def test_build_user_response_field_verifikasi():
    now = datetime.now(timezone.utc)
    user = SimpleNamespace(
        id=uuid.uuid4(), first_name="Budi", last_name=None, full_name="Budi",
        gender=None, avatar_path=None, email="budi@x.co.id", no_telepon=None,
        is_active=True, last_login=None, created_at=now, email_verified_at=now,
    )
    r = build_user_response(user, None, "baru@x.co.id")
    assert r.email_verified_at == now and r.pending_email == "baru@x.co.id"
    assert r.role is None


# ─── email_service ───────────────────────────────────────────────────────────

def test_template_dirender_dan_autoescape():
    html = email_service._render("verify_email.html", {
        "nama_penerima": "<b>Budi</b>", "link": "https://x.id/verify-email?token=abc",
        "expire_hours": 24, "is_change": False, "app_name": "FKP",
    })
    assert "https://x.id/verify-email?token=abc" in html
    assert "&lt;b&gt;Budi&lt;/b&gt;" in html          # autoescape aktif


@pytest.mark.parametrize("tpl,ctx", [
    ("reset_password.html", {"expire_minutes": 30, "link": "https://x.id/r?token=abc"}),
    ("password_changed.html", {}),
    ("email_change_notice.html", {"email_baru": "baru@x.co.id"}),
])
def test_template_lain_dirender(tpl, ctx):
    html = email_service._render(tpl, {"nama_penerima": "Budi", "app_name": "FKP", **ctx})
    assert "Budi" in html


def _capture_send(monkeypatch):
    captured = {}

    async def fake_send(msg, **kwargs):
        captured["msg"] = msg
        captured["kwargs"] = kwargs

    monkeypatch.setattr(email_service.aiosmtplib, "send", fake_send)
    return captured


def test_send_tls_diverifikasi_dan_from_fallback(monkeypatch):
    captured = _capture_send(monkeypatch)
    monkeypatch.setattr(email_service.settings, "SMTP_FROM_EMAIL", "")
    monkeypatch.setattr(email_service.settings, "SMTP_USERNAME", "noreply@x.co.id")

    asyncio.run(email_service._send("a@b.co.id", "Subjek", "<p>x</p>"))

    ctx = captured["kwargs"]["tls_context"]
    assert ctx.verify_mode == ssl.CERT_REQUIRED and ctx.check_hostname is True
    assert "<noreply@x.co.id>" in captured["msg"]["From"]


def test_subject_verifikasi_ganti_email(monkeypatch):
    captured = _capture_send(monkeypatch)
    asyncio.run(email_service.kirim_email_verifikasi(
        "baru@x.co.id", "Budi", "https://x.id/v?token=abc", 24, is_change=True))
    assert captured["msg"]["Subject"] == "[FKP] Konfirmasi Email Baru Anda"
    assert captured["msg"]["To"] == "baru@x.co.id"