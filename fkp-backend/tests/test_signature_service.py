"""signature_service (Tahap 2): hash, HMAC, penandatanganan, supersede, verifikasi. PostgreSQL."""
import asyncio
import uuid

import pytest
from fastapi import HTTPException
from sqlalchemy import update
from sqlmodel import select

from app.core.config import settings
from app.models.fkp import FkpComplaint, FkpStatus, JalurFkp
from app.models.signature import FkpSignature, SlotTtd, StatusTtd, SLOT_PER_JALUR
from app.services import signature_asset_service as asset_svc
from app.services import signature_service as svc
from app.services.signature_service import TtdInput
from tests.conftest import (
    buat_aset, make_fkp, make_item, make_outlet, make_produk, make_user, make_user_role,
)

pytestmark = pytest.mark.asyncio


async def fkp_dengan_item(db, pengaju=None, n=2, qty=3):
    pengaju = pengaju or await make_user(db)
    fkp = await make_fkp(db, pengaju.id)
    produk = await make_produk(db)
    items = [await make_item(db, fkp.id, produk, qty=qty, kemasan="zak") for _ in range(n)]
    return fkp, items, pengaju


async def ttd_untuk(db, user, nama="Budi Santoso", **kw):
    a = await buat_aset(db, user, nama)
    return TtdInput(asset_id=a.id, **kw), a


async def semua_ttd(db, fkp_id):
    return list((await db.execute(select(FkpSignature).where(FkpSignature.fkp_id == fkp_id)
                                  .order_by(FkpSignature.signed_at))).scalars().all())


# ─── content_hash ────────────────────────────────────────────────────────────

async def test_content_hash_stabil_dan_sha256_hex(db):
    fkp, _, _ = await fkp_dengan_item(db)
    h1 = await svc.hitung_content_hash(db, fkp.id)
    h2 = await svc.hitung_content_hash(db, fkp.id)
    assert h1 == h2 and len(h1) == 64 and int(h1, 16) >= 0


async def test_content_hash_berbeda_antar_fkp(db):
    f1, _, _ = await fkp_dengan_item(db)
    f2, _, _ = await fkp_dengan_item(db)
    assert await svc.hitung_content_hash(db, f1.id) != await svc.hitung_content_hash(db, f2.id)


async def test_content_hash_berubah_bila_data_pengajuan_berubah(db):
    fkp, items, _ = await fkp_dengan_item(db)
    awal = await svc.hitung_content_hash(db, fkp.id)

    perubahan = [
        lambda: setattr(items[0], "qty", 99),
        lambda: setattr(items[0], "deskripsi_keluhan", "diubah"),
        lambda: setattr(items[0], "jenis_kemasan", "ball"),
        lambda: setattr(items[0], "batch_number", "B-1"),
        lambda: setattr(fkp, "catatan_distributor", "catatan baru"),
        lambda: setattr(fkp, "lokasi_pembelian", "Pasar Johar"),
    ]
    for ubah in perubahan:
        ubah()
        db.add_all([fkp, *items])
        await db.commit()
        baru = await svc.hitung_content_hash(db, fkp.id)
        assert baru != awal, "hash harus berubah"
        awal = baru


async def test_content_hash_berubah_bila_item_ditambah_atau_dihapus(db):
    fkp, items, _ = await fkp_dengan_item(db)
    awal = await svc.hitung_content_hash(db, fkp.id)
    produk = await make_produk(db)
    tambahan = await make_item(db, fkp.id, produk, qty=1, kemasan="zak")
    assert await svc.hitung_content_hash(db, fkp.id) != awal
    await db.delete(tambahan)
    await db.commit()
    assert await svc.hitung_content_hash(db, fkp.id) == awal


