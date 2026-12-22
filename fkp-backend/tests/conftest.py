"""
Fixture bersama untuk tes tanda tangan digital (Tahap 1).

Tes yang menyentuh constraint DB (partial unique index, FOR UPDATE, FK RESTRICT,
upsert limiter) WAJIB di PostgreSQL. Database tes dipilih lewat env var:

    TEST_DATABASE_URL=postgresql+asyncpg://user:pass@localhost:5432/fkp_test

Nama database WAJIB mengandung "test": skema di-drop lalu dibuat ulang
(SQLModel.metadata.create_all) sekali per sesi pytest. JANGAN arahkan ke DB nyata.
Folder file (SIGNATURE_DIR/UPLOAD_DIR) selalu diarahkan ke tmp_path.
"""
import base64
import os
import uuid
from io import BytesIO

# Env minimum agar app.core.config.Settings bisa dibuat saat modul app diimpor.
TEST_DB_URL = os.environ.get(
    "TEST_DATABASE_URL", "postgresql+asyncpg://fkp_sakti:Sakt1!@localhost:5432/db_fkp2_test"
)
os.environ.setdefault("DATABASE_URL", TEST_DB_URL)
os.environ.setdefault("DATABASE_URL_SYNC", TEST_DB_URL.replace("+asyncpg", ""))
os.environ.setdefault("SECRET_KEY", "z1aPghNx7zIYNvn0f2tcxF7j3U95pjzbI3zEOAQSD4GOnLcvURH5ndqhcvkLn4kb")
os.environ.setdefault("SUPERADMIN_EMAIL", "superadmin@test.local")
os.environ.setdefault("SUPERADMIN_PASSWORD", "x")
os.environ.setdefault("SUPERADMIN_NAMA", "Super Admin")

import pytest
import pytest_asyncio
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from PIL import Image, ImageDraw
from sqlalchemy import create_engine
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool
from sqlmodel import SQLModel

import app.models  # noqa: F401  (daftarkan semua tabel ke metadata)
from app.core.config import settings
from app.core.database import get_db
from app.core.security import create_access_token, hash_password
from app.models.permission import Permission
from app.models.role import Role, RolePermission
from app.models.user import User

PASSWORD_BENAR = "Rahasia123"
_PASSWORD_HASH = hash_password(PASSWORD_BENAR)  # sekali saja (bcrypt lambat)
PERMISSION_TTD = "signature.manage_own"


# ─── Database ────────────────────────────────────────────────────────────────

@pytest.fixture(scope="session")
def _schema():
    url = make_url(TEST_DB_URL)
    assert "test" in (url.database or ""), (
        f"Nama database tes harus mengandung 'test' (dapat: {url.database!r}). "
        "Skema di-drop; jangan arahkan ke database nyata."
    )
    sync_engine = create_engine(url.set(drivername="postgresql+psycopg2"))
    SQLModel.metadata.drop_all(sync_engine)
    SQLModel.metadata.create_all(sync_engine)
    yield
    sync_engine.dispose()


@pytest_asyncio.fixture
async def engine(_schema):
    eng = create_async_engine(TEST_DB_URL, poolclass=NullPool)
    yield eng
    await eng.dispose()


@pytest.fixture
def session_factory(engine):
    return async_sessionmaker(engine, expire_on_commit=False)


@pytest_asyncio.fixture
async def db(session_factory):
    async with session_factory() as session:
        yield session


# ─── Folder file ─────────────────────────────────────────────────────────────

@pytest.fixture(autouse=True)
def folder_tmp(tmp_path, monkeypatch):
    """SIGNATURE_DIR dan UPLOAD_DIR selalu di folder temporer, terpisah satu sama lain."""
    upload = tmp_path / "uploads"
    sig = tmp_path / "signature_store"
    upload.mkdir()
    monkeypatch.setattr(settings, "UPLOAD_DIR", str(upload))
    monkeypatch.setattr(settings, "SIGNATURE_DIR", str(sig))
    return {"upload": upload, "sig": sig}


# ─── Factory data ────────────────────────────────────────────────────────────

