"""
app/services/pdf_utils.py

Utilitas bersama untuk semua service generate PDF.
Di-import oleh fkp_pdf_service.py, bapkp_pdf_service.py,
investigasi_qc_pdf_service.py dan berita_acara_pdf_service.py.

Perubahan Tahap 2: nama_hari_id, format_hari_tanggal.
Perubahan Tahap 3: build_jinja_env menerima satu direktori ATAU list direktori,
format_angka_id, format_cetak_wib.
"""

from __future__ import annotations

import base64
from datetime import date, datetime, timedelta, timezone
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation
from io import BytesIO
from pathlib import Path
from typing import Any, Optional

import qrcode
from jinja2 import Environment, FileSystemLoader, select_autoescape

# ─── Path assets ─────────────────────────────────────────────────────────────

LOGO_PATH = Path(__file__).parent.parent.parent / "assets" / "logo.png"

_WIB = timezone(timedelta(hours=7))


# ─── Jinja2 Filters ──────────────────────────────────────────────────────────

_BULAN_ID = [
    "", "Januari", "Februari", "Maret", "April", "Mei", "Juni",
    "Juli", "Agustus", "September", "Oktober", "November", "Desember",
]

_HARI_ID = ["Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Minggu"]


def format_date(value: Any) -> str:
    if value is None:
        return "—"
    if isinstance(value, str):
        try:
            value = date.fromisoformat(value[:10])
        except ValueError:
            return value
    if isinstance(value, datetime):
        if value.tzinfo is not None:
            value = value.astimezone(_WIB)
        value = value.date()
    if isinstance(value, date):
        return f"{value.day} {_BULAN_ID[value.month]} {value.year}"
    return str(value)


def format_date_long(value: Any) -> str:
    """
    Alias format_date — dipakai di kalimat pembuka Berita Acara.
    Mis.: '15 Mei 2026'
    """
    return format_date(value)


def format_datetime_id(value: Any) -> str:
    """
    Format datetime (disimpan UTC) -> string Indonesia, dikonversi ke WIB (UTC+7).
    Contoh: '18 September 2026, Pukul 08.00 PM'
    """
    if value is None:
        return "—"
    if isinstance(value, str):
        try:
            value = datetime.fromisoformat(value)
        except ValueError:
            return value
    if not isinstance(value, datetime):
        return str(value)

    if value.tzinfo is not None:
        value_wib = value.astimezone(_WIB)
    else:
        value_wib = value.replace(tzinfo=timezone.utc).astimezone(_WIB)

    tanggal = f"{value_wib.day} {_BULAN_ID[value_wib.month]} {value_wib.year}"
    jam12 = value_wib.strftime("%I.%M")
    ampm = value_wib.strftime("%p")
    return f"{tanggal}, {jam12} {ampm}"


def _ke_tanggal_wib(value: Any) -> Optional[date]:
    """date / datetime (aware -> WIB) / string ISO -> date. None bila tidak bisa dibaca."""
    if value is None:
        return None
    if isinstance(value, str):
        try:
            value = date.fromisoformat(value[:10])
        except ValueError:
            return None
    if isinstance(value, datetime):
        if value.tzinfo is not None:
            value = value.astimezone(_WIB)
        return value.date()
    return value if isinstance(value, date) else None


def nama_hari_id(value: Any) -> Optional[str]:
    """date/datetime -> 'Senin'..'Minggu'. None bila kosong. datetime aware dibaca WIB."""
    d = _ke_tanggal_wib(value)
    return _HARI_ID[d.weekday()] if d else None


def format_hari_tanggal(value: Any) -> str:
    """Contoh: 'Selasa, 12 Mei 2026'. None -> '—'."""
    d = _ke_tanggal_wib(value)
    if d is None:
        return "—"
    return f"{_HARI_ID[d.weekday()]}, {d.day} {_BULAN_ID[d.month]} {d.year}"


def format_angka_id(value: Any, desimal: int = 2) -> str:
    """
    Angka -> koma desimal Indonesia, tanpa pemisah ribuan. Contoh: 12.5 -> '12,50',
    0.31 -> '0,31', 12 -> '12,00'. None / kosong / bukan angka hingga -> '-'.
    """
    if value is None or value == "":
        return "-"
    try:
        d = Decimal(str(value))
    except (InvalidOperation, ValueError):
        return str(value)
    if not d.is_finite():
        return "-"
    kuantum = Decimal(1).scaleb(-desimal) if desimal > 0 else Decimal(1)
    d = d.quantize(kuantum, rounding=ROUND_HALF_UP)
    return f"{d:f}".replace(".", ",")


