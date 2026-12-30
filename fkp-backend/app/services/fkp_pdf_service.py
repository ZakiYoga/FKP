"""
app/services/fkp_pdf_service.py

Service generate PDF Formulir Keluhan Pelanggan (FKP) — Jinja2 + WeasyPrint.

ALUR (baca dari bawah ke atas kalau mau menelusuri dari router):

  generate_fkp_pdf()                 ← dipanggil router
    └─ bangun_context_fkp()          ← query semua data dari DB (juga dipakai pratinjau HTML)
    ├─ _get_kode_tracking_fkp()      ← nomor FKP{DDMMYY}{urutan}
    ├─ _get_tanggal_diterima_qc()    ← dari FkpStatusLog
    ├─ _get_user_id_log()            ← pelaku transisi (reviewer APSM, RSM jalur Direktur)
    ├─ ambil_ttd_aktif()             ← FkpSignature aktif + gambar aset (hash diverifikasi)
    ├─ build_fkp_context()           ← ORM objects → dict untuk template
    │    ├─ susun_kolom_ttd()            ← kolom tanda tangan dinamis 4/5
    │    ├─ _build_pelanggan_context()   ← outlet, fallback distributor
    │    └─ _build_item_context()        ← 1 item produk + lampirannya
    └─ generate_fkp_pdf_from_context()
         └─ render_fkp_html() → render_html_to_pdf()  (pdf_utils.py)

Template: app/templates/FKP/fkp_template.html (+ _macros.html).

Data sumber:
  FkpComplaint  → header FKP, catatan, penanda approval
  FkpItem       → produk yang dikeluhkan (+ relasi product, eager load)
  FkpAttachment → foto per item
  Outlet        → data pelanggan bila FKP punya outlet
  Distributor   → data pelanggan bila FKP TIDAK punya outlet (diajukan
                  distributor / sc_spv / apsm), dan nama distributor
                  yang ditampilkan di bawah nama outlet
  User          → nama penandatangan
  FkpStatusLog  → tanggal diterima QC, nama reviewer APSM

QR Code:
  Di-generate ulang di server (WeasyPrint tidak menjalankan JS). Isinya
  {FRONTEND_BASE_URL}/track/{fkp.id}, sama dengan link di UI.

Kode tracking (header dokumen):
  FKP{DDMMYY}{urutan 3 digit}, tanpa underscore. Tanggal & urutan dihitung
  per hari kalender WIB dari tanggal_pengajuan.

Tanda tangan (Tahap 4 — tanda tangan digital):
  Kolom DINAMIS mengikuti jalur (bukan lagi kolom ke-4 yang bergantung pada
  approved_by_*):
    jalur approval_rsm      → 4 kolom: Pengaju, APSM, Admin (Marketing), RSM (MSM)
    jalur approval_direktur → 5 kolom: + Direktur  (RSM selalu tercetak)
  Lebar tiap kolom = 100 / jumlah kolom.
  Jalur dibaca dari fkp.jalur. Sebelum admin_ho_review() jalur masih None padahal PDF
  sudah bisa diunduh sejak 'submitted': dipakai aturan yang SAMA dengan
  admin_ho_review (total zak+ball+karton ≤ BATAS_QTY_DIREKTUR → RSM) sebagai tampilan
  sementara.
  Isi tiap kolom, dari FkpSignature berstatus ACTIVE:
    gambar ttd (file aset, hash diverifikasi) + nama terang + tanggal dari signed_at (WIB);
    pengaju + satu baris instansi (snapshot signer_instansi). Approver tanpa baris
    instansi (jabatan sudah di header kolom).
  Slot TANPA ttd aktif (FKP lama / belum ditandatangani) memakai tampilan lama:
  nama dari sumber lama, tanpa gambar, tanggal kosong (pengaju: tanggal pengajuan).
  APSM yang juga pengaju hanya punya SATU ttd (slot pengaju); kolom APSM menampilkan
  ttd yang sama.
  File aset yang hilang / hash tidak cocok → generate PDF GAGAL (tidak ada PDF yang
  tampak "tanpa ttd" padahal di DB tertulis sudah ditandatangani).

Dependencies:
    pip install weasyprint jinja2 "qrcode[pil]"
"""

from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone
from pathlib import Path
import re
from typing import TYPE_CHECKING, Dict, List, Optional, Tuple
from uuid import UUID

