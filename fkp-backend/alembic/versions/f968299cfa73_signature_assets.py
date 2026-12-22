"""signature assets

ttd digital tahap 1: user_signature_assets, fkp_signatures, auth_attempt_limits

Revision ID: f968299cfa73
Revises: 5662b8ba280d
Create Date: 2026-11-27 11:10:12.588115

Semua nama constraint/index eksplisit. Partial unique index
uq_fkp_signatures_active_slot dibuat di upgrade dan dihapus di downgrade;
FK asset_id memakai ON DELETE RESTRICT.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
import sqlmodel


# revision identifiers, used by Alembic.
revision: str = 'f968299cfa73'
down_revision: Union[str, None] = '5662b8ba280d'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # ── auth_attempt_limits (generik, tanpa FK) ──────────────────────────────
    op.create_table(
        "auth_attempt_limits",
        sa.Column("key", sa.String(length=100), nullable=False),
        sa.Column("fail_count", sa.Integer(), server_default=sa.text("0"), nullable=False),
        sa.Column("window_started_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("locked_until", sa.DateTime(timezone=True), nullable=True),
        sa.PrimaryKeyConstraint("key", name="pk_auth_attempt_limits"),
    )

    # ── user_signature_assets ────────────────────────────────────────────────
    op.create_table(
        "user_signature_assets",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("nama_terang", sa.String(length=100), nullable=False),
        sa.Column("sumber", sa.String(length=20), nullable=False),
        sa.Column("file_path", sa.String(length=500), nullable=False),
        sa.Column("file_hash", sa.String(length=64), nullable=False),
        sa.Column("status", sa.String(length=20), nullable=False),
        sa.Column("created_by", sa.Uuid(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("deactivated_at", sa.DateTime(timezone=True), nullable=True),
        sa.PrimaryKeyConstraint("id", name="pk_user_signature_assets"),
        sa.ForeignKeyConstraint(
            ["user_id"], ["users.id"], name="fk_user_signature_assets_user_id_users"
        ),
        sa.ForeignKeyConstraint(
            ["created_by"], ["users.id"], name="fk_user_signature_assets_created_by_users"
        ),
    )
    op.create_index(
        "ix_user_signature_assets_user_id_status",
        "user_signature_assets",
        ["user_id", "status"],
        unique=False,
    )

    # ── fkp_signatures ───────────────────────────────────────────────────────
    op.create_table(
        "fkp_signatures",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("fkp_id", sa.Uuid(), nullable=False),
        sa.Column("slot", sa.String(length=20), nullable=False),
        sa.Column("signer_user_id", sa.Uuid(), nullable=False),
        sa.Column("signer_nama_terang", sa.String(length=100), nullable=False),
        sa.Column("signer_jabatan", sa.String(length=150), nullable=True),
        sa.Column("signer_instansi", sa.String(length=200), nullable=True),
        sa.Column("asset_id", sa.Uuid(), nullable=False),
        sa.Column("asset_hash", sa.String(length=64), nullable=False),
        sa.Column("content_hash", sa.String(length=64), nullable=False),
        sa.Column("verify_token", sa.String(length=64), nullable=False),
        sa.Column("signature_hmac", sa.String(length=64), nullable=False),
        sa.Column("signed_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("status", sa.String(length=20), nullable=False),
        sa.Column("superseded_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("ip_address", sa.String(length=45), nullable=True),
        sa.Column("user_agent", sa.String(length=255), nullable=True),
        sa.PrimaryKeyConstraint("id", name="pk_fkp_signatures"),
        sa.ForeignKeyConstraint(
            ["fkp_id"], ["fkp_complaints.id"], name="fk_fkp_signatures_fkp_id_fkp_complaints"
        ),
        sa.ForeignKeyConstraint(
            ["signer_user_id"], ["users.id"], name="fk_fkp_signatures_signer_user_id_users"
        ),
        sa.ForeignKeyConstraint(
            ["asset_id"],
            ["user_signature_assets.id"],
            name="fk_fkp_signatures_asset_id_user_signature_assets",
            ondelete="RESTRICT",
        ),
    )
    op.create_index("ix_fkp_signatures_fkp_id", "fkp_signatures", ["fkp_id"], unique=False)
    op.create_index(
        "uq_fkp_signatures_verify_token", "fkp_signatures", ["verify_token"], unique=True
    )
    op.create_index(
        "uq_fkp_signatures_active_slot",
        "fkp_signatures",
        ["fkp_id", "slot"],
        unique=True,
        postgresql_where=sa.text("status = 'active'"),
    )


def downgrade() -> None:
    # Urutan terbalik: fkp_signatures -> user_signature_assets -> auth_attempt_limits.
    op.drop_index(
        "uq_fkp_signatures_active_slot",
        table_name="fkp_signatures",
        postgresql_where=sa.text("status = 'active'"),
    )
    op.drop_index("uq_fkp_signatures_verify_token", table_name="fkp_signatures")
    op.drop_index("ix_fkp_signatures_fkp_id", table_name="fkp_signatures")
    op.drop_table("fkp_signatures")

    op.drop_index(
        "ix_user_signature_assets_user_id_status", table_name="user_signature_assets"
    )
    op.drop_table("user_signature_assets")

    op.drop_table("auth_attempt_limits")