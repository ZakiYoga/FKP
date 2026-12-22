"""
app/services/investigasi_qc_pdf_service.py

Service generate PDF "Data Investigasi Komplain" (lampiran BAPKP) — Jinja2 + WeasyPrint.

DIBUAT SAAT DIUNDUH (on-demand). Dokumen ini internal-only, jadi:
  - TIDAK disimpan sebagai FkpDocument
  - TIDAK ditulis ke folder uploads (atau disk mana pun)
Tidak ada nomor dokumen / revisi / tanggal dokumen, tidak ada QR, tidak ada tanda
tangan, tidak ada lampiran foto.

ALUR:
  generate_investigasi_pdf()
    ├─ _get_or_404()                       ← FKP ada? draft ditolak
    ├─ _build_investigasi_response()       ← data + hitungan umur (investigasi_qc_service)
    ├─ build_investigasi_context()         ← InvestigasiResponse -> dict untuk template
    └─ generate_investigasi_pdf_from_context()
         └─ render_investigasi_html() → render_html_to_pdf()  (di threadpool)

Template: app/templates/INVESTIGASI/investigasi_qc_template.html.
_macros.html dipakai bersama dari templates/FKP (lokasi dari fkp_pdf_service.TEMPLATES_DIR).
"""

from __future__ import annotations

import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, Tuple

from fastapi import HTTPException
from starlette.concurrency import run_in_threadpool

from app.models.fkp import FkpStatus
from app.schemas.investigasi_qc import InvestigasiResponse
from app.services.fkp_pdf_service import TEMPLATES_DIR as FKP_TEMPLATES_DIR
from app.services.fkp_service import _get_or_404
from app.services.investigasi_qc_service import _build_investigasi_response
from app.services.pdf_utils import build_jinja_env, load_logo_base64, render_html_to_pdf

TEMPLATES_DIR = Path(__file__).parent.parent / "templates" / "INVESTIGASI"
TEMPLATE_NAME = "investigasi_qc_template.html"


def build_investigasi_context(resp: InvestigasiResponse) -> Dict[str, Any]:
    """
    InvestigasiResponse -> context template. Semua FkpItem ikut (urut created_at, dijamin
    oleh _build_investigasi_response), termasuk yang belum punya data investigasi
    (bagian tersimpannya objek kosong -> template menampilkan "-").
    tanggal_diterima_qc sudah diturunkan dari FkpStatusLog di _build_investigasi_response.
    """
    data = resp.model_dump()
    return {
        "logo_base64": load_logo_base64(),
        "generated_at": datetime.now(timezone.utc),
        "fkp": data["fkp"],
        "items": data["items"],
    }


def render_investigasi_html(context: Dict[str, Any]) -> str:
    env = build_jinja_env([TEMPLATES_DIR, FKP_TEMPLATES_DIR])
    return env.get_template(TEMPLATE_NAME).render(**context)


def generate_investigasi_pdf_from_context(context: Dict[str, Any]) -> bytes:
    return render_html_to_pdf(render_investigasi_html(context))


async def generate_investigasi_pdf(fkp_id: uuid.UUID, db) -> Tuple[bytes, str]:
    """
    Return (pdf_bytes, nomor_fkp). TIDAK memeriksa permission/role: pemanggil (router)
    wajib melakukannya. FKP tidak ada -> HTTPException 404 (dari _get_or_404);
    FKP draft -> HTTPException 400.
    """
    fkp = await _get_or_404(fkp_id, db)
    if fkp.status == FkpStatus.DRAFT:
        raise HTTPException(
            status_code=400,
            detail="Data investigasi tidak tersedia untuk FKP berstatus draft.",
        )

    resp = await _build_investigasi_response(fkp_id, db)
    context = build_investigasi_context(resp)
    # WeasyPrint CPU-bound & sinkron: jangan blokir event loop.
    pdf_bytes = await run_in_threadpool(generate_investigasi_pdf_from_context, context)
    return pdf_bytes, resp.fkp.nomor_fkp