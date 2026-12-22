"""Service aset ttd di PostgreSQL: batas 5, race condition, nonaktifkan, integritas file."""
import asyncio
import hashlib

import pytest
from fastapi import HTTPException
from sqlmodel import select

from app.models.signature import StatusAsetTtd, SumberAsetTtd, UserSignatureAsset
from app.services import signature_asset_service as svc
from tests.conftest import b64, gambar_ttd, make_user, png_bytes

pytestmark = pytest.mark.asyncio


async def buat(db, user, nama="Budi Santoso", png=None, **kw):
    return await svc.create_asset(
        db, user, nama, png or b64(png_bytes(gambar_ttd())),
        kw.pop("sumber", SumberAsetTtd.MANUAL), user.id, **kw
    )


# ─── Penyimpanan ─────────────────────────────────────────────────────────────

async def test_create_asset_menyimpan_baris_dan_file(db, folder_tmp):
    user = await make_user(db)
    a = await buat(db, user, "  Budi   Santoso ")

    assert a.nama_terang == "Budi Santoso"
    assert a.status == StatusAsetTtd.ACTIVE and a.sumber == SumberAsetTtd.MANUAL
    assert a.created_by == user.id and a.user_id == user.id
    assert a.file_path == f"{user.id}/{a.id}.png"           # path RELATIF, id dari server

    f = folder_tmp["sig"] / a.file_path
    assert f.is_file()
    assert hashlib.sha256(f.read_bytes()).hexdigest() == a.file_hash


async def test_file_aset_di_signature_dir_dan_bukan_di_bawah_upload_dir(db, folder_tmp):
    user = await make_user(db)
    a = await buat(db, user)
    path = svc.resolve_asset_path(a)
    sig, upload = folder_tmp["sig"].resolve(), folder_tmp["upload"].resolve()
    assert sig in path.parents
    assert upload not in path.parents and path != upload
    assert not list(upload.rglob("*"))  # tidak ada file apa pun di UPLOAD_DIR


async def test_tidak_ada_file_temp_tersisa(db, folder_tmp):
    user = await make_user(db)
    a = await buat(db, user)
    assert [p.name for p in (folder_tmp["sig"] / str(user.id)).iterdir()] == [f"{a.id}.png"]


async def test_nama_dan_gambar_divalidasi_sebelum_menyentuh_db(db, folder_tmp):
    user = await make_user(db)
    with pytest.raises(HTTPException):
        await buat(db, user, nama="A")
    with pytest.raises(HTTPException):
        await buat(db, user, png="bukan-png")
    assert await svc.list_assets(db, user.id) == []
    assert not folder_tmp["sig"].exists() or not list(folder_tmp["sig"].rglob("*.png"))


# ─── Batas 5 aset aktif ──────────────────────────────────────────────────────

async def test_batas_5_aset_aktif_dan_nonaktifkan_membuka_slot(db):
    user = await make_user(db)
    ids = [(await buat(db, user, f"Karyawan {i}")).id for i in range(5)]
    with pytest.raises(HTTPException) as e:
        await buat(db, user, "Karyawan 6")
    assert e.value.status_code == 400 and "Nonaktifkan" in e.value.detail

    await svc.nonaktifkan_asset(db, user, ids[0])
    baru = await buat(db, user, "Karyawan 6")
    assert baru.status == StatusAsetTtd.ACTIVE
    assert len(await svc.list_assets(db, user.id)) == 5


async def test_batas_5_berlaku_per_user(db):
    u1, u2 = await make_user(db), await make_user(db)
    for i in range(5):
        await buat(db, u1, f"Karyawan {i}")
    assert await buat(db, u2, "Orang Lain")  # tidak terpengaruh akun lain


async def test_race_dua_create_bersamaan_pada_user_dengan_4_aset_tepat_satu_berhasil(
    db, session_factory, folder_tmp
):
    user = await make_user(db)
    for i in range(4):
        await buat(db, user, f"Karyawan {i}")
    png = b64(png_bytes(gambar_ttd()))

    async def coba(nama):
        async with session_factory() as s:  # session/koneksi TERPISAH
            return await svc.create_asset(s, user, nama, png, SumberAsetTtd.MANUAL, user.id)

    hasil = await asyncio.gather(coba("Pesaing A"), coba("Pesaing B"), return_exceptions=True)

    berhasil = [h for h in hasil if isinstance(h, UserSignatureAsset)]
    gagal = [h for h in hasil if isinstance(h, HTTPException)]
    assert len(berhasil) == 1 and len(gagal) == 1, hasil
    assert gagal[0].status_code == 400

    async with session_factory() as s:
        aktif = (await s.execute(
            select(UserSignatureAsset).where(
                UserSignatureAsset.user_id == user.id,
                UserSignatureAsset.status == StatusAsetTtd.ACTIVE)
        )).scalars().all()
    assert len(aktif) == 5
    assert len(list((folder_tmp["sig"] / str(user.id)).glob("*.png"))) == 5  # tak ada file yatim


async def test_race_banyak_request_bersamaan_tidak_pernah_melebihi_5(db, session_factory):
    user = await make_user(db)
    png = b64(png_bytes(gambar_ttd()))

    async def coba(i):
        async with session_factory() as s:
            return await svc.create_asset(s, user, f"Karyawan {i}", png, SumberAsetTtd.MANUAL, user.id)

    hasil = await asyncio.gather(*[coba(i) for i in range(8)], return_exceptions=True)
    assert sum(isinstance(h, UserSignatureAsset) for h in hasil) == 5
    assert sum(isinstance(h, HTTPException) for h in hasil) == 3
    assert not [h for h in hasil if isinstance(h, Exception) and not isinstance(h, HTTPException)]


