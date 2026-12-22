"""
Integrasi Tahap 2: fungsi approval fkp_service ASLI + tanda tangan, di PostgreSQL.

Yang diganti (bukan objek uji): pengecekan permission/scope APSM (logika RBAC lama, tidak
diubah Tahap 2) dan pengiriman notifikasi/email (butuh SMTP/WA).
"""
from unittest.mock import AsyncMock

import pytest
import pytest_asyncio
from fastapi import HTTPException
from sqlmodel import select

from app.models.fkp import FkpComplaint, FkpStatus, JalurFkp
from app.models.signature import FkpSignature, StatusTtd
from app.schemas.fkp import (
    AdminHoReviewRequest, ApsmReviewRequest, DirekturApproveRequest, RevisionRequest,
    RsmApproveRequest,
)
from app.services import fkp_service as fs
from app.services import signature_service as ttd_svc
from app.services.signature_service import TtdInput
from tests.conftest import (
    buat_aset, make_fkp, make_foto_bukti, make_item, make_outlet, make_produk,
    make_resolusi, make_user_role,
)

pytestmark = pytest.mark.asyncio


@pytest.fixture(autouse=True)
def _tanpa_rbac_dan_notifikasi(monkeypatch):
    monkeypatch.setattr(fs, "require_permission", AsyncMock())
    monkeypatch.setattr(fs, "_check_apsm_area_scope", AsyncMock())
    monkeypatch.setattr(fs, "kirim_notifikasi_transisi", AsyncMock())
    monkeypatch.setattr(fs, "trigger_email_after_transition", AsyncMock())


class Dunia:
    """Satu FKP lengkap + aktor tiap peran, masing-masing dengan satu aset ttd."""

    def __init__(self, db):
        self.db = db

    async def siap(self, *, pengaju_role="outlet", qty=3, kemasan="zak", dengan_outlet=True,
                   apsm_adalah_pengaju=False):
        db = self.db
        self.pengaju_role = pengaju_role
        self.apsm = await make_user_role(db, "apsm")
        self.pengaju = self.apsm if apsm_adalah_pengaju else await make_user_role(db, pengaju_role)
        self.admin = await make_user_role(db, "admin_ho")
        self.rsm = await make_user_role(db, "rsm")
        self.direktur = await make_user_role(db, "direktur")
        fkp = await make_fkp(db, self.pengaju.id)
        if dengan_outlet:
            fkp.outlet_id = (await make_outlet(db, fkp.distributor_id, "Toko Makmur")).id
            db.add(fkp)
            await db.commit()
        produk = await make_produk(db, kemasan)
        self.item = await make_item(db, fkp.id, produk, qty=qty, kemasan=kemasan)
        await make_foto_bukti(db, fkp.id, self.pengaju.id)
        self.fkp_id = fkp.id
        self.aset = {}
        for nama in ("pengaju", "apsm", "admin", "rsm", "direktur"):
            aktor = getattr(self, nama)
            self.aset[nama] = TtdInput(
                asset_id=(await buat_aset(db, aktor, f"Nama {nama.title()}")).id,
                ip_address="10.0.0.1", user_agent="pytest",
            )
        if apsm_adalah_pengaju:
            self.aset["pengaju"] = self.aset["apsm"]        # orang yang sama memakai ttd yang sama
        return self

    async def fkp(self):
        await self.db.refresh(await self.db.get(FkpComplaint, self.fkp_id))
        return await self.db.get(FkpComplaint, self.fkp_id)

    async def sigs(self, status=None):
        q = select(FkpSignature).where(FkpSignature.fkp_id == self.fkp_id).order_by(FkpSignature.signed_at)
        if status:
            q = q.where(FkpSignature.status == status)
        return list((await self.db.execute(q)).scalars().all())

    async def aktif(self):
        return {s.slot: s for s in await self.sigs(StatusTtd.ACTIVE)}

    async def set_status(self, status, jalur=None):
        fkp = await self.db.get(FkpComplaint, self.fkp_id)
        fkp.status = status
        if jalur:
            fkp.jalur = jalur
        self.db.add(fkp)
        await self.db.commit()

    # langkah-langkah alur
    async def submit(self, ttd="default"):
        return await fs.submit_fkp(self.fkp_id, self.pengaju, self.pengaju_role, self.db,
                                   ttd=self.aset["pengaju"] if ttd == "default" else ttd)

    async def review_apsm(self, ttd="default", user=None):
        return await fs.apsm_review(self.fkp_id, ApsmReviewRequest(catatan_apsm="ok"), user or self.apsm, "apsm",
                                    self.db, ttd=self.aset["apsm"] if ttd == "default" else ttd)

    async def review_admin(self, ttd="default"):
        return await fs.admin_ho_review(self.fkp_id, AdminHoReviewRequest(catatan_admin="lanjut"), self.admin,
                                        "admin_ho", self.db, ttd=self.aset["admin"] if ttd == "default" else ttd)

    async def rsm_final(self, disetujui=True, ttd="default"):
        return await fs.rsm_approve_final(
            self.fkp_id, RsmApproveRequest(disetujui=disetujui, catatan=None if disetujui else "ditolak"),
            self.rsm, "rsm", self.db, ttd=self.aset["rsm"] if ttd == "default" else ttd)


