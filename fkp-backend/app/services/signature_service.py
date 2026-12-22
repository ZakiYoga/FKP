"""
Penandatanganan FKP (Tahap 2): satu baris fkp_signatures per slot, dibuat DI DALAM
transaksi fungsi approval yang sudah ada (tidak ada endpoint "sign" terpisah).

Titik masuk untuk fkp_service (cukup tiga fungsi ini):
  - tanda_tangani_slot()  : buat ttd satu slot (atau melewatinya, lihat aturan di bawah)
  - supersede_signatures(): tandai ttd lama `superseded` (revisi / diajukan ulang)
  - slot_untuk_diulang()  : slot mana yang harus diulang bila FKP mundur ke status X

Prasyarat pemanggil (semua fungsi approval fkp_service sudah memenuhinya):
  - baris FKP SUDAH dikunci (_get_or_404(..., for_update=True)), sehingga dua aksi
    bersamaan pada FKP yang sama berjalan bergiliran;
  - re-auth password SUDAH dilakukan di endpoint (Tahap 3, konfirmasi_password)
    SEBELUM service dipanggil. Service ini tidak memeriksa password;
  - commit dilakukan pemanggil: ttd dan perubahan status ATOMIK (satu transaksi).

Aturan:
  - ttd hanya dibuat saat MENYETUJUI (pemanggil yang memastikan), bukan saat menolak
    atau meminta revisi;
  - `ttd=None`: ditolak 400 bila settings.SIGNATURE_REQUIRED (default True, Tahap 3);
    bila False (masa transisi/darurat) tidak ada ttd yang dibuat. Pemanggil tidak
    memanggil tanda_tangani_slot sama sekali untuk aksi yang tidak menandatangani
    (menolak, jalur pcs);
  - APSM yang menjadi pengaju SEKALIGUS reviewer pada FKP yang sama TIDAK menandatangani
    dua kali: ia hanya punya satu ttd, di slot pengaju (keputusan bisnis kendala #3);
  - aset ttd harus milik penandatangan sendiri dan masih `active` (404 bila tidak);
  - file aset dibaca ulang dan hash-nya diverifikasi saat menandatangani.

Isi `content_hash` HANYA data pengajuan (header + item inti), bukan seluruh dokumen:
qc_catatan_investigasi_paralel() dan buat_resolusi() masih mengubah
persentase_disetujui_qc / qty_disetujui setelah approval berjalan (kendala #1), dan
rekomendasi/catatan reviewer ikut berubah. Data pengajuan beku setelah submit
(FkpStatus.EDITABLE hanya draft & need_revision), jadi hash-nya stabil. Lampiran/foto
TIDAK ikut di-hash.
"""
import hashlib
import hmac
import json
import logging
import secrets
import uuid
from dataclasses import dataclass
from datetime import date, datetime, timezone
from decimal import Decimal
from typing import Any, Iterable, Optional

from fastapi import HTTPException, status as http_status
from fastapi.concurrency import run_in_threadpool
from sqlalchemy import func, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlmodel import select

from app.core.config import settings
from app.models.distributor import Distributor
from app.models.fkp import FkpComplaint, FkpItem, FkpStatus, JalurFkp
from app.models.outlet import Outlet
from app.models.signature import (
    FkpSignature,
    SLOT_PER_JALUR,
    SlotTtd,
    StatusAsetTtd,
    StatusTtd,
    UserSignatureAsset,
)
from app.services import signature_asset_service as asset_svc
from app.services.password_confirm_service import konfirmasi_password

logger = logging.getLogger(__name__)

# ─── Konstanta ───────────────────────────────────────────────────────────────

CONTENT_HASH_VERSION = 1
HMAC_VERSION = "fkp-signature-v1"

