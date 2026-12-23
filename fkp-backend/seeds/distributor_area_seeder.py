"""
Seeder data Area, Distributor & Outlet — FKP SaktiFood.

Mengisi 7 Area (wilayah operasional), user PIC Area (role APSM), seluruh
Distributor di tiap area, dan 2 Outlet dummy per area (untuk testing relasi
Distributor <-> Outlet).

FORMAT KODE (mengikuti app/services/kode_generator.py — sumber kebenaran):
    Area         : A01 .. A07                  (regex ^A\\d{2}$)
    Distributor  : DIST-{kode_area}{nomor:03d} (mis. DIST-A01001, DIST-A07012)
    Outlet       : OTL-{kode_distributor tanpa 'DIST-'}-{nomor:03d}
                   (mis. OTL-A01001-0001; lebar nomor = OUTLET_SEQ_WIDTH) — dibuat lewat generate_kode_outlet(),
                   BUKAN diketik manual di data seeder.
Format lama (AREA-01, DIST-A1-001, ...) TIDAK boleh muncul lagi. Jika database
masih memuat kode berformat lama, seeder berhenti dengan error yang jelas
(audit_database) dan TIDAK menulis apa pun.

PRINSIP:
- Idempotent: semua entitas di-lookup dulu (get-or-create). Yang sudah ada
  TIDAK pernah di-update / ditimpa (alamat, NPWP, telepon, pemilik, koordinat,
  status, area_id, dll tetap seperti di database).
- Satu transaksi untuk seluruh proses: sukses semua -> commit, gagal -> rollback.
- Tambahan: `--dry-run` menjalankan semuanya lalu rollback (hanya laporan).

PENTING — urutan jalan: file ini butuh role 'apsm' & 'outlet' plus user PIC
Outlet (role outlet) yang dibuat di seeds/seeder.py. Jalankan seeds/seeder.py
DULU, baru file ini.

Jalankan dengan:
    python -m seeds.distributor_area_seeder --dry-run   (cek dulu, tidak menyimpan)
    python -m seeds.distributor_area_seeder             (simpan; outlet dummy dilewati)
    python -m seeds.distributor_area_seeder --with-dummy-outlets   (khusus DB kosong)

Catatan data sumber:
1. Nama perusahaan yang berulang (mis. "PT Tujuh Berlian Sakti" 4x di A02)
   diasumsikan cabang berbeda dari grup yang sama -> tetap baris Distributor
   terpisah dengan kode unik (bukan di-dedupe).
2. Data sumber hanya berisi nama perusahaan; field lain placeholder
   ("-" / email dummy). Update manual lewat halaman kelola distributor.
3. Nomor urut distributor = posisi (mulai 1) di list DISTRIBUTORS_BY_AREA.
   JANGAN menyisipkan / mengurutkan ulang di tengah list; tambahkan data baru
   hanya di AKHIR list supaya kode yang sudah tersimpan tidak bergeser.
4. Outlet 100% data dummy, 2 per area, ditautkan ke distributor yang sudah ada.
   Tidak membuat distributor baru. Kode outlet di-generate oleh
   generate_kode_outlet() (max+1 dengan kunci baris distributor), identitas
   idempotency = (distributor_id, nama_toko) atau kode legacy OUT-Ax-nnn.
"""
import asyncio
import re
import sys
import os

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from dotenv import load_dotenv
load_dotenv()

from sqlmodel import select

from app.core.database import AsyncSessionLocal
from app.core.security import hash_password
from app.models.role import Role
from app.models.user import User
from app.models.area import Area
from app.models.distributor import Distributor
from app.models.outlet import Outlet
from app.services.kode_generator import (
    DIST_PREFIX, DIST_SEQ_WIDTH, OUTLET_SEQ_WIDTH, generate_kode_outlet,
)

DEFAULT_PASSWORD = "12345678"
DRY_RUN = "--dry-run" in sys.argv
UPDATE = "--update" in sys.argv

# Outlet dummy (2 per area) hanya berguna di database KOSONG untuk testing relasi.
# Di database yang sudah berisi, outlet dummy lama sudah menjadi baris biasa dan
# bisa sudah di-rename / diedit (kode OUT-Ax-nnn -> OTL-..., nama diubah), sehingga
# seeder tidak bisa lagi mengenalinya dan akan membuat duplikat.
# Aktifkan hanya dengan sengaja: python -m seeds.distributor_area_seeder --with-dummy-outlets
SEED_DUMMY_OUTLETS = "--with-dummy-outlets" in sys.argv

