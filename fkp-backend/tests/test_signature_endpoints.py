"""Endpoint /api/signature-assets (HTTP, PostgreSQL)."""
import uuid
from unittest.mock import MagicMock

import pytest
import pytest_asyncio
from sqlalchemy import text

from app.services import password_confirm_service as pcs
from tests.conftest import PASSWORD_BENAR, auth_header, make_user

pytestmark = pytest.mark.asyncio

BASE = "/api/signature-assets"
KEYS_RESPONSE = {"id", "nama_terang", "sumber", "status", "created_at"}


@pytest_asyncio.fixture
async def user(db):
    return await make_user(db)


def body_create(png, nama="Budi Santoso", password=PASSWORD_BENAR):
    return {"nama_terang": nama, "png_base64": png, "password_konfirmasi": password}


async def tambah(client, user, png, nama="Budi Santoso"):
    r = await client.post(f"{BASE}/", json=body_create(png, nama), headers=auth_header(user))
    assert r.status_code == 201, r.text
    return r.json()


# ─── Buat & daftar ───────────────────────────────────────────────────────────

async def test_create_201_dan_response_tanpa_file_path_hash(client, user, png_valid_b64):
    r = await client.post(f"{BASE}/", json=body_create(png_valid_b64, "  Budi   Santoso "),
                          headers=auth_header(user))
    assert r.status_code == 201
    j = r.json()
    assert set(j) == KEYS_RESPONSE                       # nama field: nama_terang
    assert j["nama_terang"] == "Budi Santoso"
    assert j["sumber"] == "manual" and j["status"] == "active"
    assert "file_path" not in j and "file_hash" not in j
    assert str(user.id) not in r.text                    # tidak membocorkan path


async def test_me_hanya_aset_aktif_milik_sendiri(client, db, user, png_valid_b64):
    lain = await make_user(db)
    a1 = await tambah(client, user, png_valid_b64, "Karyawan Satu")
    a2 = await tambah(client, user, png_valid_b64, "Karyawan Dua")
    await tambah(client, lain, png_valid_b64, "Milik Orang Lain")
    await client.post(f"{BASE}/{a2['id']}/nonaktifkan",
                      json={"password_konfirmasi": PASSWORD_BENAR}, headers=auth_header(user))

    r = await client.get(f"{BASE}/me", headers=auth_header(user))
    assert r.status_code == 200
    assert [x["id"] for x in r.json()] == [a1["id"]]
    assert all(set(x) == KEYS_RESPONSE for x in r.json())
    assert "file_path" not in r.text and "file_hash" not in r.text


async def test_create_melebihi_5_aset_aktif_400(client, user, png_valid_b64):
    for i in range(5):
        await tambah(client, user, png_valid_b64, f"Karyawan {i}")
    r = await client.post(f"{BASE}/", json=body_create(png_valid_b64, "Karyawan 6"),
                          headers=auth_header(user))
    assert r.status_code == 400 and "Nonaktifkan" in r.json()["detail"]


async def test_create_gambar_atau_nama_tidak_valid_400(client, user, png_valid_b64):
    r = await client.post(f"{BASE}/", json=body_create("bukan-png"), headers=auth_header(user))
    assert r.status_code == 400
    r = await client.post(f"{BASE}/", json=body_create(png_valid_b64, nama="Al"), headers=auth_header(user))
    assert r.status_code == 400


# ─── Password: 403, bukan 401 ────────────────────────────────────────────────

async def test_create_password_salah_403_bukan_401(client, user, png_valid_b64):
    r = await client.post(f"{BASE}/", json=body_create(png_valid_b64, password="salah-total"),
                          headers=auth_header(user))
    assert r.status_code == 403
    assert r.json()["detail"] == "Password konfirmasi salah."
    assert "WWW-Authenticate" not in r.headers          # bukan tantangan 401
    assert (await client.get(f"{BASE}/me", headers=auth_header(user))).json() == []  # tidak terbuat


async def test_nonaktifkan_password_salah_403(client, user, png_valid_b64):
    a = await tambah(client, user, png_valid_b64)
    r = await client.post(f"{BASE}/{a['id']}/nonaktifkan",
                          json={"password_konfirmasi": "salah-total"}, headers=auth_header(user))
    assert r.status_code == 403 and r.json()["detail"] == "Password konfirmasi salah."
    assert len((await client.get(f"{BASE}/me", headers=auth_header(user))).json()) == 1


