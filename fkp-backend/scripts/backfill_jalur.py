"""
Backfill kolom `jalur` pada data FKP lama.

Fungsi:
    Jalur approval kini ditentukan saat FKP di-submit. FKP lama yang sudah
    lewat draft tetapi `jalur`-nya masih kosong diisi oleh skrip ini.

Data yang diperiksa:
    FKP dengan `jalur` IS NULL dan status selain DRAFT.

Aturan pengisian (berdasarkan total qty untuk penentuan jalur):
    - total <= BATAS_QTY_DIREKTUR  -> JalurFkp.APPROVAL_RSM
    - total >  BATAS_QTY_DIREKTUR  -> JalurFkp.APPROVAL_DIREKTUR

Data yang dilewati (perlu dicek manual):
    - Status di luar SUBMITTED, APSM_REVIEWED, NEED_REVISION, dan REJECTED.
    - Total qty = 0.

Cara pakai (dari folder fkp-backend):
    python -m scripts.backfill_jalur            # dry-run, tidak menyimpan
    python -m scripts.backfill_jalur --apply    # simpan perubahan

Catatan:
    - Aman dijalankan ulang: FKP yang `jalur`-nya sudah terisi tidak diubah.
    - Periksa hasil dry-run sebelum memakai --apply.
"""
import asyncio
import sys

from dotenv import load_dotenv
load_dotenv()

from sqlmodel import select

import app.models  # noqa: F401
from app.core.database import AsyncSessionLocal
from app.models.fkp import BATAS_QTY_DIREKTUR, FkpComplaint, FkpStatus, JalurFkp
from app.services.fkp_service import _hitung_total_qty_jalur

APPLY = "--apply" in sys.argv
STATUS_AMAN = (
    FkpStatus.SUBMITTED, FkpStatus.APSM_REVIEWED,
    FkpStatus.NEED_REVISION, FkpStatus.REJECTED,
)


async def main():
    async with AsyncSessionLocal() as db:
        result = await db.execute(
            select(FkpComplaint).where(
                FkpComplaint.jalur.is_(None),
                FkpComplaint.status != FkpStatus.DRAFT,
            )
        )
        diisi = dilewati = 0
        for fkp in result.scalars().all():
            total = await _hitung_total_qty_jalur(fkp.id, db)
            if fkp.status not in STATUS_AMAN or total == 0:
                print(f"LEWATI {fkp.nomor_fkp} status={fkp.status} qty={total} (cek manual)")
                dilewati += 1
                continue
            fkp.jalur = (
                JalurFkp.APPROVAL_RSM
                if total <= BATAS_QTY_DIREKTUR
                else JalurFkp.APPROVAL_DIREKTUR
            )
            db.add(fkp)
            print(f"ISI    {fkp.nomor_fkp} qty={total} -> {fkp.jalur}")
            diisi += 1

        if APPLY:
            await db.commit()
        else:
            await db.rollback()
        print(f"{'Disimpan' if APPLY else 'DRY-RUN'}: {diisi} diisi, {dilewati} dilewati")


asyncio.run(main())