# ─────────────────────────────────────────────────────────────────────────────
# ATURAN KODE (satu-satunya tempat format kode didefinisikan)
# ─────────────────────────────────────────────────────────────────────────────

AREA_CODE_RE = re.compile(r"^A\d{2}$")
DIST_CODE_RE = re.compile(rf"^{DIST_PREFIX}-(A\d{{2}})(\d{{{DIST_SEQ_WIDTH}}})$")
OUTLET_CODE_RE = re.compile(rf"^OTL-A\d{{2}}\d{{3}}-\d{{{OUTLET_SEQ_WIDTH}}}$")


class SeederValidationError(Exception):
    """Data / kode tidak sesuai format standar. Seeding dibatalkan."""


def validate_area_code(area_code: str) -> str:
    if not AREA_CODE_RE.match(area_code or ""):
        raise SeederValidationError(
            f"Kode area '{area_code}' tidak valid. Format standar: A01..A99 (mis. 'A01')."
        )
    return area_code


def build_distributor_code(area_code: str, sequence: int) -> str:
    """('A01', 1) -> 'DIST-A01001' ; ('A07', 12) -> 'DIST-A07012'."""
    validate_area_code(area_code)
    if not 1 <= sequence < 10 ** DIST_SEQ_WIDTH:
        raise SeederValidationError(
            f"Nomor urut distributor {sequence} di luar rentang 1..{10 ** DIST_SEQ_WIDTH - 1} (area {area_code})."
        )
    return f"{DIST_PREFIX}-{area_code}{sequence:0{DIST_SEQ_WIDTH}d}"


def parse_distributor_code(kode: str) -> tuple[str, int]:
    """'DIST-A01001' -> ('A01', 1). Error jika format tidak standar."""
    m = DIST_CODE_RE.match(kode or "")
    if not m:
        raise SeederValidationError(
            f"Kode distributor '{kode}' tidak valid. Format standar: DIST-A01001."
        )
    return m.group(1), int(m.group(2))


# ─────────────────────────────────────────────────────────────────────────────
# 1. DATA AREA (wilayah operasional) — kode standar A01..A07
# ─────────────────────────────────────────────────────────────────────────────

AREAS_DATA = [
    {"kode_area": "A01", "nama_area": "Area 1 - DI Yogyakarta & Jawa Tengah"},
    {"kode_area": "A02", "nama_area": "Area 2 - Jawa Timur, Bali & Nusa Tenggara"},
    {"kode_area": "A03", "nama_area": "Area 3 - DKI Jakarta, Banten & Jawa Barat"},
    {"kode_area": "A04", "nama_area": "Area 4 - Sumatera & sekitarnya"},
    {"kode_area": "A05", "nama_area": "Area 5 - Sulawesi & Papua"},
    {"kode_area": "A06", "nama_area": "Area 6 - Kalimantan"},
    {"kode_area": "A07", "nama_area": "Area 7 - NTT, NTB, Lombok & Bali"},
]

# Estimasi total outlet per area, hanya dicatat di log (tidak diinsert).
AREA_TOTAL_OUTLETS = {
    "A01": 2694,
    "A02": 2939,
    "A03": 4388,
    "A04": 3224,
    "A05": 1877,
    "A06": None,
    "A07": None,
}

# ─────────────────────────────────────────────────────────────────────────────
# 2. DATA USER PIC AREA (role: apsm)
# Format: (kode_area, nama, no_telepon, email)
# Email TIDAK diubah (apsm.areaN@...) supaya cocok dengan user yang sudah ada.
# ─────────────────────────────────────────────────────────────────────────────

AREA_PIC_DATA = [
    ("A01", "Sigit Purwanto", "088239895400", "apsm.area1@saktipangan.co.id"),
    ("A02", "Yulius", "085101242211", "apsm.area2@saktipangan.co.id"),
    ("A03", "Irvan",  "081385304999", "apsm.area3@saktipangan.co.id"),
    ("A04", "Joko",   "081363297988", "apsm.area4@saktipangan.co.id"),
    ("A05", "Yulius", "085101242211", "apsm.area5@saktipangan.co.id"),
    ("A06", "Yulius", "085101242211", "apsm.area6@saktipangan.co.id"),
    ("A07", "Sigit",  "-",            "apsm.area7@saktipangan.co.id"),
]