async def test_content_hash_tidak_berubah_oleh_data_pasca_approval_kendala_1(db):
    """qty_disetujui, persentase QC/APSM, rekomendasi, catatan reviewer, status: bukan data pengajuan."""
    fkp, items, _ = await fkp_dengan_item(db)
    awal = await svc.hitung_content_hash(db, fkp.id)

    it = items[0]
    it.qty_disetujui = 1
    it.persentase_disetujui_qc = 50
    it.persentase_disetujui_apsm = 70
    it.persentase_disetujui_admin_ho = 60
    it.rekomendasi_penanganan_apsm = "tukar"
    it.catatan_apsm = "ok"
    it.catatan_admin_ho = "ok"
    it.catatan_qc = "qc"
    it.status_item = "diterima"
    fkp.catatan_apsm = "a"
    fkp.catatan_admin = "b"
    fkp.catatan_qc = "c"
    fkp.catatan_rsm_resolusi = "d"
    fkp.status = FkpStatus.RSM_APPROVAL_FINAL
    fkp.jalur = JalurFkp.APPROVAL_RSM
    fkp.handled_by = fkp.submitted_by
    db.add_all([fkp, it])
    await db.commit()

    assert await svc.hitung_content_hash(db, fkp.id) == awal


async def test_content_hash_membaca_perubahan_belum_commit_di_transaksi_sama(db):
    """submit_fkp mengisi jenis_kemasan lalu menandatangani sebelum commit: harus ikut terbaca."""
    fkp, items, _ = await fkp_dengan_item(db)
    awal = await svc.hitung_content_hash(db, fkp.id)
    items[0].jenis_kemasan = "karton"
    db.add(items[0])                      # belum commit
    assert await svc.hitung_content_hash(db, fkp.id) != awal
    await db.rollback()


async def test_content_hash_fkp_tidak_ada_404(db):
    with pytest.raises(HTTPException) as e:
        await svc.hitung_content_hash(db, uuid.uuid4())
    assert e.value.status_code == 404


# ─── HMAC ────────────────────────────────────────────────────────────────────

async def buat_sig_manual(db, fkp, user, asset, slot=SlotTtd.PENGAJU):
    ttd = TtdInput(asset_id=asset.id)
    return await svc.tanda_tangani_slot(db, fkp, slot, user, ttd, kode_role="outlet")


async def test_hmac_terisi_deterministik_dan_hex64(db):
    fkp, _, user = await fkp_dengan_item(db)
    ttd, _ = await ttd_untuk(db, user)
    sig = await svc.tanda_tangani_slot(db, fkp, SlotTtd.PENGAJU, user, ttd, kode_role="outlet")
    await db.commit()
    assert len(sig.signature_hmac) == 64 and sig.signature_hmac == svc.hitung_hmac(sig)
    assert svc.hitung_hmac(sig) == svc.hitung_hmac(sig)


async def test_hmac_berubah_bila_salah_satu_field_berubah(db):
    fkp, _, user = await fkp_dengan_item(db)
    ttd, _ = await ttd_untuk(db, user)
    sig = await svc.tanda_tangani_slot(db, fkp, SlotTtd.PENGAJU, user, ttd, kode_role="outlet")
    await db.commit()
    asli = svc.hitung_hmac(sig)

    from datetime import timedelta
    for field, nilai in [
        ("signer_nama_terang", "Orang Lain"), ("signer_jabatan", "Direktur"),
        ("signer_instansi", "Outlet Palsu"), ("content_hash", "0" * 64),
        ("asset_hash", "1" * 64), ("verify_token", "token-lain"),
        ("signer_user_id", uuid.uuid4()), ("asset_id", uuid.uuid4()),
        ("slot", SlotTtd.DIREKTUR), ("fkp_id", uuid.uuid4()),
        ("signed_at", sig.signed_at + timedelta(seconds=1)),
    ]:
        lama = getattr(sig, field)
        setattr(sig, field, nilai)
        assert svc.hitung_hmac(sig) != asli, field
        setattr(sig, field, lama)
    assert svc.hitung_hmac(sig) == asli


