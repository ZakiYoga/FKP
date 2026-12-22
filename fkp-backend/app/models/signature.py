"""
Model tanda tangan digital FKP (Tahap 1: struktur data saja).

- UserSignatureAsset : pasangan [gambar ttd + nama terang] milik satu akun, dipakai
                       ulang di banyak FKP. File TIDAK PERNAH dihapus/ditimpa; aset
                       hanya dinonaktifkan (PDF lama dirender ulang dari file ini).
- FkpSignature       : satu penandatanganan pada satu slot FKP (logika di Tahap 2).

Tidak ada Relationship ke User/FkpComplaint (model lama tidak diubah); pakai query
eksplisit. Tiap kolom timestamp memakai objek Column sendiri-sendiri.
"""
import uuid
from datetime import datetime, timezone
from typing import Optional

from sqlalchemy import Column, DateTime, ForeignKey, Index, Uuid, text
from sqlmodel import Field, SQLModel

from app.models.fkp import JalurFkp


class SlotTtd:
    """Slot penandatangan pada formulir FKP."""
    PENGAJU = "pengaju"
    APSM = "apsm"
    ADMIN = "admin"
    RSM = "rsm"
    DIREKTUR = "direktur"
    ALL = [PENGAJU, APSM, ADMIN, RSM, DIREKTUR]
    URUTAN = (PENGAJU, APSM, ADMIN, RSM, DIREKTUR)


# Jalur PCS tidak ada: tanpa formulir, jadi tanpa ttd.
SLOT_PER_JALUR = {
    JalurFkp.APPROVAL_RSM: [SlotTtd.PENGAJU, SlotTtd.APSM, SlotTtd.ADMIN, SlotTtd.RSM],
    JalurFkp.APPROVAL_DIREKTUR: [
        SlotTtd.PENGAJU, SlotTtd.APSM, SlotTtd.ADMIN, SlotTtd.RSM, SlotTtd.DIREKTUR,
    ],
}


class SumberAsetTtd:
    """Asal aset ttd. DEFAULT = diunggah admin untuk user lain (logika menyusul)."""
    DEFAULT = "default"
    MANUAL = "manual"
    ALL = [DEFAULT, MANUAL]


class StatusAsetTtd:
    """PENDING dipakai nanti untuk alur approval aset RSM/Direktur (logika menyusul)."""
    PENDING = "pending"
    ACTIVE = "active"
    INACTIVE = "inactive"
    ALL = [PENDING, ACTIVE, INACTIVE]


class StatusTtd:
    ACTIVE = "active"
    SUPERSEDED = "superseded"
    ALL = [ACTIVE, SUPERSEDED]


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


class UserSignatureAsset(SQLModel, table=True):
    """
    Aset ttd = pasangan [gambar + nama terang]. Maksimal 5 aktif per akun.

    file_path: path RELATIF terhadap SIGNATURE_DIR, bentuk "{user_id}/{asset_id}.png".
    file_hash: sha256 hex dari bytes PNG yang tersimpan (diverifikasi tiap dibaca).
    """
    __tablename__ = "user_signature_assets"
    __table_args__ = (
        Index("ix_user_signature_assets_user_id_status", "user_id", "status"),
    )

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    user_id: uuid.UUID = Field(foreign_key="users.id")
    nama_terang: str = Field(max_length=100)
    sumber: str = Field(max_length=20)
    file_path: str = Field(max_length=500)
    file_hash: str = Field(max_length=64)
    status: str = Field(default=StatusAsetTtd.ACTIVE, max_length=20)
    created_by: uuid.UUID = Field(foreign_key="users.id")
    created_at: datetime = Field(
        default_factory=_utcnow,
        sa_column=Column(DateTime(timezone=True), nullable=False),
    )
    deactivated_at: Optional[datetime] = Field(
        default=None,
        sa_column=Column(DateTime(timezone=True), nullable=True),
    )


class FkpSignature(SQLModel, table=True):
    """
    Satu penandatanganan FKP (HANYA struktur di Tahap 1; pengisiannya Tahap 2).

    signer_jabatan : snapshot label jabatan approver (mis. "APSM", "Admin HO").
    signer_instansi: snapshot satu baris instansi pengaju (mis. "Outlet X",
                     "Distributor Y", "SC/SPV"). Keduanya nullable, tidak saling menggantikan.
    asset_id memakai ON DELETE RESTRICT: aset yang sudah dipakai tidak bisa dihapus.
    """
    __tablename__ = "fkp_signatures"
    __table_args__ = (
        Index("ix_fkp_signatures_fkp_id", "fkp_id"),
        Index("uq_fkp_signatures_verify_token", "verify_token", unique=True),
        Index(
            "uq_fkp_signatures_active_slot",
            "fkp_id", "slot",
            unique=True,
            postgresql_where=text("status = 'active'"),
        ),
    )

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    fkp_id: uuid.UUID = Field(foreign_key="fkp_complaints.id")
    slot: str = Field(max_length=20)
    signer_user_id: uuid.UUID = Field(foreign_key="users.id")
    signer_nama_terang: str = Field(max_length=100)
    signer_jabatan: Optional[str] = Field(default=None, max_length=150)
    signer_instansi: Optional[str] = Field(default=None, max_length=200)
    asset_id: uuid.UUID = Field(
        sa_column=Column(
            Uuid,
            ForeignKey("user_signature_assets.id", ondelete="RESTRICT"),
            nullable=False,
        )
    )
    asset_hash: str = Field(max_length=64)
    content_hash: str = Field(max_length=64)
    verify_token: str = Field(max_length=64)
    signature_hmac: str = Field(max_length=64)
    signed_at: datetime = Field(
        default_factory=_utcnow,
        sa_column=Column(DateTime(timezone=True), nullable=False),
    )
    status: str = Field(default=StatusTtd.ACTIVE, max_length=20)
    superseded_at: Optional[datetime] = Field(
        default=None,
        sa_column=Column(DateTime(timezone=True), nullable=True),
    )
    ip_address: Optional[str] = Field(default=None, max_length=45)
    user_agent: Optional[str] = Field(default=None, max_length=255)
