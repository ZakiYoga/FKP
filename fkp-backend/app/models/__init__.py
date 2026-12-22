# Import semua model di sini agar Alembic bisa mendeteksi semua tabel
# saat generate migrasi. Urutan import penting (model dengan FK belakangan).

from app.models.wilayah import Provinsi, KabupatenKota, Kecamatan, Kelurahan
from app.models.permission import Permission
from app.models.role import Role, RolePermission
from app.models.user import User
from app.models.auth_token import AuthToken
from app.models.area import Area, AreaProvince
from app.models.distributor import Distributor, DistributorUser
from app.models.outlet import Outlet
from app.models.sc_spv import ScSpvDistributor, ApsmScSpv, RsmApsm
from app.models.product import ProductCatalog, ProductKemasan
from app.models.fkp import (
    FkpComplaint, FkpItem, FkpStatusLog,
    FkpResolution, FkpAttachment, FkpDocument,
)
from app.models.sample import SampleShipment, SampleStatusLog
from app.models.investigasi_qc import (
    FkpInvestigasiQc, FkpInvestigasiQcItem, FkpInvestigasiHasilUji,
    FkpInvestigasiKiriman, FkpInvestigasiKirimanBaris, FkpInvestigasiProduksi,
)
from app.models.bapkp import FkpBapkp
from app.models.warehouse import WarehouseSuratJalan, WarehouseSuratJalanItem
from app.models.notification import Notification
from app.models.testimoni import FkpTestimoni
from app.models.signature import UserSignatureAsset, FkpSignature
from app.models.auth_attempt import AuthAttemptLimit

__all__ = [
    "Provinsi", "KabupatenKota", "Kecamatan", "Kelurahan",
    "Role", "RolePermission", "Permission",
    "User", "AuthToken",
    "Area", "AreaProvince",
    "Distributor", "DistributorUser",
    "Outlet",
    "ScSpvDistributor", "ApsmScSpv", "RsmApsm",
    "ProductCatalog", "ProductKemasan",
    "FkpComplaint", "FkpItem", "FkpStatusLog",
    "FkpResolution", "FkpAttachment", "FkpDocument",
    "FkpBapkp",
    "SampleShipment", "SampleStatusLog",
    "WarehouseSuratJalan", "WarehouseSuratJalanItem",
    "Notification", "FkpTestimoni",
    "UserSignatureAsset", "FkpSignature", "AuthAttemptLimit",
    "FkpInvestigasiQc", "FkpInvestigasiQcItem", "FkpInvestigasiHasilUji",
    "FkpInvestigasiKiriman", "FkpInvestigasiKirimanBaris", "FkpInvestigasiProduksi",
]