from sqlalchemy import func
from sqlalchemy.orm import selectinload

from app.core.config import settings
from app.services.pdf_utils import (
    build_jinja_env,
    generate_qr_base64,
    get_user_nama,
    load_file_base64,
    load_logo_base64,
    render_html_to_pdf,
)

if TYPE_CHECKING:
    from app.models.distributor import Distributor
    from app.models.fkp import FkpAttachment, FkpComplaint, FkpItem
    from app.models.outlet import Outlet

logger = logging.getLogger(__name__)

# ═════════════════════════════════════════════════════════════════════════════
# 1. KONSTANTA
# ═════════════════════════════════════════════════════════════════════════════

TEMPLATES_DIR = Path(__file__).parent.parent / "templates" / "FKP"
TEMPLATE_NAME = "fkp_template.html"

WIB = timezone(timedelta(hours=7))

# Tipe attachment → slot checkbox "Foto Produk" di template.
_FOTO_TIPE_MAP: Dict[str, str] = {
    "foto_expired":       "expired",
    "foto_kode_produksi": "kode_produksi",
    "foto_keluhan":       "keluhan",
    "foto_sample":        "keluhan",
}

# Di lapangan foto expired & kode produksi selalu berdekatan (satu foto
# menangkap keduanya), jadi kalau salah satu ada, KEDUANYA dicentang.
_FOTO_EXPIRED_KODE_LINKED = {"expired", "kode_produksi"}

# Nilai kondisi_sample yang punya checkbox sendiri. Selain ini (mis.
# 'kemasan_plastik', 'lainnya') masuk ke checkbox "Lainnya".
_KONDISI_SAMPLE_BAKU = ("utuh", "terbuka")

# Header kolom tanda tangan per slot: (judul, keterangan kecil).
_LABEL_KOLOM_TTD: Dict[str, Tuple[str, str]] = {
    "pengaju":  ("Diajukan Oleh", "(Outlet / Distributor)"),
    "apsm":     ("Direview Oleh", "(APSM)"),
    "admin":    ("Diketahui Oleh", "(Marketing)"),
    "rsm":      ("Disetujui Oleh", "(MSM)"),
    "direktur": ("Disetujui Oleh", "(Direktur)"),
}

# Singkatan baris instansi pengaju (hanya tampilan PDF; data di DB tetap utuh).
_SINGKATAN_INSTANSI = (
    (re.compile(r"^distributor\b\s*[:\-–]?\s*", re.IGNORECASE), "Dist. "),
    # "Outlet Toko X" ikut menjadi "Tk. X", bukan "Tk. Toko X"
    (re.compile(r"^(?:outlet\b\s*[:\-–]?\s*(?:toko\b\s*)?|toko\b\s*[:\-–]?\s*)", re.IGNORECASE), "Tk. "),
)

def singkat_instansi(teks: Optional[str]) -> Optional[str]:
    if not teks:
        return teks
    for pola, singkatan in _SINGKATAN_INSTANSI:
        hasil, jumlah = pola.subn(singkatan, teks, count=1)
        if jumlah:
            return hasil.strip()
    return teks

# ═════════════════════════════════════════════════════════════════════════════
# 2. BUILDER CONTEXT (ORM → dict untuk template)
# ═════════════════════════════════════════════════════════════════════════════

def _build_pelanggan_context(
    outlet: Optional["Outlet"],
    distributor: Optional["Distributor"],
) -> Optional[Dict]:
    """
    Data 'Nama Pelanggan / Alamat / Telepon / Email' di Section A.

    outlet_id opsional saat FKP dibuat (create_fkp), jadi:
      - Ada outlet   → seluruh data dari OUTLET (tidak dicampur dengan data
                       distributor). distributor_nama disertakan supaya
                       dokumen jelas outlet ini di bawah distributor mana.
      - Tanpa outlet → seluruh data dari DISTRIBUTOR.
    """
    if outlet:
        return {
            "tipe":            "outlet",
            "nama":            outlet.nama_toko,
            "alamat":          outlet.alamat_lengkap,
            "no_telepon":      outlet.no_hp,
            "email":           outlet.email,
            "distributor_nama": distributor.nama_perusahaan if distributor else None,
        }

    if distributor:
        return {
            "tipe":            "distributor",
            "nama":            distributor.nama_perusahaan,
            "alamat":          getattr(distributor, "alamat_lengkap", None),
            "no_telepon":      getattr(distributor, "no_telepon", None),
            "email":           getattr(distributor, "email_perusahaan", None),
            "distributor_nama": distributor.nama_perusahaan,
        }

    return None

