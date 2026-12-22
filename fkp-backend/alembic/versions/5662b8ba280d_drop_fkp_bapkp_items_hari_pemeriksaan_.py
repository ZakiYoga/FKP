"""contract: drop tabel fkp_bapkp_items, kolom fkp_bapkp.hari_pemeriksaan dan sample_shipments.hasil_pemeriksaan

Revision ID: 5662b8ba280d
Revises: 015dd262e359
Create Date: 2026-11-12 18:50:59.084854

Tahap 2 (CONTRACT). Tanpa backfill: teks sample_shipments.hasil_pemeriksaan lama
sudah dihapus pemilik; data fkp_bapkp_items aman dibuang (dikonfirmasi pemilik).

GUARD: bila masih ada baris sample_shipments.hasil_pemeriksaan non-kosong,
migrasi GAGAL (mencegah kehilangan data diam-diam).

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '5662b8ba280d'
down_revision: Union[str, None] = '015dd262e359'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    n = bind.execute(
        sa.text(
            "SELECT COUNT(*) FROM sample_shipments "
            "WHERE hasil_pemeriksaan IS NOT NULL AND btrim(hasil_pemeriksaan) <> ''"
        )
    ).scalar()
    if n:
        raise RuntimeError(
            f"Migrasi dibatalkan: {n} baris sample_shipments.hasil_pemeriksaan masih berisi teks. "
            "Pindahkan/hapus datanya dulu (mis. ke fkp_investigasi_hasil_uji.temuan_lain) "
            "sebelum menjalankan migrasi ini."
        )

    op.drop_index('ix_fkp_bapkp_items_bapkp_id', table_name='fkp_bapkp_items')
    op.drop_index('ix_fkp_bapkp_items_fkp_item_id', table_name='fkp_bapkp_items')
    op.drop_table('fkp_bapkp_items')
    op.drop_column('fkp_bapkp', 'hari_pemeriksaan')
    op.drop_column('sample_shipments', 'hasil_pemeriksaan')


def downgrade() -> None:
    # Struktur dibuat ulang KOSONG (data lama tidak dipulihkan).
    op.add_column('sample_shipments', sa.Column('hasil_pemeriksaan', sa.VARCHAR(), autoincrement=False, nullable=True))
    op.add_column('fkp_bapkp', sa.Column('hari_pemeriksaan', sa.VARCHAR(), autoincrement=False, nullable=True))
    op.create_table('fkp_bapkp_items',
    sa.Column('id', sa.UUID(), autoincrement=False, nullable=False),
    sa.Column('bapkp_id', sa.UUID(), autoincrement=False, nullable=False),
    sa.Column('fkp_item_id', sa.UUID(), autoincrement=False, nullable=False),
    sa.Column('tanggal_kadaluarsa', sa.DATE(), autoincrement=False, nullable=True),
    sa.Column('umur_produk', sa.VARCHAR(), autoincrement=False, nullable=True),
    sa.Column('tanggal_dikirim', sa.DATE(), autoincrement=False, nullable=True),
    sa.Column('lama_di_gudang_spp', sa.VARCHAR(), autoincrement=False, nullable=True),
    sa.ForeignKeyConstraint(['bapkp_id'], ['fkp_bapkp.id'], name='fkp_bapkp_items_bapkp_id_fkey'),
    sa.ForeignKeyConstraint(['fkp_item_id'], ['fkp_items.id'], name='fkp_bapkp_items_fkp_item_id_fkey'),
    sa.PrimaryKeyConstraint('id', name='fkp_bapkp_items_pkey')
    )
    op.create_index('ix_fkp_bapkp_items_fkp_item_id', 'fkp_bapkp_items', ['fkp_item_id'], unique=False)
    op.create_index('ix_fkp_bapkp_items_bapkp_id', 'fkp_bapkp_items', ['bapkp_id'], unique=False)