# ─────────────────────────────────────────────────────────────────────────────
# 3. DATA DISTRIBUTOR PER AREA (hanya nama perusahaan)
# Nomor urut = posisi di list (mulai 1). Tambah data baru HANYA di akhir list.
# ─────────────────────────────────────────────────────────────────────────────

DISTRIBUTORS_BY_AREA = {
    "A01": [
        "CV Bintang Maju",
        "CV Salim Jaya Makmur",
        "CV Berkah Manis Sejahtera",
        "CV Gemilang Sukses Sejati",
        "CV Cipta Sari Mulia",
        "CV Sejati",
        "PT Arkananta Karya Sejahtera",
        "PT Sarana Bogatama",
        "PT Harsindo Mitra Perkasa",
    ],
    "A02": [
        "CV Kendari",
        "PT Trisakti Jaya Indonesia",
        "PT Lumbung Pangan Emas",
        "CV Jaya Distribusindo Abadi",
        "CV Putra Sinar Terang",
        "CV Laju Jaya Cemerlang",
        "PT Optima Prima Metal Sinergi",
        "CV Landahur",
        "PT Tujuh Berlian Sakti",
        "PT Berdikari Putra Jaya Sejahtera",
        "CV Adco Food",
        "PT Tujuh Berlian Sakti",
        "PT Harsindo Mitra Perkasa",
        "Chusnul Ma'at",
        "PT Tujuh Berlian Sakti",
        "PT Tujuh Berlian Sakti",
        "PT Tujuh Berlian Sakti",
        "PT Rumah Papa Supplindo",
        "PT Rumah Papa Supplindo",
        "CV Berkah Lancar Jaya Abadi",
        "CV Laju Jaya Cemerlang",
        "CV Landahur Bojonegoro",              # 022
        "CV Landahur Lamongan",                # 023
        "CV Landahur Tuban",                   # 024
        "PT Tujuh Berlian Sakti Blitar",       # 025
        "PT Tujuh Berlian Sakti Bojonegoro",   # 026
        "PT Tujuh Berlian Sakti Jombang",      # 027
        "PT Tujuh Berlian Sakti Kediri",       # 028
        "PT Tujuh Berlian Sakti Madiun",       # 029
        "PT Tujuh Berlian Sakti Malang",       # 030
        "PT Harsindo Mitra Perkasa Kediri",    # 031
        "CV Amanah Distribusi",                # 032
    ],
    "A03": [
        "PT Sukses Fuji Artha",
        "PT Harsindo Oetama Perkasa",
        "Wisnu Agung Setiawan",
        "PT Tunas Wangi",
        "PT Tugu Wicaksana",
        "PT Jenindo Prakarsa",
        "PT Sukses Fuji Artha",
        "Makota Padma Hijau",
        "PT Sukses Fuji Artha",
        "Bapak Abeng",
        "PT Jenindo Prakarsa",
        "PT Sukses Fuji Artha",
        "PT Jessindo Prakarsa",
        "CV Dodi Jaya",
        "PT Harsindo Mitra Perkasa",
        "PT Harsindo Mitra Perkasa",
        "CV Gunung Mas 138",
        "PT Jenindo Prakarsa",
        "PT Jenindo Prakarsa",
        "PT Berkat Dua Gemilang",
        "CV Surya Karya Pangan",
        "PT Jessindo Prakarsa",
        "PT Jessindo Prakarsa",
        "PT Jessindo Prakarsa",
        "Bogor Jaya Abadi",
        "CV Romeo Jalur",
        "CV Citra Sejati Plastik",
        "PT Dwitunggal Global Perkasa",
        "PT Caturaga Jaya Perkasa",
        "PT Dwitunggal Global Perkasa Bekasi", # 030
        "PT Dwitunggal Global Perkasa Bogor",  # 031
        "PT Jenindo Prakarsa Purwakarta",      # 032
        "PT Jenindo Prakarsa Serang",          # 033
        "PT Jenindo Prakarsa Tangerang",       # 034
        "PT Jenindo Prakarsa Tigaraksa",       # 035
        "PT Jessindo Prakarsa Bogor",          # 036
        "PT Jessindo Prakarsa Cianjur",        # 037
        "PT Jessindo Prakarsa Cirebon",        # 038
        "PT Jessindo Prakarsa Sukabumi",       # 039
        "PT Sukses Fuji Artha Bandung",        # 040
        "PT Sukses Fuji Artha Bogor",          # 041
        "PT Sukses Fuji Artha Karawang",       # 042
        "PT Sukses Fuji Artha Tangerang",      # 043
        "PT Harsindo Mitra Perkasa Bandung",   # 044
        "PT Harsindo Mitra Perkasa Cirebon",   # 045
        "CV Kawans Sukses Mandiri",            # 046
    ],
    "A04": [
        "CV Radja Makmur",
        "CV Sukses Mandiri",
        "CV Anugerah Jaya Tjemerlang",
        "PT Millenium Cakra Abadi",
        "Ardhi Afrianto",
        "PT Kurnia Maju Perkasa",
        "PT Makmur Intii Bersama",
        "PT Mari Jaya Nusantara",
        "PT Sumber Karya Sejati",
        "PT Harsindo Mitra Perkasa",
    ],
    "A05": [
        "CV Megah Mitra Abadi",
        "CV Sadina Anagata Sejahtera",
        "PT Pasifik Sukses Bersama",
    ],
    "A06": [
        "CV Surya Putra",
        "CV Rukun Sukses Makmur",
        "PT Batu Apuh Jaya Perkasa",
        "CV Tunas Megah Karunia",
        "CV Sumber Panganmas",
        "Bapak Yos",
    ],
    "A07": [
        "CV Megajaya Sentosa",
        "PT Sip Artha Bali",
        "PT Ayu Sukses Makmur",
        "CV Resvila",
        "CV Kawan baru",
        "PT Mutiara Indah",
        "PT Tamarin Jaya",
    ],
}

