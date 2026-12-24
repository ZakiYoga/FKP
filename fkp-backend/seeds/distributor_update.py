"""
Koreksi data Distributor tertentu (typo nama, email, dll) — FKP SaktiFood.

Hanya baris yang ada di KOREKSI yang diubah, dicari lewat kode_distributor,
dan hanya field yang ditulis yang diganti.

Field yang boleh:
    nama_perusahaan, pemilik, no_telepon, email_perusahaan, alamat_lengkap
        -> tabel Distributor
    email_login
        -> email akun user utama (role 'distributor') milik distributor tsb

Jika nama_perusahaan diganti, first_name akun utama ikut diganti, asalkan
masih sama dengan nama lama. Email login TIDAK ikut berubah otomatis.

Setelah mengoreksi nama, perbaiki juga DISTRIBUTORS_BY_AREA di
distributor_area_seeder.py (posisi di list jangan digeser), supaya
`--update` tidak mengembalikan nama lama.

Cara pakai (dari folder fkp-backend):
    python -m seeds.distributor_update            # dry-run, tidak menyimpan
    python -m seeds.distributor_update --apply    # simpan
"""
import asyncio
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from dotenv import load_dotenv
load_dotenv()

from sqlmodel import select

import app.models  # noqa: F401
from app.core.database import AsyncSessionLocal
from app.models.distributor import Distributor, DistributorUser
from app.models.role import Role
from app.models.user import User

APPLY = "--apply" in sys.argv

FIELD_DISTRIBUTOR = {
    "nama_perusahaan", "pemilik", "no_telepon", "email_perusahaan", "alamat_lengkap",
}

# Isi di sini. Cek dulu nilainya sebelum --apply.
KOREKSI = {
    "DIST-A04007": {"nama_perusahaan": "PT Makmur Inti Bersama"},
    # "DIST-A01001": {
    #     "email_perusahaan": "admin@contoh.co.id",
    #     "email_login": "bintangmaju@saktipangan.co.id",
    # },
}


async def get_akun_utama(db, distributor_id):
    result = await db.execute(
        select(User)
        .join(DistributorUser, DistributorUser.user_id == User.id)
        .join(Role, Role.id == User.role_id)
        .where(
            DistributorUser.distributor_id == distributor_id,
            DistributorUser.is_primary == True,  # noqa: E712
            Role.kode_role == "distributor",
        )
    )
    return result.scalars().all()


async def koreksi_satu(db, kode: str, data: dict):
    tidak_dikenal = set(data) - FIELD_DISTRIBUTOR - {"email_login"}
    if tidak_dikenal:
        raise ValueError(f"{kode}: field tidak dikenal {sorted(tidak_dikenal)}")

    dist = (await db.execute(
        select(Distributor).where(Distributor.kode_distributor == kode)
    )).scalar_one_or_none()
    if not dist:
        raise ValueError(f"Distributor '{kode}' tidak ditemukan.")

    akun = await get_akun_utama(db, dist.id)
    nama_lama = dist.nama_perusahaan
    print(f"\n{kode} ({nama_lama})")

    for field in FIELD_DISTRIBUTOR & set(data):
        lama, baru = getattr(dist, field), data[field].strip()
        if field == "email_perusahaan":
            baru = baru.lower()
        if lama != baru:
            setattr(dist, field, baru)
            print(f"   {field}: '{lama}' -> '{baru}'")
    db.add(dist)

    if dist.nama_perusahaan != nama_lama:
        for user in akun:
            if user.first_name == nama_lama[:100]:
                user.first_name = dist.nama_perusahaan[:100]
                db.add(user)
                print(f"   first_name akun '{user.email}' ikut diganti")

    if "email_login" in data:
        if len(akun) != 1:
            raise ValueError(f"{kode}: akun utama ada {len(akun)}, harus tepat 1. Cek manual.")
        user, baru = akun[0], data["email_login"].strip().lower()
        if user.email != baru:
            dipakai = (await db.execute(
                select(User).where(User.email == baru)
            )).scalar_one_or_none()
            if dipakai:
                raise ValueError(f"{kode}: email '{baru}' sudah dipakai akun lain.")
            print(f"   email_login: '{user.email}' -> '{baru}'")
            user.email = baru
            db.add(user)

    await db.flush()


async def main():
    """Terapkan KOREKSI dalam satu transaksi; commit hanya jika --apply."""
    async with AsyncSessionLocal() as db:
        for kode, data in KOREKSI.items():
            await koreksi_satu(db, kode, data)

        if APPLY:
            await db.commit()
            print("\nDisimpan.")
        else:
            await db.rollback()
            print("\nDRY-RUN: tidak ada yang disimpan.")


if __name__ == "__main__":
    asyncio.run(main())