def hitung_kondisi_lainnya(
    kondisi: Optional[str],
    kondisi_sample_lainnya: Optional[str],
) -> Tuple[bool, str]:
    """
    (kondisi_lainnya_aktif, kondisi_lainnya_teks). utuh / terbuka punya checkbox sendiri;
    sisanya ('kemasan_plastik', 'lainnya') dicentang di "Lainnya". Dipakai bersama oleh
    PDF FKP dan PDF BAPKP supaya logikanya tidak bercabang.
    """
    from app.models.fkp import KondisiSample

    kondisi = kondisi or ""
    aktif = bool(kondisi) and kondisi not in _KONDISI_SAMPLE_BAKU
    if not aktif:
        return False, ""
    label = KondisiSample.LABELS.get(kondisi, "")
    teks = kondisi_sample_lainnya or (label if kondisi != "lainnya" else "")
    return True, teks

def _build_item_context(
    item: "FkpItem",
    item_attachments: List["FkpAttachment"],
    upload_dir: str,
) -> Dict:
    """Satu produk yang dikeluhkan + lampiran fotonya."""
    from app.models.fkp import (
        JenisKeluhan, KondisiSample, MetodePenangananFisik, RekomendasiTipe,
    )

    # ── a. Lampiran: baca file → base64. File yang hilang di disk dilewati
    #       (dan dilog) supaya tidak muncul gambar rusak "base64,None".
    lampiran: List[Dict] = []
    for att in item_attachments:
        b64 = load_file_base64(upload_dir, att.url)
        if not b64:
            logger.warning(
                "Lampiran FKP tidak ditemukan di disk: url=%s upload_dir=%s",
                att.url, upload_dir,
            )
            continue
        lampiran.append({
            "tipe_dokumen": att.tipe_dokumen,
            "nama_file":    att.nama_file,
            "tipe_file":    att.tipe_file,
            "keterangan":   att.keterangan,
            "base64":       b64,
        })

    # ── b. Checkbox "Foto Produk" — berdasarkan tipe attachment di DB.
    foto_types: set[str] = {
        _FOTO_TIPE_MAP[att.tipe_dokumen]
        for att in item_attachments
        if att.tipe_dokumen in _FOTO_TIPE_MAP
    }
    if foto_types & _FOTO_EXPIRED_KODE_LINKED:
        foto_types |= _FOTO_EXPIRED_KODE_LINKED

    # ── c. Nama produk & kemasan: snapshot item > katalog produk.
    nama_produk = item.product.nama_produk if item.product else "—"
    jenis_kemasan = (
        item.jenis_kemasan
        or (item.product.jenis_kemasan if item.product else None)
        or "—"
    )

    # ── d. Kondisi sample: utuh / terbuka punya checkbox sendiri, sisanya
    #       ('kemasan_plastik', 'lainnya') dicentang di "Lainnya".
    kondisi = item.kondisi_sample or ""
    kondisi_lainnya_aktif, kondisi_lainnya_teks = hitung_kondisi_lainnya(
        item.kondisi_sample, item.kondisi_sample_lainnya
    )

    # ── e. Rekomendasi APSM (label bahasa Indonesia).
    rekomendasi_fisik = MetodePenangananFisik.LABELS.get(
        item.rekomendasi_penanganan_apsm, item.rekomendasi_penanganan_apsm or "-"
    )
    rekomendasi_penanganan = RekomendasiTipe.LABELS.get(
        item.rekomendasi_kompensasi_apsm, item.rekomendasi_kompensasi_apsm or "-"
    )

    return {
        "id":                     str(item.id),
        "nama_produk":            nama_produk,
        "jenis_kemasan":          jenis_kemasan,
        "qty":                    item.qty,
        "batch_number":           item.batch_number,
        "expired_date":           item.expired_date,
        "tanggal_pembelian":      item.tanggal_pembelian,
        "tanggal_dikonsumsi":     item.tanggal_dikonsumsi,
        "jenis_keluhan":          item.jenis_keluhan,
        "jenis_keluhan_label":    JenisKeluhan.LABELS.get(item.jenis_keluhan, item.jenis_keluhan),
        "deskripsi_keluhan":      item.deskripsi_keluhan,
        # checkbox
        "ada_sample_keluhan":     item.ada_sample_keluhan,
        "kondisi_sample":         kondisi,
        "kondisi_lainnya_aktif":  kondisi_lainnya_aktif,
        "kondisi_lainnya_teks":   kondisi_lainnya_teks,
        "foto_types":             sorted(foto_types),
        # rekomendasi & persetujuan
        "rekomendasi_fisik":      rekomendasi_fisik,
        "rekomendasi_penanganan": rekomendasi_penanganan,
        "rekomendasi_persentase": item.persentase_disetujui_apsm,
        "persentase_qc":          item.persentase_disetujui_qc,
        # lampiran
        "attachments":            lampiran,
    }


