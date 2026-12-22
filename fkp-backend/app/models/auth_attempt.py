from datetime import datetime, timezone
from typing import Optional

from sqlalchemy import Column, DateTime, Integer, String, text
from sqlmodel import Field, SQLModel


class AuthAttemptLimit(SQLModel, table=True):
    """
    Penghitung percobaan gagal yang GENERIK dan dibagi antar worker (disimpan di DB).
    Tidak dikaitkan ke fitur tertentu: key bebas, mis. "confirm_pw:{user_id}",
    nanti bisa "login:{email}" atau "verify:{ip}".

    Diubah HANYA lewat app.services.attempt_limiter_service (upsert atomik di SQL).
    """
    __tablename__ = "auth_attempt_limits"

    key: str = Field(
        sa_column=Column(String(100), primary_key=True, nullable=False)
    )
    fail_count: int = Field(
        default=0,
        sa_column=Column(Integer, nullable=False, server_default=text("0")),
    )
    window_started_at: datetime = Field(
        default_factory=lambda: datetime.now(timezone.utc),
        sa_column=Column(DateTime(timezone=True), nullable=False),
    )
    locked_until: Optional[datetime] = Field(
        default=None,
        sa_column=Column(DateTime(timezone=True), nullable=True),
    )