async def test_hmac_tidak_bergantung_status_dan_metadata_ip(db):
    fkp, _, user = await fkp_dengan_item(db)
    ttd, _ = await ttd_untuk(db, user)
    sig = await svc.tanda_tangani_slot(db, fkp, SlotTtd.PENGAJU, user, ttd, kode_role="outlet")
    asli = svc.hitung_hmac(sig)
    sig.status = StatusTtd.SUPERSEDED     # berubah sah saat revisi
    assert svc.hitung_hmac(sig) == asli


async def test_hmac_bergantung_pada_kunci(db, monkeypatch):
    fkp, _, user = await fkp_dengan_item(db)
    ttd, _ = await ttd_untuk(db, user)
    sig = await svc.tanda_tangani_slot(db, fkp, SlotTtd.PENGAJU, user, ttd, kode_role="outlet")
    asli = svc.hitung_hmac(sig)
    monkeypatch.setattr(settings, "SIGNATURE_HMAC_KEY", "kunci-lain-" + "x" * 30)
    assert svc.hitung_hmac(sig) != asli


async def test_hmac_memakai_kunci_tersendiri_bukan_secret_jwt():
    import inspect
    sumber = inspect.getsource(svc)
    assert "SIGNATURE_HMAC_KEY" in sumber and "SECRET_KEY" not in sumber.replace("SIGNATURE_HMAC_KEY", "")


async def test_hmac_tahan_waktu_naive_dan_zona_lain(db):
    from datetime import timedelta, timezone
    fkp, _, user = await fkp_dengan_item(db)
    ttd, _ = await ttd_untuk(db, user)
    sig = await svc.tanda_tangani_slot(db, fkp, SlotTtd.PENGAJU, user, ttd, kode_role="outlet")
    asli = svc.hitung_hmac(sig)
    wib = timezone(timedelta(hours=7))
    sig.signed_at = sig.signed_at.astimezone(wib)       # instan sama, zona beda
    assert svc.hitung_hmac(sig) == asli
    sig.signed_at = sig.signed_at.astimezone(timezone.utc).replace(tzinfo=None)  # naive dianggap UTC
    assert svc.hitung_hmac(sig) == asli


# ─── tanda_tangani_slot ──────────────────────────────────────────────────────

async def test_ttd_none_tidak_membuat_apa_apa(db):
    fkp, _, user = await fkp_dengan_item(db)
    assert await svc.tanda_tangani_slot(db, fkp, SlotTtd.PENGAJU, user, None) is None
    assert await semua_ttd(db, fkp.id) == []


async def test_slot_tidak_dikenal_ditolak(db):
    fkp, _, user = await fkp_dengan_item(db)
    with pytest.raises(ValueError):
        await svc.tanda_tangani_slot(db, fkp, "tukang_kebun", user, None)


async def test_ttd_pengaju_menyimpan_snapshot_lengkap(db):
    user = await make_user_role(db, "outlet")
    fkp, _, _ = await fkp_dengan_item(db, user)
    ttd, aset = await ttd_untuk(db, user, "  Siti   Aminah ", ip_address="10.1.2.3", user_agent="UA/1.0")

    sig = await svc.tanda_tangani_slot(db, fkp, SlotTtd.PENGAJU, user, ttd, kode_role="outlet")
    await db.commit()

    assert sig.fkp_id == fkp.id and sig.slot == "pengaju" and sig.status == StatusTtd.ACTIVE
    assert sig.signer_user_id == user.id
    assert sig.signer_nama_terang == "Siti Aminah"               # snapshot dari aset
    assert sig.signer_jabatan is None
    assert sig.signer_instansi == "Outlet"                       # FKP tanpa outlet_id -> label saja
    assert sig.asset_id == aset.id and sig.asset_hash == aset.file_hash
    assert sig.content_hash == await svc.hitung_content_hash(db, fkp.id)
    assert 40 <= len(sig.verify_token) <= 64
    assert sig.ip_address == "10.1.2.3" and sig.user_agent == "UA/1.0"
    assert sig.signed_at is not None and sig.superseded_at is None


