from datetime import datetime
from typing import List, Literal, Optional

from pydantic import BaseModel

StatusPublik = Literal["sah", "digantikan", "data_diubah", "tidak_valid"]


class PenandatanganPublik(BaseModel):
    """Satu tanda tangan pada FKP. DAFTAR PUTIH: hanya field di bawah yang pernah keluar."""
    peran: str                               # Pengaju / APSM / Marketing / MSM / Direktur
    nama_terang: str
    instansi: Optional[str] = None           # hanya pengaju
    ditandatangani_pada: datetime
    status: StatusPublik


class TandaTanganDipindai(BaseModel):
    peran: str
    status: StatusPublik


class HasilVerifikasiPublik(BaseModel):
    """
    Respons halaman verifikasi publik. TIDAK memuat: isi keluhan, produk/qty, gambar ttd,
    hash/HMAC/token, ID internal, user/email, IP, user-agent, status alur FKP.
    """
    nomor_fkp: str
    status: StatusPublik
    pesan: str
    diperiksa_pada: datetime
    tanda_tangan_dipindai: TandaTanganDipindai
    penandatangan: List[PenandatanganPublik]