async def get_or_create_permission(session, code=PERMISSION_TTD):
    from sqlmodel import select
    p = (await session.execute(select(Permission).where(Permission.code == code))).scalar_one_or_none()
    if p is None:
        module, _, action = code.partition(".")
        p = Permission(code=code, module=module, action=action, label=code)
        session.add(p)
        await session.commit()
    return p


async def make_role(session, *, beri_permission=True) -> Role:
    role = Role(kode_role=f"outlet_{uuid.uuid4().hex[:10]}", nama_role="Outlet Tes")
    session.add(role)
    await session.commit()
    if beri_permission:
        perm = await get_or_create_permission(session)
        session.add(RolePermission(role_id=role.id, permission_id=perm.id))
        await session.commit()
    return role


async def make_user(session, role: Role | None = None, *, beri_permission=True) -> User:
    role = role or await make_role(session, beri_permission=beri_permission)
    user = User(
        role_id=role.id,
        first_name="Tes",
        email=f"tes-{uuid.uuid4().hex[:10]}@test.local",
        password_hash=_PASSWORD_HASH,
    )
    session.add(user)
    await session.commit()
    user._kode_role = role.kode_role  # untuk membuat JWT di tes
    return user


def auth_header(user: User) -> dict:
    token = create_access_token(
        {"sub": str(user.id), "role": user._kode_role, "email": user.email}
    )
    return {"Authorization": f"Bearer {token}"}


async def make_fkp(session, submitted_by: uuid.UUID):
    """Buat FkpComplaint minimal (butuh Area + Distributor)."""
    from app.models.area import Area
    from app.models.distributor import Distributor
    from app.models.fkp import FkpComplaint

    suffix = uuid.uuid4().hex[:8]
    area = Area(kode_area=f"A{suffix}", nama_area=f"Area {suffix}")
    session.add(area)
    await session.flush()
    dist = Distributor(
        area_id=area.id, kode_distributor=f"D{suffix}",
        nama_perusahaan=f"PT {suffix}", pemilik="Pemilik",
    )
    session.add(dist)
    await session.flush()
    fkp = FkpComplaint(
        nomor_fkp=f"FKP/{suffix}", distributor_id=dist.id, submitted_by=submitted_by,
    )
    session.add(fkp)
    await session.commit()
    return fkp


# ─── Gambar ──────────────────────────────────────────────────────────────────

def png_bytes(img: Image.Image, **kw) -> bytes:
    buf = BytesIO()
    img.save(buf, format="PNG", **kw)
    return buf.getvalue()


def b64(data: bytes, *, data_url: bool = False) -> str:
    s = base64.b64encode(data).decode()
    return f"data:image/png;base64,{s}" if data_url else s