async def test_snapshot_tidak_berubah_walau_aset_dinonaktifkan(db):
    user = await make_user(db)
    fkp, _, _ = await fkp_dengan_item(db, user)
    ttd, aset = await ttd_untuk(db, user, "Nama Asli")
    sig = await svc.tanda_tangani_slot(db, fkp, SlotTtd.PENGAJU, user, ttd)
    await db.commit()
    await asset_svc.nonaktifkan_asset(db, user, aset.id)
    ada = (await db.execute(select(FkpSignature).where(FkpSignature.id == sig.id))).scalar_one()
    assert ada.signer_nama_terang == "Nama Asli" and ada.status == StatusTtd.ACTIVE
    assert asset_svc.load_asset_bytes(aset)        # file tetap ada untuk render ulang PDF lama


async def test_instansi_pengaju_per_role(db):
    dist_user = await make_user_role(db, "distributor")
    fkp, _, _ = await fkp_dengan_item(db, dist_user)
    from app.models.distributor import Distributor
    dist = (await db.execute(select(Distributor).where(Distributor.id == fkp.distributor_id))).scalar_one()

    assert await svc.instansi_pengaju(db, fkp, "distributor") == f"Distributor {dist.nama_perusahaan}"
    assert await svc.instansi_pengaju(db, fkp, "sc_spv") == "SC/SPV"
    assert await svc.instansi_pengaju(db, fkp, "apsm") is None
    assert await svc.instansi_pengaju(db, fkp, None) is None

    outlet = await make_outlet(db, fkp.distributor_id, "Toko Sumber Rejeki")
    fkp.outlet_id = outlet.id
    db.add(fkp)
    await db.commit()
    assert await svc.instansi_pengaju(db, fkp, "outlet") == "Outlet Toko Sumber Rejeki"


async def test_instansi_diambil_dari_fkp_bukan_dari_akun(db):
    """Akun outlet bersama: instansi mengikuti outlet pada FKP, bukan atribut user."""
    user = await make_user_role(db, "outlet")
    fkp, _, _ = await fkp_dengan_item(db, user)
    outlet = await make_outlet(db, fkp.distributor_id, "Toko Cabang A")
    fkp.outlet_id = outlet.id
    db.add(fkp)
    await db.commit()
    ttd, _ = await ttd_untuk(db, user)
    sig = await svc.tanda_tangani_slot(db, fkp, SlotTtd.PENGAJU, user, ttd, kode_role="outlet")
    assert sig.signer_instansi == "Outlet Toko Cabang A"


async def test_instansi_dipotong_200_karakter(db):
    user = await make_user_role(db, "outlet")
    fkp, _, _ = await fkp_dengan_item(db, user)
    outlet = await make_outlet(db, fkp.distributor_id, "T" * 200)
    fkp.outlet_id = outlet.id
    db.add(fkp)
    await db.commit()
    assert len(await svc.instansi_pengaju(db, fkp, "outlet")) == 200


async def test_ttd_approver_punya_jabatan_tanpa_instansi(db):
    fkp, _, _ = await fkp_dengan_item(db)
    fkp.jalur = JalurFkp.APPROVAL_DIREKTUR
    db.add(fkp)
    await db.commit()
    harapan = {SlotTtd.APSM: "APSM", SlotTtd.ADMIN: "Marketing", SlotTtd.RSM: "MSM", SlotTtd.DIREKTUR: "Direktur"}
    for slot, jabatan in harapan.items():
        u = await make_user(db)
        ttd, _ = await ttd_untuk(db, u)
        sig = await svc.tanda_tangani_slot(db, fkp, slot, u, ttd, kode_role="x")
        assert sig.signer_jabatan == jabatan and sig.signer_instansi is None


async def test_aset_milik_orang_lain_404_dan_tidak_ada_baris(db):
    pemilik, penyerang = await make_user(db), await make_user(db)
    fkp, _, _ = await fkp_dengan_item(db, penyerang)
    aset = await buat_aset(db, pemilik)
    with pytest.raises(HTTPException) as e:
        await svc.tanda_tangani_slot(db, fkp, SlotTtd.PENGAJU, penyerang, TtdInput(asset_id=aset.id))
    assert e.value.status_code == 404
    assert await semua_ttd(db, fkp.id) == []


