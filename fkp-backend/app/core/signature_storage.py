"""
Validasi & persiapan folder aset tanda tangan (SIGNATURE_DIR) saat startup.

Validasi yang bisa dilakukan murni dari nilai setting (wajib diisi di luar
DEBUG, tidak di dalam UPLOAD_DIR) ada di Settings._validasi_signature_dir.
Di sini sisanya, yang butuh akses filesystem / daftar static mount:
  - SIGNATURE_DIR tidak boleh sama dengan / di dalam folder static mount publik
  - di luar DEBUG: folder harus bisa dibuat dan writable
Semua kegagalan -> RuntimeError (aplikasi gagal start).
"""
import logging
import os
from pathlib import Path
from typing import Iterable

from app.core.config import path_sama_atau_di_dalam, settings

logger = logging.getLogger(__name__)


def siapkan_signature_dir(
    static_dirs: Iterable[str | Path] = (),
    *,
    signature_dir: str | None = None,
    upload_dir: str | None = None,
    debug: bool | None = None,
) -> Path:
    """Validasi SIGNATURE_DIR; return path hasil resolve. Raise RuntimeError bila tidak valid."""
    signature_dir = signature_dir if signature_dir is not None else settings.SIGNATURE_DIR
    upload_dir = upload_dir if upload_dir is not None else settings.UPLOAD_DIR
    debug = settings.DEBUG if debug is None else debug

    if not signature_dir or not signature_dir.strip():
        raise RuntimeError("SIGNATURE_DIR kosong. Isi lewat env var SIGNATURE_DIR.")

    resolved = Path(signature_dir).resolve()

    if path_sama_atau_di_dalam(resolved, upload_dir):
        raise RuntimeError(
            f"SIGNATURE_DIR ({resolved}) tidak boleh sama dengan atau berada di dalam "
            f"UPLOAD_DIR ({Path(upload_dir).resolve()})."
        )
    for static_dir in static_dirs:
        if path_sama_atau_di_dalam(resolved, static_dir):
            raise RuntimeError(
                f"SIGNATURE_DIR ({resolved}) tidak boleh sama dengan atau berada di dalam "
                f"folder static mount publik ({Path(static_dir).resolve()})."
            )

    if not debug:
        try:
            os.makedirs(resolved, exist_ok=True)
        except OSError as exc:
            raise RuntimeError(
                f"SIGNATURE_DIR ({resolved}) tidak bisa dibuat: {exc}"
            ) from exc
        if not os.access(resolved, os.W_OK):
            raise RuntimeError(f"SIGNATURE_DIR ({resolved}) tidak writable.")

    return resolved