def gambar_ttd(w=300, h=120, *, transparan=True) -> Image.Image:
    """Coretan tinta hitam; latar transparan (kanvas HTML) atau putih opaque (foto/scan)."""
    mode_bg = (0, 0, 0, 0) if transparan else (255, 255, 255, 255)
    img = Image.new("RGBA", (w, h), mode_bg)
    d = ImageDraw.Draw(img)
    d.line([(10, h - 20), (w // 3, 15), (w // 2, h - 15), (w - 15, 20)], fill=(0, 0, 0, 255), width=6)
    return img if transparan else img.convert("RGB")


@pytest.fixture
def png_valid_b64() -> str:
    return b64(png_bytes(gambar_ttd()))


# ─── Aplikasi mini untuk tes endpoint ────────────────────────────────────────

@pytest_asyncio.fixture
async def client(session_factory):
    from app.api.endpoints import signature_assets

    api = FastAPI()
    api.include_router(signature_assets.router, prefix="/api/signature-assets")

    async def override_get_db():
        # Meniru app.core.database.get_db: commit bila sukses, rollback bila exception.
        async with session_factory() as session:
            try:
                yield session
                await session.commit()
            except Exception:
                await session.rollback()
                raise

    api.dependency_overrides[get_db] = override_get_db
    async with AsyncClient(transport=ASGITransport(app=api), base_url="http://test") as c:
        yield c


# ─── Factory Tahap 2 (alur FKP + tanda tangan) ───────────────────────────────

async def get_or_create_role_nama(session, kode_role: str) -> Role:
    """Role dengan NAMA ASLI (outlet, apsm, rsm, ...): logika fkp_service membandingkan nama role."""
    from sqlmodel import select
    r = (await session.execute(select(Role).where(Role.kode_role == kode_role))).scalar_one_or_none()
    if r is None:
        r = Role(kode_role=kode_role, nama_role=kode_role)
        session.add(r)
        await session.commit()
    return r


async def make_user_role(session, kode_role: str) -> User:
    return await make_user(session, await get_or_create_role_nama(session, kode_role))


async def make_produk(session, kemasan="zak"):
    from app.models.product import ProductCatalog
    suffix = uuid.uuid4().hex[:8]
    p = ProductCatalog(kode_produk=f"P{suffix}", nama_produk=f"Produk {suffix}",
                       jenis_kemasan=kemasan, class_="general")
    session.add(p)
    await session.commit()
    return p


async def make_item(session, fkp_id, produk, qty=1, kemasan=None, **kw):
    from app.models.fkp import FkpItem
    it = FkpItem(fkp_id=fkp_id, product_id=produk.id, qty=qty, jenis_kemasan=kemasan,
                 jenis_keluhan="kemasan_rusak", deskripsi_keluhan=kw.pop("deskripsi_keluhan", "Karung sobek"),
                 **kw)
    session.add(it)
    await session.commit()
    return it


async def make_foto_bukti(session, fkp_id, uploader_id):
    from app.models.fkp import FkpAttachment, TipeDokumen
    session.add(FkpAttachment(fkp_id=fkp_id, tipe_dokumen=TipeDokumen.FOTO_KELUHAN, nama_file="a.jpg",
                              url="/uploads/a.jpg", tipe_file="image", uploaded_by=uploader_id))
    await session.commit()


async def make_outlet(session, distributor_id, nama="Toko Maju"):
    from app.models.outlet import Outlet
    suffix = uuid.uuid4().hex[:8]
    o = Outlet(distributor_id=distributor_id, kode_outlet=f"O{suffix}", nama_toko=nama,
               pemilik_toko="Pemilik", tipe_toko="toko")
    session.add(o)
    await session.commit()
    return o


async def make_resolusi(session, fkp_id, dibuat_oleh):
    from app.models.fkp import FkpResolution, TipeResolusi
    session.add(FkpResolution(fkp_id=fkp_id, tipe_resolusi=TipeResolusi.TUKAR_BARANG, dibuat_oleh=dibuat_oleh))
    await session.commit()


async def buat_aset(session, user, nama="Budi Santoso"):
    from app.models.signature import SumberAsetTtd
    from app.services import signature_asset_service as svc
    return await svc.create_asset(session, user, nama, b64(png_bytes(gambar_ttd())), SumberAsetTtd.MANUAL, user.id)


@pytest_asyncio.fixture
async def client_fkp(session_factory):
    """App mini berisi router FKP + kelola ttd (HTTP). get_db meniru get_db asli."""
    from app.api.endpoints import fkp as fkp_endpoints
    from app.api.endpoints import signature_assets
    from app.core.validation_errors import daftarkan_handler_validasi

    api = FastAPI()
    daftarkan_handler_validasi(api)
    api.include_router(fkp_endpoints.router, prefix="/api/fkp")
    api.include_router(signature_assets.router, prefix="/api/signature-assets")

    async def override_get_db():
        async with session_factory() as session:
            try:
                yield session
                await session.commit()
            except Exception:
                await session.rollback()
                raise

    api.dependency_overrides[get_db] = override_get_db
    async with AsyncClient(transport=ASGITransport(app=api), base_url="http://test") as c:
        yield c


@pytest_asyncio.fixture
async def client_publik(session_factory):
    """App mini berisi HANYA router verifikasi publik (tanpa auth). Peer = 127.0.0.1."""
    from app.api.endpoints import public_verifikasi

    api = FastAPI()
    api.include_router(public_verifikasi.router, prefix="/api/public/verifikasi")

    async def override_get_db():
        async with session_factory() as session:
            try:
                yield session
                await session.commit()
            except Exception:
                await session.rollback()
                raise

    api.dependency_overrides[get_db] = override_get_db
    async with AsyncClient(transport=ASGITransport(app=api, client=("127.0.0.1", 40000)),
                           base_url="http://test") as c:
        yield c