# Field data PENGAJUAN yang di-hash. Menambah/menghapus field = mengubah hash semua
# ttd lama saat diverifikasi; naikkan CONTENT_HASH_VERSION bila suatu hari perlu.
HASH_FIELD_FKP = (
    "nomor_fkp", "distributor_id", "outlet_id", "submitted_by", "prioritas",
    "lokasi_pembelian", "catatan_distributor", "tanggal_pengajuan",
)
HASH_FIELD_ITEM = (
    "id", "product_id", "jenis_kemasan", "qty", "batch_number", "expired_date",
    "ada_sample_keluhan", "ada_foto_sample", "kondisi_sample", "kondisi_sample_lainnya",
    "tanggal_pembelian", "tanggal_dikonsumsi", "jenis_keluhan", "deskripsi_keluhan",
)

# Snapshot label jabatan approver = label pada header kolom ttd di template PDF FKP.
# Pengaju tidak punya jabatan (ia punya baris instansi). Ubah di sini bila label berubah.
JABATAN_SLOT = {
    SlotTtd.APSM: "APSM",
    SlotTtd.ADMIN: "Marketing",
    SlotTtd.RSM: "MSM",
    SlotTtd.DIREKTUR: "Direktur",
}

MAX_JABATAN, MAX_INSTANSI, MAX_USER_AGENT = 150, 200, 255

# Slot yang HARUS diulang bila FKP mundur ke status tujuan X lewat request_revision():
# semua slot yang fungsi penandatangannya akan dijalankan lagi dari status X ke depan.
# Urutan alur: pengaju(submit) -> apsm(apsm_review) -> admin(admin_ho_review)
#              -> rsm(rsm_approve_final / rsm_approve_resolusi) -> direktur.
_SETELAH_PENGAJU = (SlotTtd.APSM, SlotTtd.ADMIN, SlotTtd.RSM, SlotTtd.DIREKTUR)
SLOT_DIULANG_SETELAH = {
    FkpStatus.NEED_REVISION: tuple(SlotTtd.URUTAN),            # data pengajuan berubah: semua batal
    FkpStatus.SUBMITTED: _SETELAH_PENGAJU,                     # APSM mengulang review
    FkpStatus.APSM_REVIEWED: (SlotTtd.ADMIN, SlotTtd.RSM, SlotTtd.DIREKTUR),   # Admin HO mengulang
    FkpStatus.INVESTIGATED: (SlotTtd.RSM, SlotTtd.DIREKTUR),   # RSM menyetujui resolusi ulang
}


@dataclass(frozen=True)
class TtdInput:
    """Pilihan ttd dari pengguna untuk SATU aksi (diisi endpoint, Tahap 3)."""
    asset_id: uuid.UUID
    ip_address: Optional[str] = None
    user_agent: Optional[str] = None


@dataclass(frozen=True)
class HasilVerifikasi:
    hmac_valid: bool          # segel (HMAC) utuh: baris ttd tidak diubah di DB
    konten_sesuai: bool       # data pengajuan SEKARANG masih sama dengan saat ditandatangani
    status_ttd: str           # active | superseded

    @property
    def sah(self) -> bool:
        return self.hmac_valid and self.konten_sesuai and self.status_ttd == StatusTtd.ACTIVE


# ─── Hash & HMAC ─────────────────────────────────────────────────────────────

def _utc(dt: datetime) -> datetime:
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt.astimezone(timezone.utc)


def _norm(v: Any) -> Any:
    """Normalisasi nilai ke bentuk JSON yang deterministik."""
    if v is None or isinstance(v, (bool, int, str)):
        return v
    if isinstance(v, uuid.UUID):
        return str(v)
    if isinstance(v, datetime):
        return _utc(v).isoformat()
    if isinstance(v, date):
        return v.isoformat()
    if isinstance(v, Decimal):
        return str(v)
    return str(v)


def _kanonik(obj: Any) -> bytes:
    return json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")


async def hitung_content_hash(db: AsyncSession, fkp_id: uuid.UUID) -> str:
    """
    sha256 hex dari data pengajuan FKP saat ini (header + item inti, item urut id).
    Memakai objek di session (tanpa populate_existing) agar perubahan yang belum
    di-commit di transaksi yang sama (mis. jenis_kemasan hasil submit_fkp) ikut terbaca.
    """
    fkp = (await db.execute(select(FkpComplaint).where(FkpComplaint.id == fkp_id))).scalar_one_or_none()
    if fkp is None:
        raise HTTPException(http_status.HTTP_404_NOT_FOUND, "FKP tidak ditemukan.")
    items = (
        await db.execute(select(FkpItem).where(FkpItem.fkp_id == fkp_id).order_by(FkpItem.id))
    ).scalars().all()

    payload = {
        "v": CONTENT_HASH_VERSION,
        "fkp": {k: _norm(getattr(fkp, k)) for k in HASH_FIELD_FKP},
        "items": [{k: _norm(getattr(it, k)) for k in HASH_FIELD_ITEM} for it in items],
    }
    return hashlib.sha256(_kanonik(payload)).hexdigest()