# ─── Nonaktifkan ─────────────────────────────────────────────────────────────

async def test_nonaktifkan_file_tetap_ada_di_disk(db, folder_tmp):
    user = await make_user(db)
    a = await buat(db, user)
    path = folder_tmp["sig"] / a.file_path
    isi_sebelum = path.read_bytes()

    hasil = await svc.nonaktifkan_asset(db, user, a.id)

    assert hasil.status == StatusAsetTtd.INACTIVE and hasil.deactivated_at is not None
    assert path.is_file() and path.read_bytes() == isi_sebelum   # TIDAK dihapus / ditimpa
    assert svc.load_asset_bytes(hasil) == isi_sebelum            # masih bisa dirender ulang
    assert await svc.list_assets(db, user.id) == []
    assert len(await svc.list_assets(db, user.id, hanya_aktif=False)) == 1


async def test_hanya_pemilik_yang_bisa_nonaktifkan_lainnya_404(db):
    pemilik, orang_lain = await make_user(db), await make_user(db)
    a = await buat(db, pemilik)

    with pytest.raises(HTTPException) as e:
        await svc.nonaktifkan_asset(db, orang_lain, a.id)
    assert e.value.status_code == 404

    import uuid
    with pytest.raises(HTTPException) as e2:                      # tidak ada: respons sama
        await svc.nonaktifkan_asset(db, pemilik, uuid.uuid4())
    assert e2.value.status_code == 404 and e2.value.detail == e.value.detail

    await db.refresh(a)
    assert a.status == StatusAsetTtd.ACTIVE                       # tidak berubah


async def test_nonaktifkan_dua_kali_kedua_404(db):
    user = await make_user(db)
    a = await buat(db, user)
    await svc.nonaktifkan_asset(db, user, a.id)
    with pytest.raises(HTTPException) as e:
        await svc.nonaktifkan_asset(db, user, a.id)
    assert e.value.status_code == 404


async def test_tidak_ada_fungsi_modul_yang_menghapus_file_aset_terdaftar():
    """Tidak ada os.remove/unlink/rmtree/shutil selain pembersihan file BARU yang gagal didaftarkan."""
    import inspect
    sumber = inspect.getsource(svc)
    assert "rmtree" not in sumber and "os.remove" not in sumber and "shutil" not in sumber
    # satu-satunya unlink: _hapus_file_baru (file baru gagal commit) dan temp file atomik
    assert sumber.count("os.unlink") == 2


async def test_gagal_commit_menghapus_file_baru_saja(db, folder_tmp, monkeypatch):
    user = await make_user(db)
    lama = await buat(db, user, "Karyawan Lama")
    file_lama = folder_tmp["sig"] / lama.file_path
    user_id = user.id

    async def commit_gagal():
        raise RuntimeError("DB mati")

    with monkeypatch.context() as m:  # context: jangan membatalkan patch fixture folder_tmp
        m.setattr(db, "commit", commit_gagal)
        with pytest.raises(RuntimeError, match="DB mati"):
            await buat(db, user, "Karyawan Baru")

    pngs = list((folder_tmp["sig"] / str(user_id)).glob("*.png"))
    assert pngs == [file_lama]                                    # hanya file baru yang dibersihkan
    assert file_lama.is_file()


# ─── Path dan integritas ─────────────────────────────────────────────────────

async def test_resolve_asset_path_menolak_path_traversal(db):
    user = await make_user(db)
    a = await buat(db, user)
    for jahat in ("../../etc/passwd", "../signature_store_lain/x.png", "/etc/passwd",
                  f"{user.id}/../../x.png", f"{user.id}/../.."):
        a.file_path = jahat
        with pytest.raises(svc.SignatureAssetError):
            svc.resolve_asset_path(a)
        with pytest.raises(svc.SignatureAssetError):
            svc.load_asset_bytes(a)


async def test_resolve_asset_path_menolak_symlink_keluar(db, folder_tmp, tmp_path):
    user = await make_user(db)
    a = await buat(db, user)
    luar = tmp_path / "di_luar"
    luar.mkdir()
    (luar / "x.png").write_bytes(b"rahasia")
    link = folder_tmp["sig"] / str(user.id) / "link.png"
    link.symlink_to(luar / "x.png")
    a.file_path = f"{user.id}/link.png"
    with pytest.raises(svc.SignatureAssetError):
        svc.resolve_asset_path(a)


async def test_resolve_asset_path_menerima_path_sah(db, folder_tmp):
    user = await make_user(db)
    a = await buat(db, user)
    assert svc.resolve_asset_path(a) == (folder_tmp["sig"] / a.file_path).resolve()


async def test_load_asset_bytes_mendeteksi_file_diubah(db, folder_tmp, caplog):
    user = await make_user(db)
    a = await buat(db, user)
    (folder_tmp["sig"] / a.file_path).write_bytes(b"\x89PNG diganti penyerang")

    with caplog.at_level("ERROR"):
        with pytest.raises(svc.SignatureAssetError):
            svc.load_asset_bytes(a)
        with pytest.raises(svc.SignatureAssetError):
            svc.load_asset_base64(a)
    assert any("TIDAK COCOK" in r.message for r in caplog.records)


async def test_load_asset_bytes_file_hilang(db, folder_tmp):
    user = await make_user(db)
    a = await buat(db, user)
    (folder_tmp["sig"] / a.file_path).unlink()
    with pytest.raises(svc.SignatureAssetError):
        svc.load_asset_bytes(a)


async def test_load_asset_base64_roundtrip(db, folder_tmp):
    import base64
    user = await make_user(db)
    a = await buat(db, user)
    assert base64.b64decode(svc.load_asset_base64(a)) == (folder_tmp["sig"] / a.file_path).read_bytes()
