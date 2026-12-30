"""add stok_ton to production investigation

Revision ID: 77566674ee75
Revises: 5929e924b015
Create Date: 2026-12-30 08:42:05.642147

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
import sqlmodel


# revision identifiers, used by Alembic.
revision: str = '77566674ee75'
down_revision: Union[str, None] = '5929e924b015'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "fkp_investigasi_produksi",
        sa.Column("stok_ton", sa.Numeric(12, 3), nullable=True),
    )
    op.create_check_constraint(
        "ck_fkp_inv_produksi_stok_ton",
        "fkp_investigasi_produksi",
        "stok_ton IS NULL OR stok_ton >= 0",
    )


def downgrade() -> None:
    op.drop_constraint(
        "ck_fkp_inv_produksi_stok_ton", "fkp_investigasi_produksi", type_="check"
    )
    op.drop_column("fkp_investigasi_produksi", "stok_ton")