@pytest_asyncio.fixture
async def dunia(db):
    return await Dunia(db).siap()


async def sampai_admin(d: Dunia):
    await d.submit()
    await d.review_apsm()
    await d.review_admin()


# ─── Jalur RSM (total <= 10) ─────────────────────────────────────────────────

async def test_jalur_rsm_empat_penandatangan_dengan_konten_hash_sama(dunia):
    d = dunia
    await d.submit()
    await d.review_apsm()
    await d.review_admin()
    assert (await d.fkp()).jalur == JalurFkp.APPROVAL_RSM

    # data pasca-approval berubah (Admin HO buat resolusi, QC paralel...) TANPA mengganggu hash
    await make_resolusi(d.db, d.fkp_id, d.admin.id)
    d.item.qty_disetujui = 2
    d.item.persentase_disetujui_qc = 40
    d.db.add(d.item)
    await d.db.commit()

    await d.rsm_final()
    fkp = await d.fkp()
    assert fkp.status == FkpStatus.ACCEPTED

    aktif = await d.aktif()
    assert set(aktif) == {"pengaju", "apsm", "admin", "rsm"}                  # 4 penandatangan, tanpa direktur
    assert len({s.content_hash for s in aktif.values()}) == 1                  # satu hash untuk semuanya
    assert aktif["pengaju"].signer_nama_terang == "Nama Pengaju"
    assert aktif["pengaju"].signer_instansi == "Outlet Toko Makmur"
    assert aktif["pengaju"].signer_jabatan is None
    assert [aktif[s].signer_jabatan for s in ("apsm", "admin", "rsm")] == ["APSM", "Marketing", "MSM"]
    assert all(s.signer_instansi is None for k, s in aktif.items() if k != "pengaju")
    assert aktif["rsm"].signer_user_id == d.rsm.id
    assert all(s.ip_address == "10.0.0.1" and s.user_agent == "pytest" for s in aktif.values())
    # semuanya masih lolos verifikasi penuh pada data pengajuan saat ini
    for s in aktif.values():
        assert (await ttd_svc.verifikasi_ttd(d.db, s)).sah


async def test_ttd_dan_perubahan_status_satu_transaksi_gagal_ttd_membatalkan_semuanya(dunia, session_factory):
    """Aset ttd milik orang lain saat approve -> 404 dan status FKP TIDAK berubah (rollback)."""
    d = dunia
    await d.submit()
    aset_orang_lain = TtdInput(asset_id=(await buat_aset(d.db, d.admin)).id)   # bukan milik APSM

    with pytest.raises(HTTPException) as e:
        await d.review_apsm(ttd=aset_orang_lain)
    assert e.value.status_code == 404
    await d.db.rollback()                         # perilaku get_db saat exception

    async with session_factory() as s:            # session baru: yang tersimpan hanya ttd pengaju
        fkp = await s.get(FkpComplaint, d.fkp_id)
        assert fkp.status == FkpStatus.SUBMITTED
        slots = [x.slot for x in (await s.execute(select(FkpSignature).where(FkpSignature.fkp_id == d.fkp_id))).scalars()]
    assert slots == ["pengaju"]