def build_fkp_context(
    fkp:                 "FkpComplaint",
    outlet:              Optional["Outlet"],
    distributor:         Optional["Distributor"],
    items:               List["FkpItem"],
    attachments:         List["FkpAttachment"],
    submitted_by_name:   str = "",
    apsm_name:           str = "",
    marketing_name:      str = "",
    direktur_name:       str = "",
    rsm_final_name:      str = "",
    upload_dir:          str = "uploads",
    base_url:            str = "",
    fkp_kode_tracking:   str = "",
    tanggal_diterima_qc: Optional[datetime] = None,
    ttd_aktif:           Optional[Dict[str, dict]] = None,
) -> Dict:
    """
    Terima ORM objects langsung → bangun context Jinja2.

    ttd_aktif: {slot: {nama, instansi, signed_at, image_base64, user_id}} dari ttd digital
    yang aktif (lihat ambil_ttd_aktif). None/kosong → semua kolom memakai tampilan lama
    (nama dari parameter *_name, tanpa gambar).
    """
    from app.models.signature import SLOT_PER_JALUR

    # ── 1. Kelompokkan attachment per item ───────────────────────────────────
    att_by_item: Dict[str, List] = {}
    for att in attachments:
        key = str(att.fkp_item_id) if att.fkp_item_id else "__fkp__"
        att_by_item.setdefault(key, []).append(att)

    # ── 2. Item produk ───────────────────────────────────────────────────────
    enriched_items = [
        _build_item_context(item, att_by_item.get(str(item.id), []), upload_dir)
        for item in items
    ]

    # ── 3. Pelanggan (outlet / fallback distributor) ─────────────────────────
    pelanggan_ctx = _build_pelanggan_context(outlet, distributor)

    # ── 4. QR tracking ───────────────────────────────────────────────────────
    tracking_url   = f"{base_url.rstrip('/')}/track/{fkp.id}"
    qr_code_base64 = generate_qr_base64(tracking_url)

    # ── 5. Jalur → kolom ttd + baris catatan MSM ──────────────────────────────
    # Jalur dibaca dari fkp.jalur (bukan lagi menjumlah qty semua kemasan, yang bisa
    # berbeda dari aturan backend). Sebelum admin_ho_review: tampilan sementara dengan
    # aturan yang sama (lihat tentukan_jalur_tampilan).
    from app.models.fkp import JalurFkp

    jalur_tampilan = tentukan_jalur_tampilan(
        fkp.jalur, hitung_total_qty_jalur_tampilan(items)
    )
    is_jalur_cepat = jalur_tampilan != JalurFkp.APPROVAL_DIREKTUR

    kolom_ttd = susun_kolom_ttd(
        slots             = list(SLOT_PER_JALUR[jalur_tampilan]),
        ttd_aktif         = ttd_aktif or {},
        nama_lama         = {
            "pengaju":  submitted_by_name,
            "apsm":     apsm_name,
            "admin":    marketing_name,
            "rsm":      rsm_final_name,
            "direktur": direktur_name,
        },
        tanggal_pengajuan = fkp.tanggal_pengajuan,
    )

    label_catatan_msm_final = (
        "Catatan MSM (Persetujuan Akhir)" if is_jalur_cepat else "Catatan MSM (Resolusi)"
    )

    # ── 6. Context akhir ─────────────────────────────────────────────────────
    return {
        "fkp": {
            "id":                  str(fkp.id),
            "nomor_fkp":           fkp.nomor_fkp,
            "status":              fkp.status,
            "prioritas":           fkp.prioritas,
            "lokasi_pembelian":    fkp.lokasi_pembelian,
            "catatan_distributor": fkp.catatan_distributor,
            "tanggal_pengajuan":   fkp.tanggal_pengajuan,
            "tanggal_diterima_qc": tanggal_diterima_qc,
            # penanda approval → menentukan label & nama TTD kolom ke-4
            "approved_by_direktur":  fkp.approved_by_direktur,
            "approved_by_rsm_final": fkp.approved_by_rsm_final,
        },
        "pelanggan":               pelanggan_ctx,
        "items":                   enriched_items,
        # penandatangan
        "submitted_by_name":       submitted_by_name,
        "apsm_name":               apsm_name,
        "marketing_name":          marketing_name,
        "direktur_name":           direktur_name,
        "rsm_final_name":          rsm_final_name,
        # catatan Section C
        "catatan_marketing":       fkp.catatan_admin or "-",
        "catatan_msm_investigasi": fkp.catatan_rsm_investigasi or "-",
        "catatan_msm_final":       fkp.catatan_rsm_resolusi or "-",
        "label_catatan_msm_final": label_catatan_msm_final,
        "is_jalur_cepat":          is_jalur_cepat,
        "jalur_tampilan":          jalur_tampilan,
        "kolom_ttd":               kolom_ttd,
        # aset & meta dokumen
        "logo_base64":             load_logo_base64(),
        "qr_code_base64":          qr_code_base64,
        "generated_at":            datetime.now(timezone.utc),
        "fkp_kode_tracking":       fkp_kode_tracking,
    }