async def test_aset_nonaktif_dan_tidak_ada_404(db):
    user = await make_user(db)
    fkp, _, _ = await fkp_dengan_item(db, user)
    aset = await buat_aset(db, user)
    await asset_svc.nonaktifkan_asset(db, user, aset.id)
    for aid in (aset.id, uuid.uuid4()):
        with pytest.raises(HTTPException) as e:
            await svc.tanda_tangani_slot(db, fkp, SlotTtd.PENGAJU, user, TtdInput(asset_id=aid))
        assert e.value.status_code == 404


async def test_file_aset_diubah_atau_hilang_menolak_penandatanganan(db, folder_tmp):
    user = await make_user(db)
    fkp, _, _ = await fkp_dengan_item(db, user)
    aset = await buat_aset(db, user)
    path = folder_tmp["sig"] / aset.file_path

    path.write_bytes(b"\x89PNG diganti")
    with pytest.raises(HTTPException) as e:
        await svc.tanda_tangani_slot(db, fkp, SlotTtd.PENGAJU, user, TtdInput(asset_id=aset.id))
    assert e.value.status_code == 500 and "hash" not in e.value.detail.lower()

    path.unlink()
    with pytest.raises(HTTPException) as e2:
        await svc.tanda_tangani_slot(db, fkp, SlotTtd.PENGAJU, user, TtdInput(asset_id=aset.id))
    assert e2.value.status_code == 500
    assert await semua_ttd(db, fkp.id) == []


async def test_slot_sama_dua_kali_409(db):
    user = await make_user(db)
    fkp, _, _ = await fkp_dengan_item(db, user)
    ttd, _ = await ttd_untuk(db, user)
    await svc.tanda_tangani_slot(db, fkp, SlotTtd.PENGAJU, user, ttd)
    await db.commit()
    with pytest.raises(HTTPException) as e:
        await svc.tanda_tangani_slot(db, fkp, SlotTtd.PENGAJU, user, ttd)
    assert e.value.status_code == 409


async def test_verify_token_unik_antar_ttd(db):
    fkp, _, _ = await fkp_dengan_item(db)
    token = set()
    for slot in (SlotTtd.PENGAJU, SlotTtd.APSM, SlotTtd.ADMIN):
        u = await make_user(db)
        ttd, _ = await ttd_untuk(db, u)
        token.add((await svc.tanda_tangani_slot(db, fkp, slot, u, ttd)).verify_token)
    assert len(token) == 3


async def test_jalur_pcs_tidak_punya_ttd(db):
    user = await make_user(db)
    fkp, _, _ = await fkp_dengan_item(db, user)
    fkp.jalur = JalurFkp.PCS
    db.add(fkp)
    await db.commit()
    ttd, _ = await ttd_untuk(db, user)
    with pytest.raises(HTTPException) as e:
        await svc.tanda_tangani_slot(db, fkp, SlotTtd.PENGAJU, user, ttd)
    assert e.value.status_code == 400 and "pcs" in e.value.detail


async def test_slot_sesuai_jalur(db):
    fkp, _, _ = await fkp_dengan_item(db)
    async def coba(slot):
        u = await make_user(db)
        ttd, _ = await ttd_untuk(db, u)
        return await svc.tanda_tangani_slot(db, fkp, slot, u, ttd)

    # jalur belum ditentukan: slot sebelum admin_ho_review boleh, RSM/Direktur tidak
    assert fkp.jalur is None
    for slot in (SlotTtd.PENGAJU, SlotTtd.APSM, SlotTtd.ADMIN):
        assert await coba(slot)
    for slot in (SlotTtd.RSM, SlotTtd.DIREKTUR):
        with pytest.raises(HTTPException) as e:
            await coba(slot)
        assert e.value.status_code == 400

    # jalur RSM: Direktur tidak ada
    fkp2, _, _ = await fkp_dengan_item(db)
    fkp2.jalur = JalurFkp.APPROVAL_RSM
    u = await make_user(db)
    ttd, _ = await ttd_untuk(db, u)
    with pytest.raises(HTTPException) as e:
        await svc.tanda_tangani_slot(db, fkp2, SlotTtd.DIREKTUR, u, ttd)
    assert e.value.status_code == 400 and "tidak ada pada jalur" in e.value.detail
    assert await svc.tanda_tangani_slot(db, fkp2, SlotTtd.RSM, u, ttd)

    # jalur Direktur: kelima slot ada
    assert set(SLOT_PER_JALUR[JalurFkp.APPROVAL_DIREKTUR]) == set(SlotTtd.ALL)