async def test_penolakan_tidak_membuat_ttd(dunia):
    d = dunia
    await sampai_admin(d)
    await make_resolusi(d.db, d.fkp_id, d.admin.id)
    await d.rsm_final(disetujui=False)            # ttd dikirim tapi menolak
    assert (await d.fkp()).status == FkpStatus.REJECTED
    assert "rsm" not in await d.aktif()
    assert set(await d.aktif()) == {"pengaju", "apsm", "admin"}     # ttd sebelumnya tetap sebagai bukti


async def test_tanpa_ttd_masa_transisi_alur_tetap_jalan_tanpa_ttd(dunia):
    d = dunia
    await d.submit(ttd=None)
    await d.review_apsm(ttd=None)
    await d.review_admin(ttd=None)
    await make_resolusi(d.db, d.fkp_id, d.admin.id)
    await d.rsm_final(ttd=None)
    assert (await d.fkp()).status == FkpStatus.ACCEPTED
    assert await d.sigs() == []


async def test_ttd_pengaju_dibuat_dalam_submit_dan_jalur_belum_ditentukan(dunia):
    d = dunia
    await d.submit()
    fkp = await d.fkp()
    assert fkp.status == FkpStatus.SUBMITTED and fkp.jalur is None
    assert [s.slot for s in await d.sigs()] == ["pengaju"]


# ─── Jalur Direktur (total > 10) ─────────────────────────────────────────────

async def test_jalur_direktur_ttd_rsm_di_resolusi_bukan_di_investigasi(db):
    d = await Dunia(db).siap(qty=11)
    await d.submit()
    await d.review_apsm()
    await d.review_admin()
    fkp = await d.fkp()
    assert fkp.jalur == JalurFkp.APPROVAL_DIREKTUR and fkp.status == FkpStatus.RSM_APPROVAL_INVESTIGASI

    # RSM approve #1 (investigasi): TIDAK menandatangani
    await fs.rsm_approve_investigasi(d.fkp_id, RsmApproveRequest(disetujui=True), d.rsm, "rsm", db)
    assert (await d.fkp()).status == FkpStatus.IN_INVESTIGATION
    assert set(await d.aktif()) == {"pengaju", "apsm", "admin"}

    # QC & resolusi (di luar cakupan): loncat ke tahap resolusi
    await make_resolusi(db, d.fkp_id, d.admin.id)
    await d.set_status(FkpStatus.RSM_APPROVAL_RESOLUSI)

    # RSM approve #2 (resolusi): menandatangani
    await fs.rsm_approve_resolusi(d.fkp_id, RsmApproveRequest(disetujui=True), d.rsm, "rsm", db, ttd=d.aset["rsm"])
    assert (await d.fkp()).status == FkpStatus.DIREKTUR_APPROVAL
    assert set(await d.aktif()) == {"pengaju", "apsm", "admin", "rsm"}

    await fs.direktur_approve(d.fkp_id, DirekturApproveRequest(disetujui=True), d.direktur, "direktur", db,
                              ttd=d.aset["direktur"])
    assert (await d.fkp()).status == FkpStatus.ACCEPTED
    aktif = await d.aktif()
    assert set(aktif) == {"pengaju", "apsm", "admin", "rsm", "direktur"}      # lima penandatangan
    assert aktif["direktur"].signer_jabatan == "Direktur"
    assert len({s.content_hash for s in aktif.values()}) == 1


async def test_direktur_menolak_tidak_menandatangani(db):
    d = await Dunia(db).siap(qty=11)
    await sampai_admin(d)
    await d.set_status(FkpStatus.DIREKTUR_APPROVAL)
    await fs.direktur_approve(d.fkp_id, DirekturApproveRequest(disetujui=False, catatan="tidak"), d.direktur,
                              "direktur", db, ttd=d.aset["direktur"])
    assert (await d.fkp()).status == FkpStatus.REJECTED
    assert "direktur" not in await d.aktif()