# ─────────────────────────────────────────────────────────────────────────────
# 4. DATA OUTLET (dummy, 2 per area) — kode distributor format standar
# Format: (kode_legacy, nama_toko, pemilik_toko, tipe_toko, kode_distributor,
#          email_user_pic, no_hp, alamat)
# Kolom pertama (OUT-A1-001 dst) HANYA referensi kode LEGACY untuk deteksi outlet
# dummy yang mungkin sudah ada. Kode outlet baru dibuat generate_kode_outlet()
# -> OTL-A01001-001 dst.
# ─────────────────────────────────────────────────────────────────────────────

OUTLETS_DATA = [
    # A01 — DIST-A01001 (CV Bintang Maju) & DIST-A01004 (CV Gemilang Sukses Sejati)
    ("OUT-A1-001", "Toko Berkah Jaya", "Ahmad Berkah", "retail", "DIST-A01001",
     "tokoberkahjaya@saktipangan.co.id", "08211000101", "Jl. Magelang No. 10, Yogyakarta"),
    ("OUT-A1-002", "Warung Marlina",  "Siti Marlina", "grosir", "DIST-A01004",
     "warungmarlina@saktipangan.co.id", "08211000102", "Jl. Solo No. 25, Klaten"),

    # A02 — DIST-A02001 (CV Kendari) & DIST-A02009 (PT Tujuh Berlian Sakti #1)
    ("OUT-A2-001", "Toko Wijaya",     "Bambang Wijaya", "retail", "DIST-A02001",
     "tokowijaya@saktipangan.co.id", "08211000201", "Jl. Ahmad Yani No. 5, Surabaya"),
    ("OUT-A2-002", "Minimart Puspita","Endang Puspita", "retail", "DIST-A02009",
     "minimartpuspita@saktipangan.co.id", "08211000202", "Jl. Diponegoro No. 8, Malang"),

    # A03 — DIST-A03001 (PT Sukses Fuji Artha #1) & DIST-A03014 (CV Dodi Jaya)
    ("OUT-A3-001", "Toko Hartono",    "Rudi Hartono", "grosir", "DIST-A03001",
     "tokohartono@saktipangan.co.id", "08211000301", "Jl. Sudirman No. 12, Jakarta Selatan"),
    ("OUT-A3-002", "Warung Astuti",   "Yuni Astuti",  "retail", "DIST-A03014",
     "warungastuti@saktipangan.co.id", "08211000302", "Jl. Cihampelas No. 20, Bandung"),

    # A04 — DIST-A04001 (CV Radja Makmur) & DIST-A04005 (Ardhi Afrianto)
    ("OUT-A4-001", "Toko Kurniawan",  "Dedi Kurniawan", "retail", "DIST-A04001",
     "tokokurniawan@saktipangan.co.id", "08211000401", "Jl. Sisingamangaraja No. 7, Medan"),
    ("OUT-A4-002", "Grosir Fitriani", "Fitriani",       "grosir", "DIST-A04005",
     "grosirfitriani@saktipangan.co.id", "08211000402", "Jl. Jenderal Sudirman No. 3, Palembang"),

    # A05 — DIST-A05001 (CV Megah Mitra Abadi) & DIST-A05003 (PT Pasifik Sukses Bersama)
    ("OUT-A5-001", "Toko Gunawan",    "Hendra Gunawan", "retail", "DIST-A05001",
     "tokogunawan@saktipangan.co.id", "08211000501", "Jl. Hertasning No. 9, Makassar"),
    ("OUT-A5-002", "Warung Ramadhani","Nia Ramadhani",  "retail", "DIST-A05003",
     "warungramadhani@saktipangan.co.id", "08211000502", "Jl. Yos Sudarso No. 4, Jayapura"),

    # A06 — DIST-A06001 (CV Surya Putra) & DIST-A06004 (CV Tunas Megah Karunia)
    ("OUT-A6-001", "Toko Riyadi",     "Slamet Riyadi", "grosir", "DIST-A06001",
     "tokoriyadi@saktipangan.co.id", "08211000601", "Jl. Ahmad Yani No. 15, Balikpapan"),
    ("OUT-A6-002", "Minimart Sari",   "Wulan Sari",    "retail", "DIST-A06004",
     "minimartsari@saktipangan.co.id", "08211000602", "Jl. Gajah Mada No. 6, Pontianak"),

    # A07 — DIST-A07001 (CV Megajaya Sentosa) & DIST-A07005 (CV Kawan baru)
    ("OUT-A7-001", "Toko Suarta",     "Made Suarta",  "retail", "DIST-A07001",
     "tokosuarta@saktipangan.co.id", "08211000701", "Jl. Gatot Subroto No. 11, Denpasar"),
    ("OUT-A7-002", "Warung Sriani",   "Kadek Sriani", "retail", "DIST-A07005",
     "warungsriani@saktipangan.co.id", "08211000702", "Jl. Sudirman No. 2, Mataram"),
]


