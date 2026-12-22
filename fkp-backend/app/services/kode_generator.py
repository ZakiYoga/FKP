import re
import uuid

from sqlalchemy import Integer, cast, func
from sqlalchemy.ext.asyncio import AsyncSession
from sqlmodel import select

from app.models.area import Area
from app.models.distributor import Distributor
from app.models.outlet import Outlet

DIST_PREFIX = "DIST"
OUTLET_PREFIX = "OTL"
DIST_SEQ_WIDTH = 3     # DIST-A02|129
OUTLET_SEQ_WIDTH = 4   # OTL-A02129-|0001

_AREA_CODE_RE = re.compile(r"^A\d{2}$")
_DIST_CODE_RE = re.compile(rf"^{DIST_PREFIX}-(A\d{{2}})(\d{{{DIST_SEQ_WIDTH}}})$")


def area_code(area: Area) -> str:
    kode = (area.kode_area or "").strip().upper()
    if not _AREA_CODE_RE.match(kode):
        raise ValueError(
            f"Kode area '{area.kode_area}' harus berformat A + 2 digit (mis. A02) "
            "agar bisa dipakai untuk kode distributor."
        )
    return kode


def outlet_prefix(kode_distributor: str) -> str:
    """DIST-A02129 -> OTL-A02129-   (ubah hanya di sini bila format prefix outlet berubah)."""
    m = _DIST_CODE_RE.match(kode_distributor or "")
    if not m:
        raise ValueError(
            f"Kode distributor '{kode_distributor}' belum berformat DIST-Axxnnn. "
            "Seragamkan kode distributor lebih dulu."
        )
    return f"{OUTLET_PREFIX}-{m.group(1)}{m.group(2)}-"


async def _next_seq(db: AsyncSession, column, prefix: str, width: int) -> int:
    """Nomor berikutnya = nilai numerik terbesar + 1. Tidak bergantung panjang string,
    jadi aman saat kode 3 digit dan 4 digit hidup berdampingan selama migrasi."""
    suffix = func.substr(column, len(prefix) + 1)
    last = (
        await db.execute(
            select(func.max(cast(suffix, Integer)))
            .where(column.like(f"{prefix}%"), suffix.op("~")(r"^\d+$"))
        )
    ).scalar_one_or_none()
    n = (last or 0) + 1
    if n >= 10 ** width:
        raise ValueError(f"Nomor urut untuk '{prefix}' sudah penuh ({10 ** width - 1}).")
    return n


async def generate_kode_distributor(db: AsyncSession, area_id: uuid.UUID) -> str:
    # Kunci baris area: pembuatan distributor di area yang sama jadi berurutan.
    area = (
        await db.execute(select(Area).where(Area.id == area_id).with_for_update())
    ).scalar_one_or_none()
    if not area:
        raise ValueError("Area tidak ditemukan.")
    prefix = f"{DIST_PREFIX}-{area_code(area)}"
    n = await _next_seq(db, Distributor.kode_distributor, prefix, DIST_SEQ_WIDTH)
    return f"{prefix}{n:0{DIST_SEQ_WIDTH}d}"


async def generate_kode_outlet(db: AsyncSession, distributor_id: uuid.UUID) -> str:
    # Kunci baris distributor: pembuatan outlet di distributor yang sama jadi berurutan.
    dist = (
        await db.execute(
            select(Distributor).where(Distributor.id == distributor_id).with_for_update()
        )
    ).scalar_one_or_none()
    if not dist:
        raise ValueError("Distributor tidak ditemukan.")
    prefix = outlet_prefix(dist.kode_distributor)
    n = await _next_seq(db, Outlet.kode_outlet, prefix, OUTLET_SEQ_WIDTH)
    return f"{prefix}{n:0{OUTLET_SEQ_WIDTH}d}"