async def test_rsm_approve_final_ditolak_slot_bila_jalur_direktur(db):
    """Guard slot-jalur: ttd RSM lewat rsm_approve_final hanya di jalur RSM; di sini slot rsm sah
    di kedua jalur, tetapi Direktur tidak sah di jalur RSM."""
    d = await Dunia(db).siap()
    await sampai_admin(d)
    assert (await d.fkp()).jalur == JalurFkp.APPROVAL_RSM
    fkp = await db.get(FkpComplaint, d.fkp_id)
    with pytest.raises(HTTPException) as e:
        await ttd_svc.tanda_tangani_slot(db, fkp, "direktur", d.direktur, d.aset["direktur"])
    assert e.value.status_code == 400
    await db.rollback()


# ─── Pcs ─────────────────────────────────────────────────────────────────────

async def test_jalur_pcs_submit_tanpa_ttd_walau_ttd_dikirim(db):
    d = await Dunia(db).siap(kemasan="pcs")
    await d.submit()                                  # ttd pengaju dikirim, tetapi jalur pcs
    fkp = await d.fkp()
    assert fkp.jalur == JalurFkp.PCS and fkp.status == FkpStatus.PCS_DITANGANI_APSM
    assert await d.sigs() == []


# ─── Revisi dan ajukan ulang ─────────────────────────────────────────────────

async def revisi(d, role, user, dari_status, catatan="perbaiki"):
    await d.set_status(dari_status)
    return await fs.request_revision(d.fkp_id, RevisionRequest(catatan=catatan), user, role, d.db)


async def test_revisi_apsm_ke_need_revision_semua_ttd_superseded(dunia):
    d = dunia
    await d.submit()
    await revisi(d, "apsm", d.apsm, FkpStatus.SUBMITTED)
    assert (await d.fkp()).status == FkpStatus.NEED_REVISION
    assert await d.aktif() == {}
    rows = await d.sigs()
    assert [(s.slot, s.status) for s in rows] == [("pengaju", "superseded")] and rows[0].superseded_at


async def test_ajukan_ulang_setelah_revisi_ttd_pengaju_baru_dan_hash_baru(dunia):
    d = dunia
    await d.submit()
    lama = (await d.aktif())["pengaju"]
    await revisi(d, "apsm", d.apsm, FkpStatus.SUBMITTED)

    d.item.qty = 7                                     # pengaju memperbaiki data pengajuan
    d.db.add(d.item)
    await d.db.commit()
    await d.submit()

    aktif = await d.aktif()
    assert set(aktif) == {"pengaju"}
    assert aktif["pengaju"].id != lama.id and aktif["pengaju"].content_hash != lama.content_hash
    assert [s.status for s in await d.sigs()] == ["superseded", "active"]
    # ttd lama tetap ada sebagai riwayat dan kini terdeteksi tidak sah
    await d.db.refresh(lama)
    assert not (await ttd_svc.verifikasi_ttd(d.db, lama)).sah


async def test_ajukan_ulang_men_supersede_ttd_aktif_yang_tersisa(dunia):
    """Pengaman: submit ulang selalu men-supersede semua ttd aktif, juga bila revisi lewat jalur lain."""
    d = dunia
    await d.submit()
    await d.set_status(FkpStatus.NEED_REVISION)            # tanpa lewat request_revision
    await d.submit()
    assert [(s.slot, s.status) for s in await d.sigs()] == [("pengaju", "superseded"), ("pengaju", "active")]


async def test_mundur_ke_submitted_hanya_ttd_apsm_batal_pengaju_tetap(dunia):
    d = dunia
    await d.submit()
    await d.review_apsm()
    await revisi(d, "admin_ho", d.admin, FkpStatus.APSM_REVIEWED)
    assert (await d.fkp()).status == FkpStatus.SUBMITTED
    assert set(await d.aktif()) == {"pengaju"}
    # APSM mengulang review -> ttd APSM baru
    await d.review_apsm()
    assert set(await d.aktif()) == {"pengaju", "apsm"}
    assert [s.status for s in await d.sigs() if s.slot == "apsm"] == ["superseded", "active"]