async def test_nonaktifkan_pemilik_berhasil(client, user, png_valid_b64):
    a = await tambah(client, user, png_valid_b64)
    r = await client.post(f"{BASE}/{a['id']}/nonaktifkan",
                          json={"password_konfirmasi": PASSWORD_BENAR}, headers=auth_header(user))
    assert r.status_code == 200
    assert r.json()["status"] == "inactive" and set(r.json()) == KEYS_RESPONSE
    assert (await client.get(f"{BASE}/me", headers=auth_header(user))).json() == []


# ─── Non-pemilik: 404 TANPA memeriksa password ───────────────────────────────

async def test_nonpemilik_nonaktifkan_404_tanpa_memeriksa_password(
    client, db, session_factory, user, png_valid_b64, monkeypatch
):
    penyerang = await make_user(db)
    a = await tambah(client, user, png_valid_b64)

    mock = MagicMock(return_value=True)
    monkeypatch.setattr(pcs, "verify_password", mock)

    # password SALAH + bukan pemilik -> tetap 404 (bukan 403)
    r = await client.post(f"{BASE}/{a['id']}/nonaktifkan",
                          json={"password_konfirmasi": "salah-total"}, headers=auth_header(penyerang))
    assert r.status_code == 404
    mock.assert_not_called()                                  # bcrypt tidak dijalankan

    # dan tidak ada hitungan gagal untuk penyerang (password tidak diuji sama sekali)
    async with session_factory() as s:
        n = (await s.execute(text("select count(*) from auth_attempt_limits where key = :k"),
                             {"k": pcs.key_konfirmasi_password(penyerang.id)})).scalar_one()
    assert n == 0

    # respons identik dengan aset yang memang tidak ada (tidak bisa enumerasi)
    r2 = await client.post(f"{BASE}/{uuid.uuid4()}/nonaktifkan",
                           json={"password_konfirmasi": "x"}, headers=auth_header(penyerang))
    assert r2.status_code == 404 and r2.json() == r.json()

    # aset korban tidak berubah
    assert len((await client.get(f"{BASE}/me", headers=auth_header(user))).json()) == 1


# ─── Preview ─────────────────────────────────────────────────────────────────

async def test_preview_pemilik_200_png_dengan_header_aman(client, user, png_valid_b64):
    a = await tambah(client, user, png_valid_b64)
    r = await client.get(f"{BASE}/{a['id']}/preview", headers=auth_header(user))
    assert r.status_code == 200
    assert r.headers["content-type"] == "image/png"
    assert r.headers["cache-control"] == "private, no-store"
    assert r.headers["x-content-type-options"] == "nosniff"
    assert r.content.startswith(b"\x89PNG\r\n\x1a\n")


async def test_preview_user_lain_404(client, db, user, png_valid_b64):
    lain = await make_user(db)
    a = await tambah(client, user, png_valid_b64)
    r = await client.get(f"{BASE}/{a['id']}/preview", headers=auth_header(lain))
    assert r.status_code == 404
    assert not r.content.startswith(b"\x89PNG")


async def test_preview_aset_nonaktif_404(client, user, png_valid_b64):
    a = await tambah(client, user, png_valid_b64)
    await client.post(f"{BASE}/{a['id']}/nonaktifkan",
                      json={"password_konfirmasi": PASSWORD_BENAR}, headers=auth_header(user))
    assert (await client.get(f"{BASE}/{a['id']}/preview", headers=auth_header(user))).status_code == 404


async def test_preview_aset_tidak_ada_404_dan_id_rusak_422(client, user):
    assert (await client.get(f"{BASE}/{uuid.uuid4()}/preview", headers=auth_header(user))).status_code == 404
    assert (await client.get(f"{BASE}/bukan-uuid/preview", headers=auth_header(user))).status_code == 422


async def test_preview_file_diubah_500_tanpa_bocor_detail(client, user, png_valid_b64, folder_tmp):
    a = await tambah(client, user, png_valid_b64)
    f = next((folder_tmp["sig"] / str(user.id)).glob("*.png"))
    f.write_bytes(b"\x89PNG diubah")
    r = await client.get(f"{BASE}/{a['id']}/preview", headers=auth_header(user))
    assert r.status_code == 500
    assert "hash" not in r.text.lower() and str(folder_tmp["sig"]) not in r.text


