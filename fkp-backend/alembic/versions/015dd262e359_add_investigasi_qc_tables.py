"""add investigasi qc tables

Revision ID: 015dd262e359
Revises: f18a6f2f290c
Create Date: 2026-11-09 13:11:42.768203

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '015dd262e359'
down_revision: Union[str, None] = 'f18a6f2f290c'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # ── 1. fkp_investigasi_qc ────────────────────────────────────────────
    op.create_table(
        'fkp_investigasi_qc',
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.Column('fkp_id', sa.Uuid(), nullable=False),
        sa.Column('tanggal_investigasi', sa.Date(), nullable=True),
        sa.Column('catatan_umum', sa.Text(), nullable=True),
        sa.Column('dibuat_oleh', sa.Uuid(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(['fkp_id'], ['fkp_complaints.id'],
                                name='fk_fkp_investigasi_qc_fkp_id'),
        sa.ForeignKeyConstraint(['dibuat_oleh'], ['users.id'],
                                name='fk_fkp_investigasi_qc_dibuat_oleh'),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index(op.f('ix_fkp_investigasi_qc_fkp_id'), 'fkp_investigasi_qc',
                    ['fkp_id'], unique=True)
    op.create_index(op.f('ix_fkp_investigasi_qc_dibuat_oleh'), 'fkp_investigasi_qc',
                    ['dibuat_oleh'], unique=False)

    # ── 2. fkp_investigasi_qc_items ──────────────────────────────────────
    op.create_table(
        'fkp_investigasi_qc_items',
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.Column('investigasi_id', sa.Uuid(), nullable=False),
        sa.Column('fkp_item_id', sa.Uuid(), nullable=False),
        sa.ForeignKeyConstraint(['investigasi_id'], ['fkp_investigasi_qc.id'],
                                name='fk_fkp_investigasi_qc_items_investigasi_id'),
        sa.ForeignKeyConstraint(['fkp_item_id'], ['fkp_items.id'],
                                name='fk_fkp_investigasi_qc_items_fkp_item_id'),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index(op.f('ix_fkp_investigasi_qc_items_investigasi_id'),
                    'fkp_investigasi_qc_items', ['investigasi_id'], unique=False)
    op.create_index(op.f('ix_fkp_investigasi_qc_items_fkp_item_id'),
                    'fkp_investigasi_qc_items', ['fkp_item_id'], unique=True)

    # ── 3. fkp_investigasi_hasil_uji ─────────────────────────────────────
    op.create_table(
        'fkp_investigasi_hasil_uji',
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.Column('item_id', sa.Uuid(), nullable=False),
        sa.Column('kondisi_fisik', sa.Text(), nullable=True),
        sa.Column('aroma', sa.String(length=255), nullable=True),
        sa.Column('warna', sa.String(length=255), nullable=True),
        sa.Column('tekstur', sa.String(length=255), nullable=True),
        sa.Column('kadar_air_awal', sa.Numeric(precision=5, scale=2), nullable=True),
        sa.Column('kadar_air_investigasi', sa.Numeric(precision=5, scale=2), nullable=True),
        sa.Column('temuan_lain', sa.Text(), nullable=True),
        sa.CheckConstraint(
            'kadar_air_awal IS NULL OR (kadar_air_awal >= 0 AND kadar_air_awal <= 100)',
            name='ck_fkp_inv_hasil_uji_kadar_air_awal'),
        sa.CheckConstraint(
            'kadar_air_investigasi IS NULL '
            'OR (kadar_air_investigasi >= 0 AND kadar_air_investigasi <= 100)',
            name='ck_fkp_inv_hasil_uji_kadar_air_investigasi'),
        sa.ForeignKeyConstraint(['item_id'], ['fkp_investigasi_qc_items.id'],
                                name='fk_fkp_investigasi_hasil_uji_item_id'),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index(op.f('ix_fkp_investigasi_hasil_uji_item_id'),
                    'fkp_investigasi_hasil_uji', ['item_id'], unique=True)

    # ── 4. fkp_investigasi_kiriman ───────────────────────────────────────
    op.create_table(
        'fkp_investigasi_kiriman',
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.Column('item_id', sa.Uuid(), nullable=False),
        sa.Column('tanggal_kirim', sa.Date(), nullable=True),
        sa.Column('distributor_id', sa.Uuid(), nullable=True),
        sa.Column('armada', sa.String(length=100), nullable=True),
        sa.Column('nomor_kendaraan', sa.String(length=20), nullable=True),
        sa.Column('kondisi_armada', sa.Text(), nullable=True),
        sa.Column('jumlah', sa.Integer(), nullable=True),
        sa.Column('satuan', sa.String(length=20), nullable=True),
        sa.Column('kondisi_loading', sa.Text(), nullable=True),
        sa.ForeignKeyConstraint(['item_id'], ['fkp_investigasi_qc_items.id'],
                                name='fk_fkp_investigasi_kiriman_item_id'),
        sa.ForeignKeyConstraint(['distributor_id'], ['distributors.id'],
                                name='fk_fkp_investigasi_kiriman_distributor_id'),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index(op.f('ix_fkp_investigasi_kiriman_item_id'),
                    'fkp_investigasi_kiriman', ['item_id'], unique=True)
    op.create_index(op.f('ix_fkp_investigasi_kiriman_distributor_id'),
                    'fkp_investigasi_kiriman', ['distributor_id'], unique=False)

    # ── 5. fkp_investigasi_kiriman_baris ─────────────────────────────────
    op.create_table(
        'fkp_investigasi_kiriman_baris',
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.Column('kiriman_id', sa.Uuid(), nullable=False),
        sa.Column('tanggal_kirim', sa.Date(), nullable=False),
        sa.Column('distributor_id', sa.Uuid(), nullable=False),
        sa.Column('jumlah', sa.Integer(), nullable=False),
        sa.Column('satuan', sa.String(length=20), nullable=False),
        sa.CheckConstraint('jumlah > 0', name='ck_fkp_inv_kiriman_baris_jumlah_positif'),
        sa.ForeignKeyConstraint(['kiriman_id'], ['fkp_investigasi_kiriman.id'],
                                name='fk_fkp_investigasi_kiriman_baris_kiriman_id'),
        sa.ForeignKeyConstraint(['distributor_id'], ['distributors.id'],
                                name='fk_fkp_investigasi_kiriman_baris_distributor_id'),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index(op.f('ix_fkp_investigasi_kiriman_baris_kiriman_id'),
                    'fkp_investigasi_kiriman_baris', ['kiriman_id'], unique=False)
    op.create_index(op.f('ix_fkp_investigasi_kiriman_baris_distributor_id'),
                    'fkp_investigasi_kiriman_baris', ['distributor_id'], unique=False)

    # ── 6. fkp_investigasi_produksi ──────────────────────────────────────
    op.create_table(
        'fkp_investigasi_produksi',
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.Column('item_id', sa.Uuid(), nullable=False),
        sa.Column('nama_karu', sa.String(length=150), nullable=True),
        sa.Column('nama_qc', sa.String(length=150), nullable=True),
        sa.Column('jumlah_produksi', sa.Integer(), nullable=True),
        sa.Column('satuan_produksi', sa.String(length=20), nullable=True),
        sa.Column('tanggal_produksi', sa.Date(), nullable=True),
        sa.Column('shift', sa.String(length=50), nullable=True),
        sa.Column('kadar_air', sa.Numeric(precision=5, scale=2), nullable=True),
        sa.Column('bulky', sa.Numeric(precision=10, scale=3), nullable=True),
        sa.Column('umur_tepung_terigu', sa.String(length=50), nullable=True),
        sa.Column('trouble_proses', sa.Text(), nullable=True),
        sa.Column('catatan', sa.Text(), nullable=True),
        sa.Column('stok_saat_ini', sa.Integer(), nullable=True),
        sa.Column('satuan_stok', sa.String(length=20), nullable=True),
        sa.CheckConstraint('kadar_air IS NULL OR (kadar_air >= 0 AND kadar_air <= 100)',
                           name='ck_fkp_inv_produksi_kadar_air'),
        sa.ForeignKeyConstraint(['item_id'], ['fkp_investigasi_qc_items.id'],
                                name='fk_fkp_investigasi_produksi_item_id'),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index(op.f('ix_fkp_investigasi_produksi_item_id'),
                    'fkp_investigasi_produksi', ['item_id'], unique=True)

    # ── 7. Kolom baru di tabel lama (nullable) ───────────────────────────
    op.add_column('fkp_bapkp',
                  sa.Column('sumber_ketidaksesuaian', sa.String(length=20), nullable=True))

    op.add_column('sample_shipments', sa.Column('hasil_uji_id', sa.Uuid(), nullable=True))
    op.create_index(op.f('ix_sample_shipments_hasil_uji_id'), 'sample_shipments',
                    ['hasil_uji_id'], unique=False)
    op.create_foreign_key('fk_sample_shipments_hasil_uji_id', 'sample_shipments',
                          'fkp_investigasi_hasil_uji', ['hasil_uji_id'], ['id'])


def downgrade() -> None:
    # Kebalikan persis dari upgrade(), urutan terbalik.

    # ── 7. Kolom baru di tabel lama ──────────────────────────────────────
    op.drop_constraint('fk_sample_shipments_hasil_uji_id', 'sample_shipments',
                       type_='foreignkey')
    op.drop_index(op.f('ix_sample_shipments_hasil_uji_id'), table_name='sample_shipments')
    op.drop_column('sample_shipments', 'hasil_uji_id')

    op.drop_column('fkp_bapkp', 'sumber_ketidaksesuaian')

    # ── 6. fkp_investigasi_produksi ──────────────────────────────────────
    op.drop_index(op.f('ix_fkp_investigasi_produksi_item_id'),
                  table_name='fkp_investigasi_produksi')
    op.drop_table('fkp_investigasi_produksi')

    # ── 5. fkp_investigasi_kiriman_baris ─────────────────────────────────
    op.drop_index(op.f('ix_fkp_investigasi_kiriman_baris_distributor_id'),
                  table_name='fkp_investigasi_kiriman_baris')
    op.drop_index(op.f('ix_fkp_investigasi_kiriman_baris_kiriman_id'),
                  table_name='fkp_investigasi_kiriman_baris')
    op.drop_table('fkp_investigasi_kiriman_baris')

    # ── 4. fkp_investigasi_kiriman ───────────────────────────────────────
    op.drop_index(op.f('ix_fkp_investigasi_kiriman_distributor_id'),
                  table_name='fkp_investigasi_kiriman')
    op.drop_index(op.f('ix_fkp_investigasi_kiriman_item_id'),
                  table_name='fkp_investigasi_kiriman')
    op.drop_table('fkp_investigasi_kiriman')

    # ── 3. fkp_investigasi_hasil_uji ─────────────────────────────────────
    op.drop_index(op.f('ix_fkp_investigasi_hasil_uji_item_id'),
                  table_name='fkp_investigasi_hasil_uji')
    op.drop_table('fkp_investigasi_hasil_uji')

    # ── 2. fkp_investigasi_qc_items ──────────────────────────────────────
    op.drop_index(op.f('ix_fkp_investigasi_qc_items_fkp_item_id'),
                  table_name='fkp_investigasi_qc_items')
    op.drop_index(op.f('ix_fkp_investigasi_qc_items_investigasi_id'),
                  table_name='fkp_investigasi_qc_items')
    op.drop_table('fkp_investigasi_qc_items')

    # ── 1. fkp_investigasi_qc ────────────────────────────────────────────
    op.drop_index(op.f('ix_fkp_investigasi_qc_dibuat_oleh'), table_name='fkp_investigasi_qc')
    op.drop_index(op.f('ix_fkp_investigasi_qc_fkp_id'), table_name='fkp_investigasi_qc')
    op.drop_table('fkp_investigasi_qc')