"""
Verifikasi publik tanda tangan digital FKP (Tahap 5): token dari QR → ringkasan keabsahan.

Yang dikeluarkan HANYA nomor FKP, tanda tangan aktif (peran, nama terang, instansi pengaju,
waktu), dan status. Lihat schemas/verifikasi.py (daftar putih).

Status per tanda tangan (urutan prioritas):
  tidak_valid  : segel HMAC tidak cocok (baris ttd diubah di luar aplikasi / kunci berganti)
  digantikan   : ttd sudah superseded (FKP direvisi / diajukan ulang) → salinan cetak lama
  data_diubah  : ttd aktif tetapi data pengajuan berbeda dari saat ditandatangani
  sah          : aktif, segel utuh, data pengajuan sama
Status keseluruhan: tidak_valid > data_diubah > digantikan (bila ttd yang dipindai sudah
digantikan) > sah.
"""
import logging
import re
from datetime import datetime, timezone
from typing import Optional

from sqlalchemy.ext.asyncio import AsyncSession
from sqlmodel import select

from app.models.fkp import FkpComplaint
from app.models.signature import FkpSignature, SlotTtd, StatusTtd
from app.schemas.verifikasi import (
    HasilVerifikasiPublik, PenandatanganPublik, TandaTanganDipindai,
)
from app.services.signature_service import (
    HasilVerifikasi, hitung_content_hash, verifikasi_ttd,
)

logger = logging.getLogger(__name__)

# Batas rate limit KEGAGALAN pencarian per IP (kunci "verify:{ip}"); sukses tidak dihitung
# dan tidak mereset.
MAX_GAGAL_VERIFIKASI = 10
JENDELA_MENIT_VERIFIKASI = 15
KUNCI_MENIT_VERIFIKASI = 15
PESAN_TERKUNCI_VERIFIKASI = (
    "Terlalu banyak percobaan verifikasi yang gagal. Coba lagi dalam {menit} menit."
)

# verify_token = secrets.token_urlsafe(32) → 43 karakter; cek bentuk SEBELUM menyentuh DB.
_TOKEN_RE = re.compile(r"[A-Za-z0-9_\-]{20,64}")

STATUS_SAH, STATUS_DIGANTIKAN = "sah", "digantikan"
STATUS_DATA_DIUBAH, STATUS_TIDAK_VALID = "data_diubah", "tidak_valid"

PERAN_PUBLIK = {
    SlotTtd.PENGAJU: "Pengaju",
    SlotTtd.APSM: "APSM",
    SlotTtd.ADMIN: "Marketing",
    SlotTtd.RSM: "MSM",
    SlotTtd.DIREKTUR: "Direktur",
}

PESAN_STATUS = {
    STATUS_SAH: "Tanda tangan digital pada formulir ini sah dan data pengajuan tidak berubah sejak ditandatangani.",
    STATUS_DIGANTIKAN: (
        "Tanda tangan pada salinan ini sudah TIDAK BERLAKU karena formulir direvisi atau "
        "diajukan ulang. Gunakan formulir terbaru dari sistem."
    ),
    STATUS_DATA_DIUBAH: "PERHATIAN: data pengajuan pada formulir ini berbeda dari saat ditandatangani.",
    STATUS_TIDAK_VALID: "PERHATIAN: segel keamanan tanda tangan digital ini tidak valid. Jangan anggap formulir ini sah.",
}

PESAN_TIDAK_DITEMUKAN = "Kode verifikasi tidak ditemukan atau tidak valid."


def token_berbentuk_valid(token: str) -> bool:
    return bool(token) and _TOKEN_RE.fullmatch(token) is not None


async def cari_ttd_by_token(db: AsyncSession, token: str) -> Optional[FkpSignature]:
    """None bila bentuk token tidak valid (tanpa query) atau tidak ada."""
    if not token_berbentuk_valid(token):
        return None
    return (
        await db.execute(select(FkpSignature).where(FkpSignature.verify_token == token))
    ).scalar_one_or_none()


def status_publik(h: HasilVerifikasi) -> str:
    if not h.hmac_valid:
        return STATUS_TIDAK_VALID
    if h.status_ttd == StatusTtd.SUPERSEDED:
        return STATUS_DIGANTIKAN
    if not h.konten_sesuai:
        return STATUS_DATA_DIUBAH
    return STATUS_SAH


def status_keseluruhan(status_dipindai: str, status_aktif: list[str]) -> str:
    semua = [status_dipindai, *status_aktif]
    if STATUS_TIDAK_VALID in semua:
        return STATUS_TIDAK_VALID
    if STATUS_DATA_DIUBAH in semua:
        return STATUS_DATA_DIUBAH
    if status_dipindai == STATUS_DIGANTIKAN:
        return STATUS_DIGANTIKAN
    return STATUS_SAH


async def susun_hasil(db: AsyncSession, dipindai: FkpSignature) -> HasilVerifikasiPublik:
    """Ringkasan keabsahan untuk FKP pemilik ttd `dipindai` (status ttd apa pun)."""
    fkp = (
        await db.execute(select(FkpComplaint).where(FkpComplaint.id == dipindai.fkp_id))
    ).scalar_one()
    aktif = list((
        await db.execute(
            select(FkpSignature).where(
                FkpSignature.fkp_id == dipindai.fkp_id, FkpSignature.status == StatusTtd.ACTIVE
            )
        )
    ).scalars().all())
    urutan = {slot: i for i, slot in enumerate(SlotTtd.URUTAN)}
    aktif.sort(key=lambda s: urutan.get(s.slot, 99))

    konten = await hitung_content_hash(db, dipindai.fkp_id)      # sekali untuk semua ttd
    status_dipindai = status_publik(await verifikasi_ttd(db, dipindai, konten))

    penandatangan, status_aktif = [], []
    for sig in aktif:
        st = status_dipindai if sig.id == dipindai.id else status_publik(
            await verifikasi_ttd(db, sig, konten)
        )
        status_aktif.append(st)
        penandatangan.append(PenandatanganPublik(
            peran=PERAN_PUBLIK.get(sig.slot, sig.slot),
            nama_terang=sig.signer_nama_terang,
            instansi=sig.signer_instansi if sig.slot == SlotTtd.PENGAJU else None,
            ditandatangani_pada=sig.signed_at,
            status=st,
        ))

    keseluruhan = status_keseluruhan(status_dipindai, status_aktif)
    if keseluruhan != STATUS_SAH:
        logger.warning(
            "Verifikasi publik: status=%s fkp_id=%s signature_id=%s", keseluruhan,
            dipindai.fkp_id, dipindai.id,
        )
    return HasilVerifikasiPublik(
        nomor_fkp=fkp.nomor_fkp,
        status=keseluruhan,
        pesan=PESAN_STATUS[keseluruhan],
        diperiksa_pada=datetime.now(timezone.utc),
        tanda_tangan_dipindai=TandaTanganDipindai(
            peran=PERAN_PUBLIK.get(dipindai.slot, dipindai.slot), status=status_dipindai
        ),
        penandatangan=penandatangan,
    )