def _hmac_key() -> bytes:
    return settings.SIGNATURE_HMAC_KEY.encode("utf-8")


def hitung_hmac(sig: FkpSignature) -> str:
    """
    HMAC-SHA256 atas SEMUA nilai yang menentukan keabsahan baris ttd (bukan status:
    status berubah sah menjadi superseded). Dipakai saat membuat dan memverifikasi.
    """
    pesan = [
        HMAC_VERSION,
        str(sig.fkp_id), sig.slot, str(sig.signer_user_id),
        sig.signer_nama_terang, sig.signer_jabatan, sig.signer_instansi,
        str(sig.asset_id), sig.asset_hash, sig.content_hash, sig.verify_token,
        _utc(sig.signed_at).isoformat(),
    ]
    return hmac.new(_hmac_key(), _kanonik(pesan), hashlib.sha256).hexdigest()


def _buat_verify_token() -> str:
    return secrets.token_urlsafe(32)  # 43 karakter, muat di kolom 64


async def verifikasi_ttd(
    db: AsyncSession, sig: FkpSignature, konten_sekarang: Optional[str] = None
) -> HasilVerifikasi:
    """
    Dasar halaman verifikasi publik: HMAC utuh + data pengajuan tidak berubah.
    `konten_sekarang` (hasil hitung_content_hash FKP) boleh diberikan agar tidak dihitung
    ulang untuk setiap ttd pada FKP yang sama.
    """
    hmac_valid = hmac.compare_digest(hitung_hmac(sig), sig.signature_hmac)
    konten = konten_sekarang if konten_sekarang is not None else await hitung_content_hash(db, sig.fkp_id)
    return HasilVerifikasi(
        hmac_valid=hmac_valid,
        konten_sesuai=hmac.compare_digest(konten, sig.content_hash),
        status_ttd=sig.status,
    )


# ─── Pembantu ────────────────────────────────────────────────────────────────

async def instansi_pengaju(db: AsyncSession, fkp: FkpComplaint, kode_role: Optional[str]) -> Optional[str]:
    """
    Satu baris instansi di bawah nama terang pengaju, diambil dari FKP (bukan dari akun):
      outlet -> "Outlet {nama_toko}", distributor -> "Distributor {nama_perusahaan}",
      sc_spv -> "SC/SPV". Role lain (mis. apsm) -> None.
    """
    if kode_role == "outlet":
        nama = None
        if fkp.outlet_id:
            nama = (await db.execute(select(Outlet.nama_toko).where(Outlet.id == fkp.outlet_id))).scalar_one_or_none()
        return f"Outlet {nama}"[:MAX_INSTANSI] if nama else "Outlet"
    if kode_role == "distributor":
        nama = (await db.execute(
            select(Distributor.nama_perusahaan).where(Distributor.id == fkp.distributor_id)
        )).scalar_one_or_none()
        return f"Distributor {nama}"[:MAX_INSTANSI] if nama else "Distributor"
    if kode_role == "sc_spv":
        return "SC/SPV"
    return None


async def _ttd_aktif(db: AsyncSession, fkp_id: uuid.UUID, slot: Optional[str] = None) -> list[FkpSignature]:
    q = select(FkpSignature).where(FkpSignature.fkp_id == fkp_id, FkpSignature.status == StatusTtd.ACTIVE)
    if slot is not None:
        q = q.where(FkpSignature.slot == slot)
    return list((await db.execute(q)).scalars().all())


def _potong(teks: Optional[str], maks: int) -> Optional[str]:
    teks = (teks or "").strip()
    return teks[:maks] if teks else None


