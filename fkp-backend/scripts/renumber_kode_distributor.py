# scripts/renumber_kode_distributor.py
# Jalankan: python -m scripts.renumber_kode_distributor            (dry-run)
#           python -m scripts.renumber_kode_distributor --apply
import asyncio
import re
import sys

from sqlmodel import select

from app.core.database import AsyncSessionLocal
from app.models.area import Area
from app.models.distributor import Distributor
from app.services.kode_generator import (
    area_code, DIST_PREFIX, DIST_SEQ_WIDTH, _DIST_CODE_RE,
)

APPLY = "--apply" in sys.argv
LIMIT = 10 ** DIST_SEQ_WIDTH


async def main():
    async with AsyncSessionLocal() as db:
        areas = (await db.execute(select(Area).order_by(Area.kode_area))).scalars().all()
        changes = []

        for area in areas:
            prefix = f"{DIST_PREFIX}-{area_code(area)}"   # error jelas bila kode_area belum berformat Axx
            dists = (await db.execute(
                select(Distributor)
                .where(Distributor.area_id == area.id)
                .order_by(Distributor.kode_distributor, Distributor.created_at, Distributor.id)
            )).scalars().all()

            used, todo, plan = set(), [], []
            for d in dists:
                if _DIST_CODE_RE.match(d.kode_distributor):      # sudah berformat baru
                    used.add(d.kode_distributor)
                    continue
                m = re.search(r"(\d+)$", d.kode_distributor)
                n = int(m.group(1)) if m else 0
                new = f"{prefix}{n:0{DIST_SEQ_WIDTH}d}" if 0 < n < LIMIT else None
                if new and new not in used:
                    used.add(new)
                    plan.append((d, new))
                else:
                    todo.append(d)

            # Fallback: nomor lama tidak bisa dipakai → lanjutkan dari nomor terbesar
            nxt = max((int(c[len(prefix):]) for c in used), default=0) + 1
            for d in todo:
                new = f"{prefix}{nxt:0{DIST_SEQ_WIDTH}d}"
                used.add(new)
                plan.append((d, new))
                nxt += 1

            for d, new in plan:
                print(f"{d.kode_distributor:<18} -> {new}   [{area.kode_area}] {d.nama_perusahaan}")
                changes.append((d, new))

        if APPLY:
            for d, new in changes:
                d.kode_distributor = new
                db.add(d)
            await db.commit()
            print(f"\n{len(changes)} distributor diperbarui.")
        else:
            print(f"\nDry-run: {len(changes)} distributor akan diubah. Tambahkan --apply untuk menyimpan.")


asyncio.run(main())