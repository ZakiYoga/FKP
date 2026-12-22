"""Constraint DB tabel fkp_signatures / user_signature_assets (HARUS PostgreSQL)."""
import uuid
from datetime import datetime, timezone

import pytest
import pytest_asyncio
from sqlalchemy import delete, text
from sqlalchemy.exc import IntegrityError

from app.models.signature import (
    FkpSignature, SlotTtd, SLOT_PER_JALUR, StatusTtd, SumberAsetTtd, UserSignatureAsset,
)
from app.models.fkp import JalurFkp
from app.services import signature_asset_service as svc
from tests.conftest import b64, gambar_ttd, make_fkp, make_user, png_bytes

pytestmark = pytest.mark.asyncio


def ttd(fkp_id, user_id, asset_id, slot=SlotTtd.PENGAJU, status=StatusTtd.ACTIVE, token=None):
    return FkpSignature(
        fkp_id=fkp_id, slot=slot, signer_user_id=user_id, signer_nama_terang="Budi Santoso",
        asset_id=asset_id, asset_hash="a" * 64, content_hash="b" * 64,
        verify_token=token or uuid.uuid4().hex, signature_hmac="c" * 64,
        signed_at=datetime.now(timezone.utc), status=status,
    )


@pytest_asyncio.fixture
async def setup(db):
    user = await make_user(db)
    asset = await svc.create_asset(
        db, user, "Budi Santoso", b64(png_bytes(gambar_ttd())), SumberAsetTtd.MANUAL, user.id
    )
    fkp = await make_fkp(db, user.id)
    return {"user_id": user.id, "asset_id": asset.id, "fkp_id": fkp.id}


async def test_dua_ttd_active_pada_fkp_dan_slot_sama_gagal(db, setup):
    s = setup
    db.add(ttd(s["fkp_id"], s["user_id"], s["asset_id"]))
    await db.commit()
    db.add(ttd(s["fkp_id"], s["user_id"], s["asset_id"]))
    with pytest.raises(IntegrityError) as e:
        await db.commit()
    assert "uq_fkp_signatures_active_slot" in str(e.value)
    await db.rollback()


async def test_satu_superseded_dan_satu_active_berhasil(db, setup):
    s = setup
    db.add(ttd(s["fkp_id"], s["user_id"], s["asset_id"], status=StatusTtd.SUPERSEDED))
    db.add(ttd(s["fkp_id"], s["user_id"], s["asset_id"], status=StatusTtd.ACTIVE))
    await db.commit()


async def test_banyak_superseded_untuk_slot_sama_boleh(db, setup):
    s = setup
    for _ in range(3):
        db.add(ttd(s["fkp_id"], s["user_id"], s["asset_id"], status=StatusTtd.SUPERSEDED))
    db.add(ttd(s["fkp_id"], s["user_id"], s["asset_id"], status=StatusTtd.ACTIVE))
    await db.commit()


async def test_slot_berbeda_atau_fkp_berbeda_boleh_active_bersamaan(db, setup):
    s = setup
    fkp2 = await make_fkp(db, s["user_id"])
    db.add(ttd(s["fkp_id"], s["user_id"], s["asset_id"], slot=SlotTtd.PENGAJU))
    db.add(ttd(s["fkp_id"], s["user_id"], s["asset_id"], slot=SlotTtd.APSM))
    db.add(ttd(fkp2.id, s["user_id"], s["asset_id"], slot=SlotTtd.PENGAJU))
    await db.commit()


async def test_verify_token_harus_unik(db, setup):
    s = setup
    db.add(ttd(s["fkp_id"], s["user_id"], s["asset_id"], slot=SlotTtd.PENGAJU, token="token-sama"))
    await db.commit()
    db.add(ttd(s["fkp_id"], s["user_id"], s["asset_id"], slot=SlotTtd.APSM, token="token-sama"))
    with pytest.raises(IntegrityError) as e:
        await db.commit()
    assert "uq_fkp_signatures_verify_token" in str(e.value)
    await db.rollback()


async def test_menghapus_aset_yang_direferensikan_ttd_gagal_fk_restrict(db, setup):
    s = setup
    db.add(ttd(s["fkp_id"], s["user_id"], s["asset_id"]))
    await db.commit()

    with pytest.raises(IntegrityError) as e:
        await db.execute(delete(UserSignatureAsset).where(UserSignatureAsset.id == s["asset_id"]))
        await db.commit()
    assert "fkp_signatures" in str(e.value) or "foreign key" in str(e.value).lower()
    await db.rollback()

    ada = (await db.execute(
        text("select count(*) from user_signature_assets where id = :i"), {"i": s["asset_id"]}
    )).scalar_one()
    assert ada == 1


async def test_fk_asset_id_memakai_on_delete_restrict(db):
    hasil = (await db.execute(text("""
        select c.confdeltype::text from pg_constraint c
        join pg_class t on t.oid = c.conrelid
        join pg_attribute a on a.attrelid = t.oid and a.attnum = any(c.conkey)
        where t.relname = 'fkp_signatures' and c.contype = 'f' and a.attname = 'asset_id'
    """))).scalar_one()
    assert hasil == "r"  # 'r' = RESTRICT


async def test_partial_unique_index_ada_dengan_klausa_where(db):
    d = (await db.execute(text(
        "select indexdef from pg_indexes where indexname = 'uq_fkp_signatures_active_slot'"
    ))).scalar_one()
    assert "UNIQUE" in d and "(fkp_id, slot)" in d and "active" in d and "WHERE" in d


async def test_fkp_id_dan_asset_id_wajib_ada_fk(db, setup):
    s = setup
    db.add(ttd(uuid.uuid4(), s["user_id"], s["asset_id"]))   # fkp_id tidak ada
    with pytest.raises(IntegrityError):
        await db.commit()
    await db.rollback()


def test_konstanta_slot_dan_jalur():
    assert SlotTtd.URUTAN == ("pengaju", "apsm", "admin", "rsm", "direktur")
    assert set(SlotTtd.ALL) == set(SlotTtd.URUTAN)
    assert SLOT_PER_JALUR[JalurFkp.APPROVAL_RSM] == ["pengaju", "apsm", "admin", "rsm"]
    assert SLOT_PER_JALUR[JalurFkp.APPROVAL_DIREKTUR] == ["pengaju", "apsm", "admin", "rsm", "direktur"]
    assert JalurFkp.PCS not in SLOT_PER_JALUR  # jalur pcs: tanpa formulir, tanpa ttd
