import pytest
from pydantic import ValidationError

from app.core.config import Settings

BASE = dict(
    DATABASE_URL="postgresql+asyncpg://u:p@localhost/db",
    DATABASE_URL_SYNC="postgresql+psycopg2://u:p@localhost/db",
    SECRET_KEY="x" * 32,
    SUPERADMIN_EMAIL="a@b.co.id",
    SUPERADMIN_PASSWORD="password123",
    SUPERADMIN_NAMA="Admin",
    SIGNATURE_DIR="/tmp/fkp_signature_test",
)


def test_default_token_settings():
    s = Settings(_env_file=None, **BASE)
    assert s.VERIFY_EMAIL_TOKEN_EXPIRE_HOURS == 24
    assert s.RESET_PASSWORD_TOKEN_EXPIRE_MINUTES == 30
    assert s.AUTH_EMAIL_RESEND_COOLDOWN_SECONDS == 60


@pytest.mark.parametrize("url", ["http://localhost:5173", "http://127.0.0.1:5173"])
def test_production_menolak_localhost(url):
    with pytest.raises(ValidationError):
        Settings(_env_file=None, DEBUG=False, FRONTEND_BASE_URL=url, **BASE)


def test_production_url_valid():
    s = Settings(_env_file=None, DEBUG=False, FRONTEND_BASE_URL="https://fkp.saktipangan.co.id", **BASE)
    assert s.FRONTEND_BASE_URL.startswith("https://")


def test_debug_true_boleh_localhost():
    s = Settings(_env_file=None, DEBUG=True, FRONTEND_BASE_URL="http://localhost:5173", **BASE)
    assert s.DEBUG is True