# ─────────────────────────────────────────────────────────────────────────────
# VALIDASI
# ─────────────────────────────────────────────────────────────────────────────

def seeded_distributor_codes() -> dict[str, str]:
    """{kode_distributor: nama_perusahaan} dari data sumber, dibentuk lewat build_distributor_code."""
    result: dict[str, str] = {}
    for kode_area, nama_list in DISTRIBUTORS_BY_AREA.items():
        for idx, nama in enumerate(nama_list, start=1):
            result[build_distributor_code(kode_area, idx)] = nama
    return result


def validate_static_data() -> None:
    """Validasi data hardcoded sebelum menyentuh database."""
    area_codes = [a["kode_area"] for a in AREAS_DATA]
    for code in area_codes:
        validate_area_code(code)
    if len(set(area_codes)) != len(area_codes):
        raise SeederValidationError("AREAS_DATA memuat kode_area ganda.")

    for name, keys in (
        ("AREA_TOTAL_OUTLETS", AREA_TOTAL_OUTLETS.keys()),
        ("DISTRIBUTORS_BY_AREA", DISTRIBUTORS_BY_AREA.keys()),
        ("AREA_PIC_DATA", [row[0] for row in AREA_PIC_DATA]),
    ):
        for key in keys:
            validate_area_code(key)
            if key not in area_codes:
                raise SeederValidationError(f"{name} merujuk area '{key}' yang tidak ada di AREAS_DATA.")

    codes = seeded_distributor_codes()
    for row in OUTLETS_DATA:
        kode_out, kode_dist = row[0], row[4]
        parse_distributor_code(kode_dist)
        if kode_dist not in codes:
            raise SeederValidationError(
                f"Outlet '{kode_out}' merujuk distributor '{kode_dist}' yang tidak ada di DISTRIBUTORS_BY_AREA."
            )