def slot_untuk_diulang(status_tujuan: str) -> tuple:
    """Slot yang harus diulang bila FKP mundur ke `status_tujuan`; () bila tidak ada."""
    return SLOT_DIULANG_SETELAH.get(status_tujuan, ())


# ─── Supersede ───────────────────────────────────────────────────────────────

async def supersede_signatures(
    db: AsyncSession, fkp_id: uuid.UUID, slots: Optional[Iterable[str]] = None
) -> int:
    """
    Ubah ttd `active` milik FKP menjadi `superseded` (semua slot bila `slots` None).
    Baris dan file aset TIDAK dihapus. Tidak commit (ikut transaksi pemanggil).
    Return: jumlah baris yang di-supersede.
    """
    stmt = (
        update(FkpSignature)
        .where(FkpSignature.fkp_id == fkp_id, FkpSignature.status == StatusTtd.ACTIVE)
        .values(status=StatusTtd.SUPERSEDED, superseded_at=func.now())
    )
    if slots is not None:
        slots = tuple(slots)
        if not slots:
            return 0
        stmt = stmt.where(FkpSignature.slot.in_(slots))
    hasil = await db.execute(stmt.execution_options(synchronize_session="fetch"))
    return hasil.rowcount or 0


# ─── Penandatanganan ─────────────────────────────────────────────────────────

async def tanda_tangani_slot(
    db: AsyncSession,
    fkp: FkpComplaint,
    slot: str,
    user,
    ttd: Optional[TtdInput],
    *,
    kode_role: Optional[str] = None,
) -> Optional[FkpSignature]:
    """
    Buat ttd `slot` untuk `fkp` oleh `user`. Return FkpSignature, atau None bila ttd
    dilewati (lihat aturan di docstring modul: ttd None, atau APSM pengaju=reviewer).
    Tidak commit.

    kode_role hanya dipakai untuk baris instansi pengaju.
    """
    if slot not in SlotTtd.ALL:
        raise ValueError(f"Slot ttd tidak dikenal: {slot!r}")

    # Kendala #3: APSM pengaju sekaligus reviewer -> satu ttd saja (slot pengaju).
    # Dicek SEBELUM kewajiban ttd: APSM seperti ini memang tidak perlu mengirim ttd lagi.
    if slot == SlotTtd.APSM:
        sebagai_pengaju = [
            s for s in await _ttd_aktif(db, fkp.id, SlotTtd.PENGAJU) if s.signer_user_id == user.id
        ]
        if sebagai_pengaju:
            logger.info(
                "ttd slot apsm dilewati: fkp=%s user=%s sudah menandatangani sebagai pengaju",
                fkp.id, user.id,
            )
            return None

    if ttd is None:
        if settings.SIGNATURE_REQUIRED:
            raise HTTPException(
                http_status.HTTP_400_BAD_REQUEST,
                "Tanda tangan digital wajib untuk aksi ini: kirim ttd_asset_id dan "
                "password_konfirmasi.",
            )
        return None

    # Slot harus sesuai jalur. Jalur belum ditentukan (sebelum admin_ho_review) hanya
    # mengizinkan slot yang memang terjadi sebelum itu.
    if fkp.jalur == JalurFkp.PCS:
        raise HTTPException(http_status.HTTP_400_BAD_REQUEST, "FKP jalur pcs tidak memiliki tanda tangan.")
    slot_jalur = SLOT_PER_JALUR.get(fkp.jalur)
    if slot_jalur is None:
        if slot in (SlotTtd.RSM, SlotTtd.DIREKTUR):
            raise HTTPException(
                http_status.HTTP_400_BAD_REQUEST,
                "Jalur FKP belum ditentukan; ttd RSM/Direktur belum bisa dibuat.",
            )
    elif slot not in slot_jalur:
        raise HTTPException(
            http_status.HTTP_400_BAD_REQUEST,
            f"Slot '{slot}' tidak ada pada jalur '{fkp.jalur}'.",
        )

    # Aset: milik penandatangan sendiri, masih aktif. FOR SHARE: penonaktifan bersamaan
    # (FOR UPDATE) menunggu transaksi ini selesai.
    asset = (
        await db.execute(
            select(UserSignatureAsset)
            .where(
                UserSignatureAsset.id == ttd.asset_id,
                UserSignatureAsset.user_id == user.id,
                UserSignatureAsset.status == StatusAsetTtd.ACTIVE,
            )
            .with_for_update(read=True)
            .execution_options(populate_existing=True)
        )
    ).scalar_one_or_none()
    if asset is None:
        raise HTTPException(http_status.HTTP_404_NOT_FOUND, "Ttd tidak ditemukan.")

    # Baca file + verifikasi hash: aset yang file-nya hilang/diubah tidak boleh dipakai.
    try:
        await run_in_threadpool(asset_svc.load_asset_bytes, asset)
    except asset_svc.SignatureAssetError:
        raise HTTPException(http_status.HTTP_500_INTERNAL_SERVER_ERROR, "Berkas ttd tidak dapat dibaca.")

    if await _ttd_aktif(db, fkp.id, slot):
        raise HTTPException(
            http_status.HTTP_409_CONFLICT, f"Slot '{slot}' pada FKP ini sudah ditandatangani."
        )

    if slot == SlotTtd.PENGAJU:
        jabatan, instansi = None, await instansi_pengaju(db, fkp, kode_role)
    else:
        jabatan, instansi = JABATAN_SLOT.get(slot), None

    sig = FkpSignature(
        fkp_id=fkp.id,
        slot=slot,
        signer_user_id=user.id,
        signer_nama_terang=asset.nama_terang,
        signer_jabatan=_potong(jabatan, MAX_JABATAN),
        signer_instansi=_potong(instansi, MAX_INSTANSI),
        asset_id=asset.id,
        asset_hash=asset.file_hash,
        content_hash=await hitung_content_hash(db, fkp.id),
        verify_token=_buat_verify_token(),
        signature_hmac="",
        signed_at=datetime.now(timezone.utc),
        status=StatusTtd.ACTIVE,
        ip_address=_potong(ttd.ip_address, 45),
        user_agent=_potong(ttd.user_agent, MAX_USER_AGENT),
    )
    sig.signature_hmac = hitung_hmac(sig)

    try:
        db.add(sig)
        await db.flush()   # constraint (slot aktif unik, token unik) gagal DI SINI, bukan saat commit
    except IntegrityError:
        raise HTTPException(
            http_status.HTTP_409_CONFLICT, f"Slot '{slot}' pada FKP ini sudah ditandatangani."
        )
    logger.info("ttd dibuat: fkp=%s slot=%s user=%s sig=%s", fkp.id, slot, user.id, sig.id)
    return sig