# ═════════════════════════════════════════════════════════════════════════════
# 2b. TANDA TANGAN (Tahap 4) — fungsi murni, tanpa DB
# ═════════════════════════════════════════════════════════════════════════════

def hitung_total_qty_jalur_tampilan(items: List["FkpItem"]) -> int:
    """
    Total qty klaim untuk penentuan jalur, dengan aturan yang SAMA dengan
    fkp_service._hitung_total_qty_jalur: hanya zak/ball/karton, tanpa konversi, basis qty
    saat pengajuan, kemasan efektif = item.jenis_kemasan (fallback product.jenis_kemasan).
    Dipakai HANYA untuk tampilan sementara saat fkp.jalur belum ditetapkan.
    """
    from app.models.fkp import KEMASAN_DIHITUNG_JALUR

    total = 0
    for item in items:
        kemasan = item.jenis_kemasan or (item.product.jenis_kemasan if item.product else None)
        if kemasan in KEMASAN_DIHITUNG_JALUR:
            total += item.qty
    return total


def tentukan_jalur_tampilan(jalur: Optional[str], total_qty_jalur: int) -> str:
    """
    Jalur untuk menyusun kolom ttd. fkp.jalur bila terisi; bila None (sebelum
    admin_ho_review) → aturan admin_ho_review (tepat BATAS_QTY_DIREKTUR masih jalur RSM).
    Jalur pcs tidak punya formulir (endpoint menolaknya) → tata letak jalur RSM.
    """
    from app.models.fkp import BATAS_QTY_DIREKTUR, JalurFkp

    if jalur in (JalurFkp.APPROVAL_RSM, JalurFkp.APPROVAL_DIREKTUR):
        return jalur
    if jalur is None and total_qty_jalur > BATAS_QTY_DIREKTUR:
        return JalurFkp.APPROVAL_DIREKTUR
    return JalurFkp.APPROVAL_RSM


def terapkan_aturan_apsm_satu_slot(
    ttd_aktif: Dict[str, dict], apsm_reviewer_id
) -> Dict[str, dict]:
    """
    APSM yang juga pengaju hanya punya satu ttd (slot pengaju). Bila slot APSM kosong dan
    reviewer APSM adalah penandatangan slot pengaju, kolom APSM menampilkan ttd pengaju
    yang sama. Return salinan; tidak mengubah argumen.
    """
    hasil = dict(ttd_aktif)
    pengaju = hasil.get("pengaju")
    if (
        "apsm" not in hasil
        and pengaju is not None
        and apsm_reviewer_id is not None
        and pengaju.get("user_id") == apsm_reviewer_id
    ):
        hasil["apsm"] = dict(pengaju)
    return hasil