async def audit_database(session) -> None:
    """Tolak jalan jika DB masih memuat kode area / distributor berformat lama."""
    rows = (await session.execute(select(Area.kode_area))).scalars().all()
    bad_areas = sorted(k for k in rows if not AREA_CODE_RE.match(k or ""))
    if bad_areas:
        raise SeederValidationError(
            f"Ditemukan {len(bad_areas)} kode area format lama/tidak valid di DB: {bad_areas[:10]}. "
            f"Normalisasi dulu (A01..A07) sebelum seeding."
        )

    rows = (await session.execute(select(Distributor.kode_distributor))).scalars().all()
    bad_dists = sorted(k for k in rows if not DIST_CODE_RE.match(k or ""))
    if bad_dists:
        raise SeederValidationError(
            f"Ditemukan {len(bad_dists)} kode distributor format lama/tidak valid di DB: {bad_dists[:10]}. "
            f"Normalisasi dulu (DIST-A01001) sebelum seeding."
        )

    rows = (await session.execute(select(Outlet.kode_outlet))).scalars().all()
    bad_outlets = sorted(k for k in rows if not OUTLET_CODE_RE.match(k or ""))
    if bad_outlets:
        # Hanya peringatan: outlet lama tidak diubah seeder, tapi perlu migrasi manual.
        print(f"⚠  {len(bad_outlets)} kode outlet di DB tidak berformat standar (OTL-A01001-0001): {bad_outlets[:10]}")


# ─────────────────────────────────────────────────────────────────────────────
# HELPERS
# ─────────────────────────────────────────────────────────────────────────────

async def get_role(session, kode: str):
    result = await session.execute(select(Role).where(Role.kode_role == kode))
    return result.scalar_one_or_none()


async def get_user_by_email(session, email: str):
    result = await session.execute(select(User).where(User.email == email))
    return result.scalar_one_or_none()


async def get_area_by_kode(session, kode: str):
    result = await session.execute(select(Area).where(Area.kode_area == kode))
    return result.scalar_one_or_none()


async def get_distributor_by_kode(session, kode: str):
    result = await session.execute(select(Distributor).where(Distributor.kode_distributor == kode))
    return result.scalar_one_or_none()


# ─────────────────────────────────────────────────────────────────────────────
# SEED FUNCTIONS (tidak ada commit di sini — commit/rollback diputuskan di main())
# ─────────────────────────────────────────────────────────────────────────────

async def seed_areas(session):
    """Get-or-create 7 area. Area yang sudah ada dipakai apa adanya (tidak di-update)."""
    print("\n🗺️  Seeding Areas...")
    for data in AREAS_DATA:
        existing = await get_area_by_kode(session, data["kode_area"])
        if existing:
            if UPDATE and existing.nama_area != data["nama_area"]:
                existing.nama_area = data["nama_area"]
                session.add(existing)
                print(f"   🔄 Area '{data['kode_area']}' diperbarui.")
            else:
                print(f"   ⏭  Area '{data['kode_area']}' sudah ada, skip.")
            continue
        session.add(Area(**data))
        await session.flush()
        total = AREA_TOTAL_OUTLETS.get(data["kode_area"])
        note = f" (~{total} outlet)" if total else ""
        print(f"   ✅ Area '{data['kode_area']} - {data['nama_area']}'{note} dibuat.")


async def seed_area_pic_users(session):
    """Get-or-create user PIC Area (role apsm); set pic_user_id hanya jika masih kosong."""
    print("\n👤 Seeding PIC Area (APSM)...")
    role = await get_role(session, "apsm")
    if not role:
        raise SeederValidationError("Role 'apsm' tidak ditemukan! Jalankan seeds/seeder.py dulu.")

    for kode_area, nama, no_telepon, email in AREA_PIC_DATA:
        user = await get_user_by_email(session, email)
        if not user:
            user = User(
                role_id=role.id,
                first_name=nama,
                email=email,
                password_hash=hash_password(DEFAULT_PASSWORD),
                no_telepon=no_telepon,
                is_active=True,
            )
            session.add(user)
            await session.flush()
            print(f"   ✅ User PIC '{email}' ({nama}) dibuat.")
        elif UPDATE:
            user.first_name = nama
            user.no_telepon = None if no_telepon == "-" else no_telepon
            session.add(user)
            print(f"   🔄 User PIC '{email}' diperbarui.")
        else:
            print(f"   ⏭  User PIC '{email}' sudah ada, skip.")

        area = await get_area_by_kode(session, kode_area)
        if not area:
            print(f"      ❌ Area '{kode_area}' tidak ditemukan, PIC tidak di-assign.")
        elif area.pic_user_id is None:
            area.pic_user_id = user.id
            session.add(area)
            await session.flush()
            print(f"      🔗 '{kode_area}' di-assign ke PIC '{nama}'.")
        else:
            print(f"      ⏭  '{kode_area}' sudah punya PIC, skip assign.")