# ─── Rate limit via endpoint ─────────────────────────────────────────────────

async def test_lima_kegagalan_lalu_429_bahkan_untuk_password_benar(client, user, png_valid_b64, monkeypatch):
    for i in range(5):
        r = await client.post(f"{BASE}/", json=body_create(png_valid_b64, password=f"salah-{i}"),
                              headers=auth_header(user))
        assert r.status_code == 403, (i, r.text)       # tercatat walau request berakhir 403

    spy = MagicMock(wraps=pcs.verify_password)
    monkeypatch.setattr(pcs, "verify_password", spy)
    r = await client.post(f"{BASE}/", json=body_create(png_valid_b64), headers=auth_header(user))
    assert r.status_code == 429
    assert 1 <= int(r.headers["Retry-After"]) <= 15 * 60
    spy.assert_not_called()                              # 429 tanpa bcrypt

    # hitungan dibagi antar endpoint (key per user)
    a_id = uuid.uuid4()
    r = await client.post(f"{BASE}/{a_id}/nonaktifkan", json={"password_konfirmasi": PASSWORD_BENAR},
                          headers=auth_header(user))
    assert r.status_code == 404                          # kepemilikan dicek lebih dulu


async def test_429_pada_nonaktifkan_milik_sendiri_setelah_lima_gagal(client, user, png_valid_b64):
    a = await tambah(client, user, png_valid_b64)
    for _ in range(5):
        r = await client.post(f"{BASE}/{a['id']}/nonaktifkan",
                              json={"password_konfirmasi": "salah-total"}, headers=auth_header(user))
        assert r.status_code == 403
    r = await client.post(f"{BASE}/{a['id']}/nonaktifkan",
                          json={"password_konfirmasi": PASSWORD_BENAR}, headers=auth_header(user))
    assert r.status_code == 429 and "Retry-After" in r.headers
    assert len((await client.get(f"{BASE}/me", headers=auth_header(user))).json()) == 1


async def test_password_benar_mereset_hitungan_gagal(client, user, png_valid_b64):
    for _ in range(4):
        await client.post(f"{BASE}/", json=body_create(png_valid_b64, password="salah"),
                          headers=auth_header(user))
    assert (await client.post(f"{BASE}/", json=body_create(png_valid_b64),
                              headers=auth_header(user))).status_code == 201   # reset
    for _ in range(4):                                                         # mulai dari 0 lagi
        r = await client.post(f"{BASE}/", json=body_create(png_valid_b64, password="salah"),
                              headers=auth_header(user))
        assert r.status_code == 403


async def test_kunci_satu_user_tidak_mempengaruhi_user_lain(client, db, user, png_valid_b64):
    lain = await make_user(db)
    for _ in range(5):
        await client.post(f"{BASE}/", json=body_create(png_valid_b64, password="salah"),
                          headers=auth_header(user))
    assert (await client.post(f"{BASE}/", json=body_create(png_valid_b64),
                              headers=auth_header(user))).status_code == 429
    assert (await client.post(f"{BASE}/", json=body_create(png_valid_b64),
                              headers=auth_header(lain))).status_code == 201


# ─── Permission & auth ───────────────────────────────────────────────────────

async def test_tanpa_permission_403_di_semua_endpoint(client, db, png_valid_b64):
    tanpa = await make_user(db, beri_permission=False)
    h = auth_header(tanpa)
    assert (await client.get(f"{BASE}/me", headers=h)).status_code == 403
    assert (await client.post(f"{BASE}/", json=body_create(png_valid_b64), headers=h)).status_code == 403
    assert (await client.post(f"{BASE}/{uuid.uuid4()}/nonaktifkan",
                              json={"password_konfirmasi": PASSWORD_BENAR}, headers=h)).status_code == 403
    assert (await client.get(f"{BASE}/{uuid.uuid4()}/preview", headers=h)).status_code == 403


async def test_tanpa_token_ditolak(client):
    assert (await client.get(f"{BASE}/me")).status_code in (401, 403)
    assert (await client.get(f"{BASE}/{uuid.uuid4()}/preview")).status_code in (401, 403)


async def test_body_tanpa_password_konfirmasi_422(client, user, png_valid_b64):
    r = await client.post(f"{BASE}/", json={"nama_terang": "Budi Santoso", "png_base64": png_valid_b64},
                          headers=auth_header(user))
    assert r.status_code == 422