def susun_kolom_ttd(
    slots: List[str],
    ttd_aktif: Dict[str, dict],
    nama_lama: Dict[str, str],
    tanggal_pengajuan: Optional[datetime] = None,
) -> List[Dict]:
    """
    Susun kolom ttd untuk template. `slots` menentukan jumlah/urutan kolom.

    ttd_aktif[slot] = {nama, instansi, signed_at, image_base64, user_id}
    Slot dengan ttd aktif: nama terang + gambar + tanggal signed_at; baris instansi hanya
    untuk pengaju. Slot tanpa ttd: nama dari `nama_lama`, tanpa gambar; tanggal kosong
    (pengaju: tanggal pengajuan) — tampilan sebelum fitur ttd digital.
    """
    lebar = f"{100 / len(slots):.4f}".rstrip("0").rstrip(".")
    kolom = []
    for slot in slots:
        judul, kecil = _LABEL_KOLOM_TTD[slot]
        ttd = ttd_aktif.get(slot)
        if ttd:
            nama = ttd["nama"]
            instansi = singkat_instansi(ttd.get("instansi")) if slot == "pengaju" else None
            tanggal = ttd["signed_at"]
            gambar = ttd.get("image_base64")
        else:
            nama = nama_lama.get(slot) or ""
            instansi = None
            tanggal = tanggal_pengajuan if slot == "pengaju" else None
            gambar = None
        kolom.append({
            "slot":     slot,
            "judul":    judul,
            "kecil":    kecil,
            "nama":     nama,
            "instansi": instansi,
            "tanggal":  tanggal,
            "gambar":   gambar,
            "lebar":    lebar,
        })
    return kolom


# ═════════════════════════════════════════════════════════════════════════════
# 3. RENDER
# ═════════════════════════════════════════════════════════════════════════════

def render_fkp_html(context: Dict) -> str:
    env = build_jinja_env(TEMPLATES_DIR)
    return env.get_template(TEMPLATE_NAME).render(**context)


def generate_fkp_pdf_from_context(context: Dict) -> bytes:
    return render_html_to_pdf(render_fkp_html(context))


# ═════════════════════════════════════════════════════════════════════════════
# 4. HELPER QUERY DB
# ═════════════════════════════════════════════════════════════════════════════

async def _get_kode_tracking_fkp(db, fkp) -> str:
    """
    Format: FKP{DDMMYY}{urutan 3 digit}, tanpa underscore.

    Urutan = jumlah FKP yang diajukan pada HARI KALENDER (WIB) yang sama dan
    waktu pengajuannya <= FKP ini (FKP ini ikut terhitung).

    (Versi lama membandingkan tanggal_pengajuan dengan '==' pada timestamp
    penuh, sehingga hasilnya selalu 1 → semua FKP berakhiran 001.)
    """
    from sqlmodel import select as sql_select
    from app.models.fkp import FkpComplaint

    diajukan = fkp.tanggal_pengajuan
    if diajukan is None:
        return ""
    if diajukan.tzinfo is None:
        diajukan = diajukan.replace(tzinfo=timezone.utc)

    diajukan_wib = diajukan.astimezone(WIB)
    awal_hari    = diajukan_wib.replace(hour=0, minute=0, second=0, microsecond=0)
    akhir_hari   = awal_hari + timedelta(days=1)

    result = await db.execute(
        sql_select(func.count()).select_from(FkpComplaint).where(
            FkpComplaint.tanggal_pengajuan >= awal_hari,
            FkpComplaint.tanggal_pengajuan < akhir_hari,
            FkpComplaint.tanggal_pengajuan <= diajukan,
        )
    )
    urutan = result.scalar_one()
    return f"FKP{diajukan_wib.strftime('%d%m%y')}{urutan:03d}"