# ─── APSM pengaju sekaligus reviewer: satu slot ──────────────────────────────

async def test_apsm_pengaju_dan_reviewer_hanya_satu_ttd(db):
    apsm = await make_user_role(db, "apsm")
    fkp, _, _ = await fkp_dengan_item(db, apsm)
    ttd, _ = await ttd_untuk(db, apsm)

    pengaju = await svc.tanda_tangani_slot(db, fkp, SlotTtd.PENGAJU, apsm, ttd, kode_role="apsm")
    await db.commit()
    assert pengaju and pengaju.signer_instansi is None

    ttd2, _ = await ttd_untuk(db, apsm, "Nama Lain")
    assert await svc.tanda_tangani_slot(db, fkp, SlotTtd.APSM, apsm, ttd2, kode_role="apsm") is None
    assert [s.slot for s in await semua_ttd(db, fkp.id)] == ["pengaju"]      # tetap 1 slot


async def test_apsm_berbeda_dari_pengaju_menandatangani_normal(db):
    apsm_a, apsm_b = await make_user_role(db, "apsm"), await make_user_role(db, "apsm")
    fkp, _, _ = await fkp_dengan_item(db, apsm_a)
    ttd_a, _ = await ttd_untuk(db, apsm_a)
    await svc.tanda_tangani_slot(db, fkp, SlotTtd.PENGAJU, apsm_a, ttd_a, kode_role="apsm")
    await db.commit()
    ttd_b, _ = await ttd_untuk(db, apsm_b)
    sig = await svc.tanda_tangani_slot(db, fkp, SlotTtd.APSM, apsm_b, ttd_b, kode_role="apsm")
    assert sig is not None and sig.signer_user_id == apsm_b.id


async def test_apsm_reviewer_menandatangani_bila_ttd_pengaju_sudah_superseded(db):
    apsm = await make_user_role(db, "apsm")
    fkp, _, _ = await fkp_dengan_item(db, apsm)
    ttd, _ = await ttd_untuk(db, apsm)
    await svc.tanda_tangani_slot(db, fkp, SlotTtd.PENGAJU, apsm, ttd, kode_role="apsm")
    await svc.supersede_signatures(db, fkp.id, [SlotTtd.PENGAJU])
    await db.commit()
    assert await svc.tanda_tangani_slot(db, fkp, SlotTtd.APSM, apsm, ttd, kode_role="apsm") is not None


async def test_apsm_reviewer_tanpa_ttd_pengaju_menandatangani_normal(db):
    """Data lama / masa transisi: pengaju belum bertanda tangan -> APSM tetap menandatangani slot-nya."""
    apsm = await make_user_role(db, "apsm")
    fkp, _, _ = await fkp_dengan_item(db, apsm)
    ttd, _ = await ttd_untuk(db, apsm)
    assert await svc.tanda_tangani_slot(db, fkp, SlotTtd.APSM, apsm, ttd, kode_role="apsm") is not None


# ─── supersede ───────────────────────────────────────────────────────────────

async def isi_ttd(db, fkp, slots):
    fkp.jalur = JalurFkp.APPROVAL_DIREKTUR
    db.add(fkp)
    for slot in slots:
        u = await make_user(db)
        ttd, _ = await ttd_untuk(db, u)
        await svc.tanda_tangani_slot(db, fkp, slot, u, ttd)
    await db.commit()