# ─── Dari request HTTP ke TtdInput (dipakai endpoint, Tahap 3) ───────────────

async def siapkan_ttd(
    db: AsyncSession,
    user,
    *,
    ttd_asset_id: Optional[uuid.UUID],
    password_konfirmasi,
    ip_address: Optional[str] = None,
    user_agent: Optional[str] = None,
    perlu: bool = True,
) -> Optional[TtdInput]:
    """
    Re-auth password lalu bentuk TtdInput. Dipanggil endpoint SEBELUM service.

      - perlu=False (aksi tidak menandatangani, mis. menolak): field diabaikan, password
        TIDAK diverifikasi, return None.
      - ttd_asset_id kosong: return None (service yang memutuskan: wajib atau dilewati,
        mis. jalur pcs / APSM pengaju=reviewer).
      - selain itu: konfirmasi_password(): salah -> 403 (bukan 401), terkunci -> 429.

    `password_konfirmasi` boleh SecretStr atau str. Skema menjamin ttd_asset_id dan
    password datang berpasangan.
    """
    if not perlu or ttd_asset_id is None:
        return None
    password = (
        password_konfirmasi.get_secret_value()
        if hasattr(password_konfirmasi, "get_secret_value")
        else (password_konfirmasi or "")
    )
    await konfirmasi_password(db, user, password)
    return TtdInput(asset_id=ttd_asset_id, ip_address=ip_address, user_agent=user_agent)
