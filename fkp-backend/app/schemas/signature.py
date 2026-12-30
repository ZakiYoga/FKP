import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field


class SignatureAssetCreate(BaseModel):
    """Body POST /api/signature-assets. png_base64: base64 mentah atau data URL PNG."""
    nama_terang: str = Field(max_length=500)  # dibatasi 3..100 oleh validasi_nama_terang
    png_base64: str = Field(min_length=1)


class SignatureAssetResponse(BaseModel):
    """Sengaja TIDAK memuat file_path dan file_hash."""
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    nama_terang: str
    sumber: str
    status: str
    created_at: datetime