async def status_per_slot(db, fkp_id):
    return {(s.slot, s.status) for s in await semua_ttd(db, fkp_id)}


async def test_supersede_semua_slot(db):
    fkp, _, _ = await fkp_dengan_item(db)
    await isi_ttd(db, fkp, SlotTtd.URUTAN)
    assert await svc.supersede_signatures(db, fkp.id) == 5
    await db.commit()
    rows = await semua_ttd(db, fkp.id)
    assert len(rows) == 5                                         # baris TIDAK dihapus
    assert all(r.status == StatusTtd.SUPERSEDED and r.superseded_at is not None for r in rows)


async def test_supersede_sebagian_slot(db):
    fkp, _, _ = await fkp_dengan_item(db)
    await isi_ttd(db, fkp, SlotTtd.URUTAN)
    assert await svc.supersede_signatures(db, fkp.id, [SlotTtd.ADMIN, SlotTtd.RSM]) == 2
    await db.commit()
    assert await status_per_slot(db, fkp.id) == {
        ("pengaju", "active"), ("apsm", "active"), ("direktur", "active"),
        ("admin", "superseded"), ("rsm", "superseded"),
    }


async def test_supersede_slots_kosong_tidak_menyentuh_apa_pun(db):
    fkp, _, _ = await fkp_dengan_item(db)
    await isi_ttd(db, fkp, [SlotTtd.PENGAJU])
    assert await svc.supersede_signatures(db, fkp.id, []) == 0
    assert await svc.supersede_signatures(db, fkp.id, ()) == 0
    assert await status_per_slot(db, fkp.id) == {("pengaju", "active")}


async def test_supersede_tidak_menyentuh_fkp_lain_dan_tidak_dua_kali(db):
    f1, _, _ = await fkp_dengan_item(db)
    f2, _, _ = await fkp_dengan_item(db)
    await isi_ttd(db, f1, [SlotTtd.PENGAJU, SlotTtd.APSM])
    await isi_ttd(db, f2, [SlotTtd.PENGAJU, SlotTtd.APSM])
    assert await svc.supersede_signatures(db, f1.id) == 2
    assert await svc.supersede_signatures(db, f1.id) == 0          # sudah superseded
    await db.commit()
    assert all(s == "active" for _, s in await status_per_slot(db, f2.id))


async def test_slot_bisa_ditandatangani_ulang_setelah_supersede_dan_riwayat_tersimpan(db):
    user = await make_user(db)
    fkp, _, _ = await fkp_dengan_item(db, user)
    ttd, _ = await ttd_untuk(db, user)
    lama = await svc.tanda_tangani_slot(db, fkp, SlotTtd.PENGAJU, user, ttd)
    await db.commit()
    await svc.supersede_signatures(db, fkp.id, [SlotTtd.PENGAJU])
    baru = await svc.tanda_tangani_slot(db, fkp, SlotTtd.PENGAJU, user, ttd)
    await db.commit()
    assert lama.id != baru.id and lama.verify_token != baru.verify_token
    assert {(s.id, s.status) for s in await semua_ttd(db, fkp.id)} == {
        (lama.id, "superseded"), (baru.id, "active")}


async def test_supersede_tidak_menghapus_file_aset(db, folder_tmp):
    user = await make_user(db)
    fkp, _, _ = await fkp_dengan_item(db, user)
    ttd, aset = await ttd_untuk(db, user)
    await svc.tanda_tangani_slot(db, fkp, SlotTtd.PENGAJU, user, ttd)
    await svc.supersede_signatures(db, fkp.id)
    await db.commit()
    assert (folder_tmp["sig"] / aset.file_path).is_file()