async def seed_distributors(session):
    """
    Get-or-create distributor. Lookup HANYA lewat kode_distributor standar.
    Distributor yang sudah ada tidak diubah sama sekali (hanya diberi warning
    kalau nama / area di DB berbeda dari data sumber).
    """
    print("\n🏭 Seeding Distributors per Area...")

    total_created = 0
    total_skipped = 0

    for kode_area, nama_list in DISTRIBUTORS_BY_AREA.items():
        # Kunci baris area (sama seperti generate_kode_distributor) agar tidak
        # balapan dengan pembuatan distributor lewat aplikasi di area yang sama.
        area = (await session.execute(
            select(Area).where(Area.kode_area == kode_area).with_for_update()
        )).scalar_one_or_none()
        if not area:
            raise SeederValidationError(f"Area '{kode_area}' tidak ditemukan; tidak bisa membuat distributornya.")

        print(f"\n   [{kode_area}] {area.nama_area}")

        for idx, nama_perusahaan in enumerate(nama_list, start=1):
            kode_dist = build_distributor_code(kode_area, idx)

            existing = await get_distributor_by_kode(session, kode_dist)
            if existing:
                total_skipped += 1
                print(f"      ⏭  '{kode_dist}' ({existing.nama_perusahaan}) sudah ada, skip.")
                if UPDATE and existing.nama_perusahaan != nama_perusahaan:
                    print(f"         🔄 nama '{existing.nama_perusahaan}' -> '{nama_perusahaan}'")
                    existing.nama_perusahaan = nama_perusahaan
                    session.add(existing)
                elif existing.nama_perusahaan != nama_perusahaan:
                    print(f"         ⚠  nama di DB '{existing.nama_perusahaan}' != data sumber "
                          f"'{nama_perusahaan}' (tidak ditimpa — cek urutan list).")
                if existing.area_id != area.id:
                    print(f"         ⚠  '{kode_dist}' berada di area lain di DB (tidak diubah).")
                continue

            session.add(Distributor(
                area_id=area.id,
                kode_distributor=kode_dist,
                nama_perusahaan=nama_perusahaan,
                pemilik="-",
                no_telepon="-",
                email_perusahaan=f"{kode_dist.lower()}@saktipangan.co.id",
                alamat_lengkap="-",
                status="aktif",
            ))
            await session.flush()
            total_created += 1
            print(f"      ✅ '{kode_dist}' - {nama_perusahaan} dibuat.")

    print(f"\n   Ringkasan distributor: {total_created} dibuat, {total_skipped} sudah ada (skip).")


async def seed_outlets(session):
    """
    Get-or-create outlet dummy. Kode outlet dibuat generate_kode_outlet()
    (format OTL-A01001-001). Idempotency:
      1. outlet dengan (distributor_id, nama_toko) sama sudah ada -> skip
      2. outlet dengan kode LEGACY (OUT-A1-001) sudah ada          -> skip (tidak di-rename)
    Tidak membuat distributor baru. PIC hanya di-set jika tidak melanggar aturan
    "1 user = outlet di 1 distributor saja" (validate_pic_distributor_consistency).
    """
    print("\n🏪 Seeding Outlets (dummy)...")

    total_created = 0
    total_skipped = 0

    for kode_legacy, nama_toko, pemilik_toko, tipe_toko, kode_dist, email_pic, no_hp, alamat in OUTLETS_DATA:
        dist = await get_distributor_by_kode(session, kode_dist)
        if not dist:
            print(f"   ❌ Distributor '{kode_dist}' tidak ditemukan, skip outlet '{nama_toko}'.")
            continue

        same = (await session.execute(
            select(Outlet).where(Outlet.distributor_id == dist.id, Outlet.nama_toko == nama_toko)
        )).scalars().first()
        if same and UPDATE:
            same.pemilik_toko = pemilik_toko
            same.tipe_toko = tipe_toko
            same.no_hp = no_hp
            same.alamat_lengkap = alamat
            session.add(same)
            print(f"   🔄 Outlet '{nama_toko}' ({same.kode_outlet}) diperbarui.")
            continue
        if same:
            print(f"   ⏭  Outlet '{nama_toko}' sudah ada di {kode_dist} ({same.kode_outlet}), skip.")
            total_skipped += 1
            continue

        legacy = (await session.execute(
            select(Outlet).where(Outlet.kode_outlet == kode_legacy)
        )).scalar_one_or_none()
        if legacy:
            print(f"   ⏭  Outlet legacy '{kode_legacy}' sudah ada, skip (kode tidak di-rename; migrasi manual bila perlu).")
            total_skipped += 1
            continue

        pic_user_id = None
        pic_user = await get_user_by_email(session, email_pic)
        if not pic_user:
            print(f"   ⚠  User PIC '{email_pic}' tidak ditemukan (jalankan seeds/seeder.py dulu), "
                  f"outlet '{nama_toko}' dibuat tanpa pic_user_id.")
        else:
            konflik = (await session.execute(
                select(Outlet.id).where(
                    Outlet.pic_user_id == pic_user.id,
                    Outlet.distributor_id != dist.id,
                ).limit(1)
            )).first()
            if konflik:
                print(f"   ⚠  PIC '{email_pic}' sudah PIC outlet di distributor lain, "
                      f"outlet '{nama_toko}' dibuat tanpa pic_user_id.")
            else:
                pic_user_id = pic_user.id

        try:
            kode_out = await generate_kode_outlet(session, dist.id)
        except ValueError as exc:
            raise SeederValidationError(str(exc))

        session.add(Outlet(
            distributor_id=dist.id,
            kode_outlet=kode_out,
            nama_toko=nama_toko,
            pemilik_toko=pemilik_toko,
            tipe_toko=tipe_toko,
            no_hp=no_hp,
            alamat_lengkap=alamat,
            pic_user_id=pic_user_id,
            status="aktif",
        ))
        await session.flush()   # supaya generate berikutnya melihat kode ini
        total_created += 1
        print(f"   ✅ Outlet '{kode_out} - {nama_toko}' dibuat (dist: {kode_dist}).")

    print(f"\n   Ringkasan outlet: {total_created} dibuat, {total_skipped} sudah ada (skip).")