async def _get_tanggal_diterima_qc(db, fkp) -> Optional[datetime]:
    """
    'Tanggal Diterima QC' diturunkan dari FkpStatusLog (bukan kolom sendiri):
      - Jalur reguler: transisi ke 'in_investigation'.
      - Jalur cepat  : transisi ke 'rsm_approval_final' (QC bekerja paralel,
                       tidak pernah ada 'in_investigation').
    Diambil log paling awal di antara keduanya.
    """
    from sqlmodel import select as sql_select
    from app.models.fkp import FkpStatus, FkpStatusLog

    result = await db.execute(
        sql_select(FkpStatusLog.changed_at)
        .where(
            FkpStatusLog.fkp_id == fkp.id,
            FkpStatusLog.status_baru.in_([
                FkpStatus.IN_INVESTIGATION,
                FkpStatus.RSM_APPROVAL_FINAL,
            ]),
        )
        .order_by(FkpStatusLog.changed_at.asc())
        .limit(1)
    )
    return result.scalar_one_or_none()


async def _get_user_id_log(db, fkp, status_baru: str):
    """User yang melakukan transisi PERTAMA ke `status_baru` (FkpStatusLog.changed_by)."""
    from sqlmodel import select as sql_select
    from app.models.fkp import FkpStatusLog

    result = await db.execute(
        sql_select(FkpStatusLog.changed_by)
        .where(
            FkpStatusLog.fkp_id == fkp.id,
            FkpStatusLog.status_baru == status_baru,
        )
        .order_by(FkpStatusLog.changed_at.asc())
        .limit(1)
    )
    return result.scalar_one_or_none()

async def _get_apsm_reviewer_name(db, fkp) -> str:
    """Nama reviewer APSM (pelaku transisi pertama ke APSM_REVIEWED). "" bila belum ada."""
    from app.models.fkp import FkpStatus

    reviewer_id = await _get_user_id_log(db, fkp, FkpStatus.APSM_REVIEWED)
    return await get_user_nama(db, reviewer_id)

async def ambil_ttd_aktif(db, fkp) -> Dict[str, dict]:
    """
    Tanda tangan digital AKTIF FKP → {slot: {nama, instansi, signed_at, image_base64, user_id}}.

    Gambar dibaca dari file aset lewat signature_asset_service.load_asset_base64: path
    dibatasi ke SIGNATURE_DIR dan sha256 file diverifikasi. Bila file hilang/berubah →
    SignatureAssetError (generate PDF gagal, sengaja; lihat docstring modul). Ttd yang
    sudah 'superseded' tidak ikut. Keabsahan segel (HMAC) / data pengajuan diperiksa di
    halaman verifikasi (Tahap 5), bukan di sini.
    """
    from fastapi.concurrency import run_in_threadpool
    from sqlmodel import select as sql_select

    from app.models.signature import (
        FkpSignature, StatusTtd, UserSignatureAsset,
    )
    from app.services import signature_asset_service as asset_svc

    rows = (
        await db.execute(
            sql_select(FkpSignature, UserSignatureAsset)
            .join(UserSignatureAsset, UserSignatureAsset.id == FkpSignature.asset_id)
            .where(FkpSignature.fkp_id == fkp.id, FkpSignature.status == StatusTtd.ACTIVE)
        )
    ).all()

    hasil: Dict[str, dict] = {}
    for sig, asset in rows:
        hasil[sig.slot] = {
            "nama":         sig.signer_nama_terang,
            "instansi":     sig.signer_instansi,
            "signed_at":    sig.signed_at,
            "image_base64": await run_in_threadpool(asset_svc.load_asset_base64, asset),
            "user_id":      sig.signer_user_id,
        }
    return hasil


# ═════════════════════════════════════════════════════════════════════════════
# 5. ENTRY POINT (dipanggil router)
# ═════════════════════════════════════════════════════════════════════════════