async def test_slot_untuk_diulang_peta_status_tujuan():
    s = svc.slot_untuk_diulang
    assert set(s(FkpStatus.NEED_REVISION)) == set(SlotTtd.ALL)                       # semua, termasuk pengaju
    assert set(s(FkpStatus.SUBMITTED)) == {"apsm", "admin", "rsm", "direktur"}      # pengaju tetap
    assert set(s(FkpStatus.APSM_REVIEWED)) == {"admin", "rsm", "direktur"}
    assert set(s(FkpStatus.INVESTIGATED)) == {"rsm", "direktur"}
    assert s(FkpStatus.ACCEPTED) == () and s("tidak-ada") == ()


# ─── verifikasi ──────────────────────────────────────────────────────────────

async def sig_tunggal(db):
    user = await make_user(db)
    fkp, items, _ = await fkp_dengan_item(db, user)
    ttd, _ = await ttd_untuk(db, user)
    sig = await svc.tanda_tangani_slot(db, fkp, SlotTtd.PENGAJU, user, ttd)
    await db.commit()
    return fkp, items, sig


async def test_verifikasi_ttd_sah(db):
    _, _, sig = await sig_tunggal(db)
    h = await svc.verifikasi_ttd(db, sig)
    assert h.hmac_valid and h.konten_sesuai and h.status_ttd == "active" and h.sah


async def test_verifikasi_mendeteksi_baris_diubah_langsung_di_db(db, session_factory):
    _, _, sig = await sig_tunggal(db)
    async with session_factory() as s:      # penyerang mengubah nama langsung di DB
        await s.execute(update(FkpSignature).where(FkpSignature.id == sig.id)
                        .values(signer_nama_terang="Direktur Palsu"))
        await s.commit()
    await db.refresh(sig)
    h = await svc.verifikasi_ttd(db, sig)
    assert not h.hmac_valid and not h.sah


async def test_verifikasi_mendeteksi_content_hash_diganti_agar_cocok(db, session_factory):
    """Mengganti content_hash tanpa kunci HMAC tetap ketahuan lewat HMAC."""
    _, _, sig = await sig_tunggal(db)
    async with session_factory() as s:
        await s.execute(update(FkpSignature).where(FkpSignature.id == sig.id).values(content_hash="0" * 64))
        await s.commit()
    await db.refresh(sig)
    assert not (await svc.verifikasi_ttd(db, sig)).hmac_valid


async def test_verifikasi_mendeteksi_data_pengajuan_berubah_setelah_ttd(db):
    fkp, items, sig = await sig_tunggal(db)
    items[0].qty = 500
    db.add(items[0])
    await db.commit()
    h = await svc.verifikasi_ttd(db, sig)
    assert h.hmac_valid and not h.konten_sesuai and not h.sah


async def test_verifikasi_ttd_superseded_tidak_sah(db):
    fkp, _, sig = await sig_tunggal(db)
    await svc.supersede_signatures(db, fkp.id)
    await db.commit()
    await db.refresh(sig)
    h = await svc.verifikasi_ttd(db, sig)
    assert h.hmac_valid and h.konten_sesuai and h.status_ttd == "superseded" and not h.sah


async def test_dua_penandatanganan_bersamaan_slot_sama_tepat_satu_berhasil(db, session_factory):
    """Pengaman terakhir bila row lock FKP terlewat: partial unique index -> 409, bukan dua ttd aktif."""
    user = await make_user(db)
    fkp, _, _ = await fkp_dengan_item(db, user)
    ttd, _ = await ttd_untuk(db, user)
    fkp_id, user_id = fkp.id, user.id

    async def coba():
        async with session_factory() as s:
            f = await s.get(FkpComplaint, fkp_id)
            u = await s.get(type(user), user_id)
            try:
                sig = await svc.tanda_tangani_slot(s, f, SlotTtd.PENGAJU, u, ttd)
                await s.commit()
                return sig
            except HTTPException as e:
                await s.rollback()
                return e

    hasil = await asyncio.gather(coba(), coba())
    sukses = [h for h in hasil if isinstance(h, FkpSignature)]
    gagal = [h for h in hasil if isinstance(h, HTTPException)]
    assert len(sukses) == 1 and len(gagal) == 1 and gagal[0].status_code == 409
    assert len(await semua_ttd(db, fkp_id)) == 1
