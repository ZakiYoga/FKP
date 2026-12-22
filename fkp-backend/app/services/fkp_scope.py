"""
Scope data FKP per role sebagai kondisi SQL (subquery).

Aturannya MENIRU `list_fkp()` di fkp_service.py (outlet via Outlet.pic_user_id, distributor via
DistributorUser, sc_spv via ScSpvDistributor, apsm via Area.pic_user_id, finance via potong tagihan,
role global tanpa filter) supaya angka dashboard sama dengan daftar FKP yang dilihat pengguna.
Paritas keduanya dijaga oleh tests/test_dashboard_scope_parity.py.

Disarankan: ubah `list_fkp()` agar memakai fungsi ini juga, sehingga hanya ada satu definisi scope.
"""
from typing import List

from sqlalchemy import ColumnElement, and_, false, select

from app.models.area import Area
from app.models.distributor import Distributor, DistributorUser
from app.models.fkp import FkpComplaint, FkpResolution, FkpStatus, TipeResolusi
from app.models.outlet import Outlet
from app.models.sc_spv import ScSpvDistributor
from app.models.user import User

# Sama dengan _ROLE_GLOBAL_ACCESS di fkp_service.py
GLOBAL_FKP_ROLES = frozenset({"admin_ho", "qc", "rsm", "direktur", "warehouse", "superadmin"})
CREATOR_ROLES = frozenset({"outlet", "distributor", "sc_spv", "apsm"})


def build_fkp_scope(user: User, kode_role: str) -> List[ColumnElement]:
    """Kondisi WHERE pada FkpComplaint. List kosong = tanpa pembatasan (role global)."""
    if kode_role in GLOBAL_FKP_ROLES:
        return []
    if kode_role == "outlet":
        return [FkpComplaint.outlet_id.in_(select(Outlet.id).where(Outlet.pic_user_id == user.id))]
    if kode_role == "distributor":
        return [
            FkpComplaint.distributor_id.in_(
                select(DistributorUser.distributor_id).where(DistributorUser.user_id == user.id)
            )
        ]
    if kode_role == "sc_spv":
        return [
            FkpComplaint.distributor_id.in_(
                select(ScSpvDistributor.distributor_id).where(ScSpvDistributor.sc_spv_user_id == user.id)
            )
        ]
    if kode_role == "apsm":
        return [
            FkpComplaint.distributor_id.in_(
                select(Distributor.id).where(
                    Distributor.area_id.in_(select(Area.id).where(Area.pic_user_id == user.id))
                )
            )
        ]
    if kode_role == "finance":
        return [
            FkpComplaint.status.in_(list(FkpStatus.FINANCE_VISIBLE)),
            FkpComplaint.id.in_(
                select(FkpResolution.fkp_id).where(FkpResolution.tipe_resolusi == TipeResolusi.POTONG_TAGIHAN)
            ),
        ]
    return [false()]  # role lain: tidak melihat apa pun (sama dengan list_fkp)


def scope_and_draft_rule(user: User, kode_role: str) -> List[ColumnElement]:
    """Scope + aturan draft: draft hanya terlihat oleh role pembuat FKP."""
    conds = build_fkp_scope(user, kode_role)
    if kode_role not in CREATOR_ROLES:
        conds = [*conds, FkpComplaint.status != FkpStatus.DRAFT]
    return conds


def all_of(conds: List[ColumnElement]) -> ColumnElement:
    from sqlalchemy import true

    return and_(*conds) if conds else true()