async def bangun_context_fkp(
    fkp_id:     UUID,
    db,
    upload_dir: str = "uploads",
) -> tuple[Dict, str]:
    """
    Query seluruh data FKP dari DB → context template.
    Return: (context, nomor_fkp). Raise ValueError bila FKP tidak ada.
    Dipakai generate_fkp_pdf() dan pratinjau HTML (satu jalur, tidak ada salinan).
    """
    from sqlmodel import select as sql_select

    from app.models.distributor import Distributor
    from app.models.fkp import FkpAttachment, FkpComplaint, FkpItem, FkpStatus
    from app.models.outlet import Outlet

    # ── FkpComplaint ─────────────────────────────────────────────────────────
    result = await db.execute(
        sql_select(FkpComplaint).where(FkpComplaint.id == fkp_id)
    )
    fkp = result.scalar_one_or_none()
    if fkp is None:
        raise ValueError(f"FKP {fkp_id} tidak ditemukan")

    # ── Outlet (opsional) ────────────────────────────────────────────────────
    outlet = None
    if fkp.outlet_id:
        r = await db.execute(sql_select(Outlet).where(Outlet.id == fkp.outlet_id))
        outlet = r.scalar_one_or_none()

    # ── Distributor ──────────────────────────────────────────────────────────
    distributor = None
    if fkp.distributor_id:
        r = await db.execute(
            sql_select(Distributor).where(Distributor.id == fkp.distributor_id)
        )
        distributor = r.scalar_one_or_none()

    # ── FkpItem — WAJIB eager load product (lazy-load crash di AsyncSession) ──
    r = await db.execute(
        sql_select(FkpItem)
        .where(FkpItem.fkp_id == fkp_id)
        .options(selectinload(FkpItem.product))
        .order_by(FkpItem.created_at)
    )
    items = r.scalars().all()

    # ── FkpAttachment ────────────────────────────────────────────────────────
    r = await db.execute(
        sql_select(FkpAttachment).where(FkpAttachment.fkp_id == fkp_id)
    )
    attachments = r.scalars().all()

    # ── Nama penandatangan (get_user_nama mengembalikan "" untuk None) ───────
    # Dipakai HANYA untuk slot yang belum punya ttd digital aktif (FKP lama).
    apsm_reviewer_id  = await _get_user_id_log(db, fkp, FkpStatus.APSM_REVIEWED)
    submitted_by_name = await get_user_nama(db, fkp.submitted_by)
    apsm_name         = await get_user_nama(db, apsm_reviewer_id)
    marketing_name    = await get_user_nama(db, fkp.handled_by)
    direktur_name     = await get_user_nama(db, fkp.approved_by_direktur)
    # RSM: jalur RSM → approved_by_rsm_final; jalur Direktur tidak punya kolom itu, RSM
    # yang menyetujui resolusi tercatat sebagai pelaku transisi ke direktur_approval.
    rsm_final_name    = await get_user_nama(db, fkp.approved_by_rsm_final) or await get_user_nama(
        db, await _get_user_id_log(db, fkp, FkpStatus.DIREKTUR_APPROVAL)
    )

    # ── Tanda tangan digital aktif (gambar + nama terang + signed_at) ─────────
    ttd_aktif = terapkan_aturan_apsm_satu_slot(await ambil_ttd_aktif(db, fkp), apsm_reviewer_id)

    # ── Turunan dari status log & nomor tracking ─────────────────────────────
    tanggal_diterima_qc = await _get_tanggal_diterima_qc(db, fkp)
    kode_tracking       = await _get_kode_tracking_fkp(db, fkp)

    context = build_fkp_context(
        fkp                 = fkp,
        outlet              = outlet,
        distributor         = distributor,
        items               = list(items),
        attachments         = list(attachments),
        submitted_by_name   = submitted_by_name,
        apsm_name           = apsm_name,
        marketing_name      = marketing_name,
        direktur_name       = direktur_name,
        rsm_final_name      = rsm_final_name,
        upload_dir          = upload_dir,
        base_url            = settings.FRONTEND_BASE_URL,
        fkp_kode_tracking   = kode_tracking,
        tanggal_diterima_qc = tanggal_diterima_qc,
        ttd_aktif           = ttd_aktif,
    )
    return context, fkp.nomor_fkp


async def generate_fkp_pdf(
    fkp_id:     UUID,
    db,
    upload_dir: str = "uploads",
    request_id: Optional[str] = None,
) -> tuple[bytes, str]:
    from app.services.signature_asset_service import SignatureAssetError

    try:
        context, nomor_fkp = await bangun_context_fkp(fkp_id, db, upload_dir)
    except SignatureAssetError as exc:
        # Detail teknis (path/hash) hanya ke log server, dikaitkan dengan request ID.
        logger.error(
            "PDF FKP gagal, aset ttd bermasalah: fkp=%s request_id=%s detail=%s",
            fkp_id, request_id, exc.detail_log(),
        )
        raise  # endpoint yang menerjemahkan ke HTTP 500 + exc.pesan_klien
    return generate_fkp_pdf_from_context(context), nomor_fkp