def format_cetak_wib(value: Any) -> str:
    """Untuk footer 'Dicetak': dd/mm/yyyy HH:MM dalam WIB. datetime naif dianggap UTC."""
    if not isinstance(value, datetime):
        return "__/__/20__ __:__"
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.astimezone(_WIB).strftime("%d/%m/%Y %H:%M")


# ─── File helpers ─────────────────────────────────────────────────────────────

def load_logo_base64() -> Optional[str]:
    """Baca logo perusahaan dari disk → base64 string. None jika file tidak ada."""
    if LOGO_PATH.exists():
        with open(LOGO_PATH, "rb") as f:
            return base64.b64encode(f.read()).decode()
    return None


def load_file_base64(upload_dir: str, url: str) -> Optional[str]:
    """
    Resolve path/URL file upload → base64 string untuk embed di HTML.
    Mendukung path relatif '/uploads/...' maupun path absolut.
    """
    if not url:
        return None
    try:
        if url.startswith("/uploads/"):
            path = Path(upload_dir) / url.removeprefix("/uploads/")
        else:
            path = Path(url)
        if path.exists():
            with open(path, "rb") as f:
                return base64.b64encode(f.read()).decode()
    except Exception:
        pass
    return None


def generate_qr_base64(data: str) -> str:
    """
    Generate QR code dari string `data` → PNG di-encode base64.
    Dipakai untuk embed QR (mis. link tracking FKP) langsung ke template PDF
    via <img src="data:image/png;base64,{{ qr_code_base64 }}">.

    QR ini digenerate ulang di server (bukan pakai hasil canvas dari frontend)
    karena WeasyPrint/xhtml2pdf tidak menjalankan JS browser sama sekali.
    """
    qr = qrcode.QRCode(
        version=1,
        error_correction=qrcode.constants.ERROR_CORRECT_M,
        box_size=8,
        border=2,
    )
    qr.add_data(data)
    qr.make(fit=True)
    img = qr.make_image(fill_color="black", back_color="white")

    buffer = BytesIO()
    img.save(buffer, format="PNG")
    return base64.b64encode(buffer.getvalue()).decode()


# ─── Jinja2 Environment builder ───────────────────────────────────────────────

def _filter_attachments(attachments: list, tipe: str) -> list:
    """Kembalikan SEMUA attachment dengan tipe_dokumen tertentu."""
    return [att for att in (attachments or []) if att.get("tipe_dokumen") == tipe]


def _has_attachments(items: list) -> bool:
    return any(item.get("attachments") for item in (items or []))


def build_jinja_env(templates_dir) -> Environment:
    """
    templates_dir: satu direktori ATAU list/tuple direktori (dicari berurutan,
    FileSystemLoader). List dipakai supaya _macros.html (templates/FKP) bisa
    dipakai bersama template lain tanpa disalin.
    """
    if isinstance(templates_dir, (list, tuple)):
        search_path = [str(p) for p in templates_dir]
    else:
        search_path = str(templates_dir)

    env = Environment(
        loader=FileSystemLoader(search_path),
        autoescape=select_autoescape(["html"]),
    )
    env.filters["format_date"]          = format_date
    env.filters["format_date_long"]     = format_date_long
    env.filters["has_attachments"]      = _has_attachments
    env.filters["filter_attachments"]   = _filter_attachments
    env.filters["format_datetime_id"]   = format_datetime_id
    env.filters["format_hari_tanggal"]  = format_hari_tanggal
    env.filters["nama_hari_id"]         = nama_hari_id
    env.filters["format_angka_id"]      = format_angka_id
    env.filters["format_cetak_wib"]     = format_cetak_wib
    # Kalau ada find_attachment lama, tetap pertahankan:
    # env.filters["find_attachment"]  = _find_attachment
    return env


# ─── PDF renderer ─────────────────────────────────────────────────────────────

def render_html_to_pdf(html_str: str) -> bytes:
    """
    Render HTML string → PDF bytes menggunakan WeasyPrint.
    """
    from weasyprint import HTML

    buffer = BytesIO()
    HTML(string=html_str).write_pdf(buffer)
    return buffer.getvalue()


# ─── DB helper ────────────────────────────────────────────────────────────────

async def get_user_nama(db, user_id) -> str:
    """
    Ambil User.full_name dari DB berdasarkan UUID.
    Return string kosong jika user_id None atau tidak ditemukan.
    Dipakai oleh semua service PDF untuk resolve nama TTD.
    """
    if not user_id:
        return ""
    from sqlmodel import select as sql_select
    from app.models.user import User

    result = await db.execute(sql_select(User).where(User.id == user_id))
    user = result.scalar_one_or_none()
    return user.full_name if user else ""