async def test_mundur_ke_apsm_reviewed_ttd_admin_batal_lalu_diulang(dunia):
    d = dunia
    await sampai_admin(d)
    admin_lama = (await d.aktif())["admin"]
    await revisi(d, "rsm", d.rsm, FkpStatus.RSM_APPROVAL_FINAL)
    assert (await d.fkp()).status == FkpStatus.APSM_REVIEWED
    assert set(await d.aktif()) == {"pengaju", "apsm"}                  # admin batal, dua lainnya utuh

    await d.review_admin()
    aktif = await d.aktif()
    assert set(aktif) == {"pengaju", "apsm", "admin"} and aktif["admin"].id != admin_lama.id


async def test_mundur_resolusi_ke_investigated_ttd_lama_tidak_tersentuh(db):
    d = await Dunia(db).siap(qty=11)
    await sampai_admin(d)
    await revisi(d, "rsm", d.rsm, FkpStatus.RSM_APPROVAL_RESOLUSI)
    assert (await d.fkp()).status == FkpStatus.INVESTIGATED
    assert set(await d.aktif()) == {"pengaju", "apsm", "admin"}         # RSM belum menandatangani


async def test_penolakan_fkp_mempertahankan_ttd_sebagai_bukti(dunia):
    d = dunia
    await d.submit()
    await d.review_apsm()
    from app.schemas.fkp import RejectRequest
    await d.set_status(FkpStatus.APSM_REVIEWED)
    await fs.reject_fkp(d.fkp_id, RejectRequest(catatan="tolak"), d.admin, "admin_ho", d.db)
    assert (await d.fkp()).status == FkpStatus.REJECTED
    assert set(await d.aktif()) == {"pengaju", "apsm"}


# ─── APSM sebagai pengaju sekaligus reviewer ─────────────────────────────────

async def test_apsm_pengaju_dan_reviewer_satu_ttd_lalu_alur_lanjut(db):
    d = await Dunia(db).siap(pengaju_role="apsm", dengan_outlet=False, apsm_adalah_pengaju=True)
    assert d.pengaju.id == d.apsm.id                        # orang yang sama
    await d.submit()
    aktif = await d.aktif()
    assert set(aktif) == {"pengaju"} and aktif["pengaju"].signer_instansi is None

    await d.review_apsm(user=d.apsm)                      # reviewer = pengaju: tidak menandatangani lagi
    assert (await d.fkp()).status == FkpStatus.APSM_REVIEWED
    assert [s.slot for s in await d.sigs()] == ["pengaju"]      # tetap 1 slot

    await d.review_admin()
    assert set(await d.aktif()) == {"pengaju", "admin"}


async def test_apsm_lain_mereview_fkp_yang_diajukan_apsm_menandatangani_normal(db):
    d = await Dunia(db).siap(pengaju_role="apsm", dengan_outlet=False)
    apsm_lain = await make_user_role(db, "apsm")
    ttd_lain = TtdInput(asset_id=(await buat_aset(db, apsm_lain, "APSM Lain")).id)
    await d.submit()
    await d.review_apsm(user=apsm_lain, ttd=ttd_lain)
    aktif = await d.aktif()
    assert set(aktif) == {"pengaju", "apsm"} and aktif["apsm"].signer_nama_terang == "APSM Lain"


# ─── Pengaju sc_spv / distributor ────────────────────────────────────────────

@pytest.mark.parametrize("role,harapan", [
    ("sc_spv", "SC/SPV"),
    ("distributor", None),     # nama perusahaan dicek terhadap data FKP di bawah
])
async def test_instansi_pengaju_sesuai_role_saat_submit(db, role, harapan):
    d = await Dunia(db).siap(pengaju_role=role, dengan_outlet=False)
    await d.submit()
    sig = (await d.aktif())["pengaju"]
    if harapan:
        assert sig.signer_instansi == harapan
    else:
        assert sig.signer_instansi.startswith("Distributor PT ")


# ─── Perilaku service lama tidak berubah ─────────────────────────────────────

async def test_submit_tanpa_argumen_ttd_masih_kompatibel_dengan_pemanggil_lama(dunia):
    d = dunia
    hasil = await fs.submit_fkp(d.fkp_id, d.pengaju, "outlet", d.db)       # persis cara endpoint lama memanggil
    assert hasil.status == FkpStatus.SUBMITTED
    assert await d.sigs() == []