# ─────────────────────────────────────────────────────────────────────────────
# SUMMARY & MAIN
# ─────────────────────────────────────────────────────────────────────────────

def print_summary():
    print("\n" + "=" * 60)
    print("  📋 RINGKASAN DATA SUMBER AREA & DISTRIBUTOR")
    print("=" * 60)
    print(f"  Password semua akun PIC Area : {DEFAULT_PASSWORD}")
    print("-" * 60)
    for kode_area, nama, no_telepon, email in AREA_PIC_DATA:
        area_desc = next(a["nama_area"] for a in AREAS_DATA if a["kode_area"] == kode_area)
        jumlah_dist = len(DISTRIBUTORS_BY_AREA.get(kode_area, []))
        jumlah_outlet = sum(1 for o in OUTLETS_DATA if parse_distributor_code(o[4])[0] == kode_area)
        print(f"  {area_desc}")
        print(f"    PIC   : {nama} ({no_telepon}) - {email}")
        print(f"    Distributor di data sumber: {jumlah_dist}")
        print(f"    Outlet dummy di data sumber: {jumlah_outlet}")
    print("=" * 60)
    print("  ⚠️  Field pemilik/no_telepon/alamat/email distributor baru masih")
    print("      placeholder ('-' / email dummy). Update manual setelah data asli ada.")
    print("  ⚠️  Outlet di atas 100% dummy — hanya untuk testing relasi Distributor↔Outlet.")
    print("=" * 60)


async def main():
    print("=" * 60)
    print("  FKP SaktiFood — Area, Distributor & Outlet Seeder")
    if DRY_RUN:
        print("  MODE DRY-RUN: semua perubahan akan di-rollback")
    print("=" * 60)

    validate_static_data()

    async with AsyncSessionLocal() as session:
        try:
            await audit_database(session)
            await seed_areas(session)
            await seed_area_pic_users(session)
            await seed_distributors(session)
            if SEED_DUMMY_OUTLETS:
                await seed_outlets(session)
            else:
                print("\n🏪 Seeding Outlets (dummy) dilewati (aktifkan dengan --with-dummy-outlets).")

            if DRY_RUN:
                await session.rollback()
                print("\n  ↩️  DRY-RUN: tidak ada yang disimpan.")
            else:
                await session.commit()
                print("\n  💾 Commit berhasil.")
        except Exception:
            await session.rollback()
            print("\n  ❌ Terjadi error — seluruh perubahan di-rollback.")
            raise

    print_summary()
    print("\n  ✅ Selesai!")
    print("=" * 60)


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except SeederValidationError as exc:
        print(f"\n  ❌ VALIDASI GAGAL: {exc}")
        sys.exit(1)