"""
Dashboard FKP — layanan baca (read-only).

Tiga keluaran, semuanya ter-scope per role dengan aturan yang sama dengan `list_fkp()`:
  * build_summary   -> kondisi SAAT INI (antrian, KPI snapshot, tahapan, umur, FKP terbaru)
  * build_analytics -> data yang mengikuti PERIODE (grafik, kategori, peringkat, KPI periodik)
  * build_calendar  -> FKP yang masuk pada satu bulan (WIB)

Prinsip implementasi (lihat docs/DOKUMENTASI_API_DASHBOARD.md bagian 11):
  * agregasi di database (GROUP BY / window), tidak memuat objek ORM untuk dihitung di Python
  * JUMLAH QUERY TIDAK BERGANTUNG PADA JUMLAH BARIS: satu query per dataset; nama distributor/outlet,
    produk pertama, dan qty untuk item antrian diambil sekali secara batch (bukan per baris)
  * hanya dataset yang dibutuhkan role yang dihitung (dashboard_requirements.REQUIRED)
  * semua hari/bulan = hari kalender WIB
"""
from __future__ import annotations

import uuid
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Sequence, Tuple

from sqlalchemy import (
    Date,
    DateTime,
    Integer,
    Interval,
    String,
    and_,
    case,
    cast,
    desc,
    distinct,
    exists,
    func,
    literal,
    literal_column,
    not_,
    or_,
    select,
)
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.area import Area
from app.models.bapkp import FkpBapkp
from app.models.distributor import Distributor, DistributorUser
from app.models.fkp import (
    BATAS_QTY_DIREKTUR,
    KEMASAN_DIHITUNG_JALUR,
    FkpAttachment,
    FkpComplaint,
    FkpItem,
    FkpResolution,
    FkpStatus,
    FkpStatusLog,
    JenisKeluhan,
    MetodePenangananFisik,
    SuratJalanStatus,
    TipeDokumen,
    TipeResolusi,
)
from app.models.outlet import Outlet
from app.models.product import JenisKemasan, ProductCatalog
from app.models.warehouse import WarehouseSuratJalan
from app.models.sample import SampleShipment, SampleStatusLog
from app.models.sc_spv import ScSpvDistributor
from app.models.testimoni import FkpTestimoni
from app.models.user import User
from app.schemas.dashboard import (
    AgingBucket,
    CalendarFkp,
    CategoryDatum,
    DashboardAnalytics,
    DashboardSummary,
    KpiItem,
    PeriodeInfo,
    Queue,
    QueueItem,
    RankItem,
    RatingSummary,
    RecentFkp,
    SeriesDef,
    StageDatum,
    TimeSeries,
)
from app.services.dashboard_requirements import REQUIRED
from app.services.fkp_scope import CREATOR_ROLES, scope_and_draft_rule
from app.services.fkp_service import STATUS_QC_PARALEL
from app.services.investigasi_qc_service import STATUS_QC_BOLEH_ISI

WIB = timezone(timedelta(hours=7))
WIB_TZ = "Asia/Jakarta"
DASHBOARD_ROLES = frozenset(
    {"outlet", "distributor", "sc_spv", "apsm", "admin_ho", "rsm", "qc", "warehouse", "direktur", "finance"}
)
MAX_QUEUE_ITEMS = 8
MAX_PERIODE_HARI = 92
STATUS_BOLEH_BUAT_BAPKP = STATUS_QC_BOLEH_ISI
TESTIMONI_DEADLINE_HARI = 45

# Rute FE (SESUAIKAN dengan router FE; nilai ini dikirim sebagai `href`).
HREF_FKP_LIST = "/fkp"
HREF_REGISTRASI_OUTLET = "/outlet-registrations"

# Warna kategori = TONE_HEX di FE (Tailwind v4, tingkat 400). Harus sama dengan constants.ts FE.
TONE_HEX = {
    "teal": "#00d5be", "indigo": "#7c86ff", "amber": "#ffb900", "rose": "#ff637e",
    "emerald": "#00d492", "violet": "#a684ff", "sky": "#00bcff", "slate": "#99a1af",
}

# SLA (jam) — USULAN AWAL, belum keputusan bisnis. Satu-satunya tempat angka SLA di backend.
SLA_FKP_JAM: Dict[str, int] = {
    FkpStatus.SUBMITTED: 24, FkpStatus.APSM_REVIEWED: 24,
    FkpStatus.RSM_APPROVAL_INVESTIGASI: 48, FkpStatus.RSM_APPROVAL_RESOLUSI: 48, FkpStatus.RSM_APPROVAL_FINAL: 48,
    FkpStatus.IN_INVESTIGATION: 120, FkpStatus.INVESTIGATED: 24, FkpStatus.DIREKTUR_APPROVAL: 72,
    FkpStatus.ACCEPTED: 48, FkpStatus.IN_PROCESS: 168, FkpStatus.NEED_REVISION: 72, FkpStatus.PCS_DITANGANI_APSM: 72,
}
SLA_SAMPLE_JAM: Dict[str, int] = {
    "shipped": 72, "delivered": 24, "received_by_warehouse": 24, "forwarded_to_qc": 24, "under_qc_review": 120,
}
SLA_SJ_ISSUED_JAM = 48
SLA_OUTLET_JAM = 48

# Antrian yang dihitung sebagai "menunggu role ini" (perlu_tindakan, sla_terlambat, umur_antrian).
ACTION_QUEUES: Dict[str, Tuple[str, ...]] = {
    "outlet": ("perlu_revisi", "draft_belum_submit"),
    "distributor": ("perlu_revisi", "draft_belum_submit", "outlet_menunggu"),
    "sc_spv": ("perlu_revisi", "outlet_menunggu"),
    "apsm": ("antrian_review", "antrian_pcs", "outlet_menunggu"),
    "admin_ho": ("antrian_jalur", "antrian_resolusi", "antrian_warehouse", "antrian_tutup"),
    "rsm": ("antrian_rsm_investigasi", "antrian_rsm_final", "antrian_rsm_resolusi"),
    "qc": ("antrian_investigasi", "antrian_paralel", "antrian_sample"),
    "warehouse": ("antrian_sample_masuk", "antrian_sample_serahkan", "antrian_sj_buat", "antrian_sj_kirim"),
    "direktur": ("antrian_direktur",),
    "finance": ("antrian_invoice", "antrian_transfer"),
}
# KPI snapshot yang cukup dibaca dari total sebuah antrian.
KPI_FROM_QUEUE = {
    "sample_menunggu_periksa": "antrian_sample", "catatan_paralel_menunggu": "antrian_paralel",
    "sample_menunggu_terima": "antrian_sample_masuk", "sj_siap_dibuat": "antrian_sj_buat",
    "menunggu_direktur": "antrian_direktur", "invoice_menunggu": "antrian_invoice",
    "transfer_menunggu": "antrian_transfer", "outlet_pending": "outlet_menunggu",
}
BLOCKER_COLOR = {
    "Siap ditutup": "emerald", "Menunggu catatan QC": "sky", "Resolusi belum dibuat": "slate",
    "Menunggu transfer Finance": "amber", "Menunggu surat jalan diterima": "indigo", "Menunggu BA pemusnahan": "violet",
}
LABEL_KELUHAN_EXTRA = {"kualitas_tidak_sesuai": "Kualitas tidak sesuai"}  # tidak ada di JenisKeluhan.LABELS

STATUS_GROUPS: List[Tuple[str, str, str, Tuple[str, ...]]] = [
    ("draft", "Draft", "slate", (FkpStatus.DRAFT,)),
    ("revisi", "Perlu revisi", "amber", (FkpStatus.NEED_REVISION,)),
    ("review", "Menunggu review", "indigo", (FkpStatus.SUBMITTED, FkpStatus.APSM_REVIEWED)),
    ("pcs", "Ditangani APSM (pcs)", "amber", (FkpStatus.PCS_DITANGANI_APSM,)),
    ("approval", "Menunggu approval", "violet",
     (FkpStatus.RSM_APPROVAL_INVESTIGASI, FkpStatus.RSM_APPROVAL_FINAL, FkpStatus.RSM_APPROVAL_RESOLUSI, FkpStatus.DIREKTUR_APPROVAL)),
    ("investigasi", "Investigasi QC", "sky", (FkpStatus.IN_INVESTIGATION, FkpStatus.INVESTIGATED)),
    ("resolusi", "Resolusi berjalan", "teal", (FkpStatus.ACCEPTED, FkpStatus.IN_PROCESS)),
    ("selesai", "Selesai", "emerald", (FkpStatus.CLOSED,)),
    ("ditolak", "Ditolak", "rose", (FkpStatus.REJECTED,)),
]
MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"]


# ═══════════════════════════════════════════════════════════════════════════
# Ekspresi SQL bersama
# ═══════════════════════════════════════════════════════════════════════════
def _since_fkp():
    """Waktu FKP masuk ke status SEKARANG (log status terakhir ke status itu); draft = created_at."""
    latest = (
        select(func.max(FkpStatusLog.changed_at))
        .where(FkpStatusLog.fkp_id == FkpComplaint.id, FkpStatusLog.status_baru == FkpComplaint.status)
        .correlate(FkpComplaint)
        .scalar_subquery()
    )
    return case(
        (FkpComplaint.status == FkpStatus.DRAFT, FkpComplaint.created_at),
        else_=func.coalesce(latest, FkpComplaint.updated_at),
    )


def _sla_case(column, table: Dict[str, int]):
    return case(*[(column == k, v) for k, v in table.items()], else_=None)


def _qc_ok():
    """Sama dengan fkp_service._sudah_diinvestigasi_qc: log 'investigated' ATAU catatan_qc terisi ATAU
    ada persentase_disetujui_qc pada item."""
    return or_(
        exists(
            select(1)
            .where(FkpStatusLog.fkp_id == FkpComplaint.id, FkpStatusLog.status_baru == FkpStatus.INVESTIGATED)
            .correlate(FkpComplaint)
        ),
        func.length(func.regexp_replace(func.coalesce(FkpComplaint.catatan_qc, ""), r"\s", "", "g")) > 0,
        exists(
            select(1)
            .where(FkpItem.fkp_id == FkpComplaint.id, FkpItem.persentase_disetujui_qc.is_not(None))
            .correlate(FkpComplaint)
        ),
    )


def _sj_all_delivered():
    """Sama dengan warehouse_service.surat_jalan_sudah_delivered: >=1 surat jalan dan SEMUANYA delivered."""
    return and_(
        exists(select(1).where(WarehouseSuratJalan.fkp_id == FkpComplaint.id).correlate(FkpComplaint)),
        not_(
            exists(
                select(1)
                .where(WarehouseSuratJalan.fkp_id == FkpComplaint.id, WarehouseSuratJalan.status != SuratJalanStatus.DELIVERED)
                .correlate(FkpComplaint)
            )
        ),
    )


def _ba_uploaded():
    tipe_ba = case(
        (FkpResolution.tipe_resolusi == TipeResolusi.TUKAR_BARANG, TipeDokumen.BERITA_ACARA_PEMUSNAHAN_TUKAR_BARANG),
        else_=TipeDokumen.BERITA_ACARA_PEMUSNAHAN,
    )
    return exists(
        select(1)
        .where(FkpAttachment.fkp_id == FkpComplaint.id, FkpAttachment.tipe_dokumen == tipe_ba)
        .correlate(FkpComplaint, FkpResolution)
    )


def _close_blocker_flags():
    """Urutan gate sama dengan close_fkp(); FkpResolution harus di-OUTER JOIN oleh pemanggil."""
    return [
        ("Menunggu catatan QC", not_(_qc_ok())),
        ("Resolusi belum dibuat", FkpResolution.id.is_(None)),
        ("Menunggu transfer Finance",
         and_(FkpResolution.tipe_resolusi == TipeResolusi.POTONG_TAGIHAN, FkpResolution.diproses_finance.is_not(True))),
        ("Menunggu surat jalan diterima",
         and_(FkpResolution.tipe_resolusi == TipeResolusi.TUKAR_BARANG, not_(_sj_all_delivered()))),
        ("Menunggu BA pemusnahan",
         and_(FkpResolution.metode_penanganan_fisik == MetodePenangananFisik.DIMUSNAHKAN, not_(_ba_uploaded()))),
    ]


def _close_blocker_case():
    return case(*[(flag, label) for label, flag in _close_blocker_flags()], else_=None)


def _n_close_blockers():
    return sum((cast(case((flag, 1), else_=0), Integer) for _, flag in _close_blocker_flags()), literal(0))


def _qty_total():
    """Sama dengan fkp_service._hitung_total_qty_jalur: jumlah qty item berkemasan zak/ball/karton."""
    return (
        select(func.coalesce(func.sum(FkpItem.qty), 0))
        .select_from(FkpItem)
        .join(ProductCatalog, ProductCatalog.id == FkpItem.product_id)
        .where(
            FkpItem.fkp_id == FkpComplaint.id,
            func.coalesce(FkpItem.jenis_kemasan, ProductCatalog.jenis_kemasan).in_(list(KEMASAN_DIHITUNG_JALUR)),
        )
        .correlate(FkpComplaint)
        .scalar_subquery()
    )


def _first_item_scalar(column):
    return (
        select(column)
        .select_from(FkpItem)
        .join(ProductCatalog, ProductCatalog.id == FkpItem.product_id)
        .where(FkpItem.fkp_id == FkpComplaint.id)
        .order_by(FkpItem.created_at, FkpItem.id)
        .limit(1)
        .correlate(FkpComplaint)
        .scalar_subquery()
    )


# Zona waktu dan 'month' HARUS literal inline, bukan parameter terikat: ekspresi yang sama dipakai di SELECT dan
# GROUP BY, dan Postgres menganggap `timezone($1, col)` dan `timezone($2, col)` sebagai ekspresi berbeda.
_TZ_LITERAL = literal_column("'Asia/Jakarta'")
_MONTH_LITERAL = literal_column("'month'")


def _wib_date(column):
    return cast(func.timezone(_TZ_LITERAL, column), Date)


def _wib_month(column):
    return func.date_trunc(_MONTH_LITERAL, func.timezone(_TZ_LITERAL, column))


# ═══════════════════════════════════════════════════════════════════════════
# Konteks & util
# ═══════════════════════════════════════════════════════════════════════════
@dataclass
class Ctx:
    db: AsyncSession
    user: User
    role: str
    now: datetime
    scope: list  # kondisi WHERE pada FkpComplaint (sudah termasuk aturan draft)
    memo: Dict[str, Any] = field(default_factory=dict)

    @property
    def creator(self) -> bool:
        return self.role in CREATOR_ROLES

    def where(self, *extra):
        return and_(*self.scope, *extra)


def resolve_role(kode_role: str) -> Optional[str]:
    role = "admin_ho" if kode_role == "superadmin" else kode_role
    return role if role in DASHBOARD_ROLES else None


def wib_bounds(dari: date, sampai: date) -> Tuple[datetime, datetime]:
    """[awal, akhir) dalam UTC-aware untuk hari WIB dari..sampai (inklusif)."""
    return (
        datetime(dari.year, dari.month, dari.day, tzinfo=WIB),
        datetime(sampai.year, sampai.month, sampai.day, tzinfo=WIB) + timedelta(days=1),
    )


def _month_start(d: date) -> date:
    return d.replace(day=1)


def _add_months(d: date, n: int) -> date:
    idx = d.year * 12 + (d.month - 1) + n
    return date(idx // 12, idx % 12 + 1, 1)


def _delta_pct(cur: float, prev: float) -> Optional[int]:
    return None if not prev else round((cur - prev) / prev * 100)


def _label_keluhan(key: str) -> str:
    return JenisKeluhan.LABELS.get(key) or LABEL_KELUHAN_EXTRA.get(key) or key.replace("_", " ").capitalize()


def _kpi(label, value, unit="angka", *, tone=None, better=None, hint=None, href=None, delta=None) -> KpiItem:
    return KpiItem(label=label, value=value, unit=unit, tone=tone, better=better, hint=hint, href=href, delta_pct=delta)


def _stage(key, label, value, tone=None, hint=None) -> StageDatum:
    return StageDatum(key=key, label=label, value=int(value or 0), tone=tone, hint=hint)


async def _scope_label(ctx: Ctx) -> str:
    db, uid = ctx.db, ctx.user.id
    if ctx.role == "outlet":
        n = (await db.execute(select(func.count()).select_from(Outlet).where(Outlet.pic_user_id == uid))).scalar_one()
        return f"{n} outlet Anda"
    if ctx.role == "distributor":
        names = (
            await db.execute(
                select(Distributor.nama_perusahaan)
                .join(DistributorUser, DistributorUser.distributor_id == Distributor.id)
                .where(DistributorUser.user_id == uid)
                .order_by(Distributor.nama_perusahaan)
            )
        ).scalars().all()
        return names[0] if len(names) == 1 else f"{len(names)} distributor"
    if ctx.role == "sc_spv":
        n = (await db.execute(select(func.count()).select_from(ScSpvDistributor).where(ScSpvDistributor.sc_spv_user_id == uid))).scalar_one()
        return f"{n} distributor binaan"
    if ctx.role == "apsm":
        names = (await db.execute(select(Area.nama_area).where(Area.pic_user_id == uid).order_by(Area.nama_area))).scalars().all()
        return f"Area {names[0]}" if len(names) == 1 else f"{len(names)} area"
    if ctx.role == "finance":
        return "FKP potong tagihan"
    return "Seluruh area"


# ═══════════════════════════════════════════════════════════════════════════
# ANTRIAN
# ═══════════════════════════════════════════════════════════════════════════
@dataclass
class QueueResult:
    kind: str  # fkp | sample | sj | outlet
    rows: list
    total: int = 0
    actionable: int = 0
    late: int = 0
    buckets: Tuple[int, int, int, int] = (0, 0, 0, 0)


def _queue_columns(ctx: Ctx, entity_id, fkp_id, since, sla, blocker, n_blockers, extra_int):
    """Kolom baku sebuah antrian + agregat window (dihitung SEBELUM LIMIT, jadi tanpa query tambahan)."""
    blk = blocker if blocker is not None else cast(literal(None), String)
    act = blk.is_(None)
    t24, t72, t168 = (ctx.now - timedelta(hours=h) for h in (24, 72, 168))
    sla_iv = func.make_interval(0, 0, 0, 0, sla, type_=Interval)
    return [
        entity_id.label("entity_id"),
        fkp_id.label("fkp_id"),
        since.label("since"),
        sla.label("sla_jam"),
        blk.label("blocker"),
        (n_blockers if n_blockers is not None else literal(0)).label("n_blockers"),
        (extra_int if extra_int is not None else literal(0)).label("extra_int"),
        func.count().over().label("total"),
        func.count().filter(act).over().label("actionable"),
        func.count().filter(and_(act, sla.is_not(None), since < literal(ctx.now, DateTime(timezone=True)) - sla_iv)).over().label("late"),
        func.count().filter(and_(act, since > t24)).over().label("b1"),
        func.count().filter(and_(act, since <= t24, since > t72)).over().label("b2"),
        func.count().filter(and_(act, since <= t72, since > t168)).over().label("b3"),
        func.count().filter(and_(act, since <= t168)).over().label("b4"),
    ]


def _fkp_queue(ctx: Ctx, where, *, blocker=None, n_blockers=None, extra_int=None, with_resolution=False,
               resolution_inner=False, since=None, sla=None, ready_first=False):
    since = since if since is not None else _since_fkp()
    sla = sla if sla is not None else _sla_case(FkpComplaint.status, SLA_FKP_JAM)
    cols = _queue_columns(ctx, FkpComplaint.id, FkpComplaint.id, since, sla, blocker, n_blockers, extra_int)
    stmt = select(*cols).select_from(FkpComplaint)
    if with_resolution:
        stmt = stmt.join(FkpResolution, FkpResolution.fkp_id == FkpComplaint.id, isouter=not resolution_inner)
    stmt = stmt.where(ctx.where(where))
    order = [(cast(literal(None), String) if blocker is None else blocker).is_not(None)] if ready_first else []
    return stmt.order_by(*order, since.asc(), FkpComplaint.id).limit(MAX_QUEUE_ITEMS)


def _open_samples_count():
    return (
        select(func.count())
        .select_from(SampleShipment)
        .where(SampleShipment.fkp_id == FkpComplaint.id, SampleShipment.status.not_in(["examined", "cancelled"]))
        .correlate(FkpComplaint)
        .scalar_subquery()
    )


def _sample_queue(ctx: Ctx, statuses: Sequence[str]):
    latest = (
        select(func.max(SampleStatusLog.changed_at))
        .where(SampleStatusLog.sample_id == SampleShipment.id, SampleStatusLog.status_baru == SampleShipment.status)
        .correlate(SampleShipment)
        .scalar_subquery()
    )
    since = func.coalesce(latest, SampleShipment.updated_at)
    sla = _sla_case(SampleShipment.status, SLA_SAMPLE_JAM)
    cols = _queue_columns(ctx, SampleShipment.id, SampleShipment.fkp_id, since, sla, None, None, None)
    return (
        select(*cols)
        .select_from(SampleShipment)
        .join(FkpComplaint, FkpComplaint.id == SampleShipment.fkp_id)
        .where(ctx.where(SampleShipment.status.in_(list(statuses))))
        .order_by(since.asc(), SampleShipment.id)
        .limit(MAX_QUEUE_ITEMS),
        "sample",
    )


def _sj_issued_queue(ctx: Ctx):
    since = WarehouseSuratJalan.updated_at
    sla = literal(SLA_SJ_ISSUED_JAM)
    cols = _queue_columns(ctx, WarehouseSuratJalan.id, WarehouseSuratJalan.fkp_id, since, sla, None, None, None)
    return (
        select(*cols)
        .select_from(WarehouseSuratJalan)
        .join(FkpComplaint, FkpComplaint.id == WarehouseSuratJalan.fkp_id)
        .where(ctx.where(WarehouseSuratJalan.status == SuratJalanStatus.ISSUED))
        .order_by(since.asc(), WarehouseSuratJalan.id)
        .limit(MAX_QUEUE_ITEMS),
        "sj",
    )


async def _outlet_scope_ids(ctx: Ctx) -> Optional[List[uuid.UUID]]:
    """None = semua distributor (role global). Memakai resolver yang sama dengan registrasi outlet."""
    from app.services.authz_helpers import get_scoped_distributor_ids, has_global_access

    if await has_global_access(ctx.user, ctx.role, ctx.db):
        return None
    return await get_scoped_distributor_ids(ctx.user, ctx.role, ctx.db)


async def _outlet_queue(ctx: Ctx):
    dist_ids = await _outlet_scope_ids(ctx)
    since = Outlet.created_at
    cols = _queue_columns(ctx, Outlet.id, cast(literal(None), Outlet.id.type), since, literal(SLA_OUTLET_JAM), None, None, None)
    cond = [Outlet.status == "pending"]
    if dist_ids is not None:
        cond.append(Outlet.distributor_id.in_(dist_ids or [uuid.UUID(int=0)]))
    return select(*cols).select_from(Outlet).where(*cond).order_by(since.asc(), Outlet.id).limit(MAX_QUEUE_ITEMS), "outlet"


QUEUE_META: Dict[str, Tuple[str, Optional[str]]] = {
    "perlu_revisi": ("Perlu revisi", "Dikembalikan untuk diperbaiki, lalu submit ulang"),
    "draft_belum_submit": ("Draft", "Belum disubmit"),
    "testimoni_menunggu": ("Testimoni", "FKP selesai yang belum Anda beri penilaian"),
    "outlet_menunggu": ("Registrasi outlet", "Outlet baru menunggu persetujuan"),
    "antrian_review": ("Review APSM", "Periksa, rekomendasikan, atau minta revisi"),
    "antrian_pcs": ("Penanganan pcs", "Majukan tahap hingga selesai"),
    "antrian_jalur": ("Tetapkan jalur", "Jalur ditentukan dari total qty klaim (batas 10)"),
    "antrian_resolusi": ("Resolusi", "Buat resolusi atau ajukan approval resolusi"),
    "antrian_warehouse": ("Teruskan ke Warehouse", "Tukar barang yang belum diteruskan"),
    "antrian_tutup": ("Penutupan", "Siap ditutup atau masih tertahan"),
    "antrian_rsm_investigasi": ("Approval investigasi", None),
    "antrian_rsm_final": ("Approval akhir", "Jalur RSM: RSM adalah approval terakhir"),
    "antrian_rsm_resolusi": ("Approval resolusi", None),
    "antrian_investigasi": ("Investigasi", "Wajib setelah semua sample selesai diperiksa"),
    "antrian_paralel": ("Catatan paralel", "Jalur RSM: wajib terisi sebelum FKP bisa ditutup"),
    "antrian_sample": ("Sample diperiksa", None),
    "antrian_sample_masuk": ("Sample masuk", "Terima dan catat tanda terima"),
    "antrian_sample_serahkan": ("Serahkan ke QC", None),
    "antrian_sj_buat": ("Buat surat jalan", "Sudah diteruskan Admin HO"),
    "antrian_sj_kirim": ("Kirim barang", "Surat jalan terbit, belum diserahkan ke ekspedisi"),
    "antrian_direktur": ("Menunggu keputusan", None),
    "antrian_invoice": ("Terbitkan invoice", None),
    "antrian_transfer": ("Konfirmasi transfer", None),
}


async def _build_queue_stmt(ctx: Ctx, key: str):
    """Kembalikan (statement, kind). Setiap antrian = SATU statement dengan LIMIT 8 + agregat window."""
    S = FkpStatus
    R = FkpResolution
    if key == "perlu_revisi":
        return _fkp_queue(ctx, FkpComplaint.status == S.NEED_REVISION), "fkp"
    if key == "draft_belum_submit":
        return _fkp_queue(ctx, FkpComplaint.status == S.DRAFT, sla=cast(literal(None), Integer)), "fkp"
    if key == "testimoni_menunggu":
        mine = exists(select(1).where(FkpTestimoni.fkp_id == FkpComplaint.id, FkpTestimoni.user_id == ctx.user.id).correlate(FkpComplaint))
        return _fkp_queue(
            ctx,
            and_(FkpComplaint.status == S.CLOSED, FkpComplaint.tanggal_selesai >= ctx.now - timedelta(days=TESTIMONI_DEADLINE_HARI), not_(mine)),
            since=FkpComplaint.tanggal_selesai, sla=cast(literal(None), Integer),
        ), "fkp"
    if key == "outlet_menunggu":
        return await _outlet_queue(ctx)
    if key == "antrian_review":
        return _fkp_queue(ctx, FkpComplaint.status == S.SUBMITTED), "fkp"
    if key == "antrian_pcs":
        return _fkp_queue(ctx, FkpComplaint.status == S.PCS_DITANGANI_APSM), "fkp"
    if key == "antrian_jalur":
        return _fkp_queue(ctx, FkpComplaint.status == S.APSM_REVIEWED), "fkp"
    if key == "antrian_resolusi":
        no_res = not_(exists(select(1).where(R.fkp_id == FkpComplaint.id).correlate(FkpComplaint)))
        return _fkp_queue(ctx, or_(and_(FkpComplaint.status == S.RSM_APPROVAL_FINAL, no_res), FkpComplaint.status == S.INVESTIGATED)), "fkp"
    if key == "antrian_warehouse":
        return _fkp_queue(
            ctx,
            and_(FkpComplaint.status.in_([S.ACCEPTED, S.IN_PROCESS]), R.tipe_resolusi == TipeResolusi.TUKAR_BARANG, R.diteruskan_ke_warehouse.is_not(True)),
            with_resolution=True, resolution_inner=True,
        ), "fkp"
    if key == "antrian_tutup":
        return _fkp_queue(
            ctx, FkpComplaint.status == S.IN_PROCESS, blocker=_close_blocker_case(), n_blockers=_n_close_blockers(),
            with_resolution=True, ready_first=True,
        ), "fkp"
    if key == "antrian_rsm_investigasi":
        return _fkp_queue(ctx, FkpComplaint.status == S.RSM_APPROVAL_INVESTIGASI), "fkp"
    if key == "antrian_rsm_final":
        blocker = case((R.id.is_(None), "Menunggu resolusi dari Admin HO"), else_=None)
        return _fkp_queue(ctx, FkpComplaint.status == S.RSM_APPROVAL_FINAL, blocker=blocker, with_resolution=True), "fkp"
    if key == "antrian_rsm_resolusi":
        return _fkp_queue(ctx, FkpComplaint.status == S.RSM_APPROVAL_RESOLUSI), "fkp"
    if key == "antrian_investigasi":
        return _fkp_queue(ctx, FkpComplaint.status == S.IN_INVESTIGATION, extra_int=_open_samples_count()), "fkp"
    if key == "antrian_paralel":
        return _fkp_queue(ctx, and_(FkpComplaint.jalur == "approval_rsm", FkpComplaint.status.in_(list(STATUS_QC_PARALEL)), not_(_qc_ok()))), "fkp"
    if key == "antrian_sample":
        return _sample_queue(ctx, ["forwarded_to_qc", "under_qc_review"])
    if key == "antrian_sample_masuk":
        return _sample_queue(ctx, ["delivered"])
    if key == "antrian_sample_serahkan":
        return _sample_queue(ctx, ["received_by_warehouse"])
    if key == "antrian_sj_buat":
        no_sj = not_(exists(select(1).where(WarehouseSuratJalan.fkp_id == FkpComplaint.id).correlate(FkpComplaint)))
        return _fkp_queue(
            ctx,
            and_(FkpComplaint.status == S.ACCEPTED, R.tipe_resolusi == TipeResolusi.TUKAR_BARANG, R.diteruskan_ke_warehouse.is_(True), no_sj),
            with_resolution=True, resolution_inner=True,
        ), "fkp"
    if key == "antrian_sj_kirim":
        return _sj_issued_queue(ctx)
    if key == "antrian_direktur":
        return _fkp_queue(ctx, FkpComplaint.status == S.DIREKTUR_APPROVAL), "fkp"
    if key == "antrian_invoice":
        return _fkp_queue(ctx, and_(FkpComplaint.status == S.ACCEPTED, R.tipe_resolusi == TipeResolusi.POTONG_TAGIHAN), with_resolution=True, resolution_inner=True), "fkp"
    if key == "antrian_transfer":
        return _fkp_queue(
            ctx,
            and_(FkpComplaint.status == S.IN_PROCESS, R.tipe_resolusi == TipeResolusi.POTONG_TAGIHAN, R.diproses_finance.is_not(True)),
            with_resolution=True, resolution_inner=True,
        ), "fkp"
    raise KeyError(key)


async def _run_queues(ctx: Ctx, keys: Sequence[str]) -> Dict[str, QueueResult]:
    """Satu statement per antrian (jumlah query = jumlah antrian, bukan jumlah baris)."""
    out: Dict[str, QueueResult] = {}
    for key in keys:
        stmt, kind = await _build_queue_stmt(ctx, key)
        rows = (await ctx.db.execute(stmt)).all()
        qr = QueueResult(kind=kind, rows=rows)
        if rows:
            r = rows[0]
            qr.total, qr.actionable, qr.late = int(r.total), int(r.actionable), int(r.late)
            qr.buckets = (int(r.b1), int(r.b2), int(r.b3), int(r.b4))
        out[key] = qr
    return out


# ── Enrichment batch (satu query per jenis entitas, apa pun jumlah antrian) ─
@dataclass
class FkpBrief:
    id: uuid.UUID
    nomor: str
    status: str
    jalur: Optional[str]
    pcs_tahap: Optional[str]
    tanggal: Optional[datetime]
    distributor: str
    outlet: Optional[str]
    produk: Optional[str]
    n_items: int
    kemasan: Optional[str]
    qty: int
    tipe_resolusi: Optional[str]
    persentase: Optional[int]
    nilai: Optional[int]


async def _fkp_briefs(ctx: Ctx, ids: Sequence[uuid.UUID]) -> Dict[uuid.UUID, FkpBrief]:
    if not ids:
        return {}
    n_items = (
        select(func.count()).select_from(FkpItem).where(FkpItem.fkp_id == FkpComplaint.id).correlate(FkpComplaint).scalar_subquery()
    )
    first_kemasan = _first_item_scalar(func.coalesce(FkpItem.jenis_kemasan, ProductCatalog.jenis_kemasan))
    stmt = (
        select(
            FkpComplaint.id, FkpComplaint.nomor_fkp, FkpComplaint.status, FkpComplaint.jalur, FkpComplaint.pcs_tahap,
            func.coalesce(FkpComplaint.tanggal_pengajuan, FkpComplaint.created_at).label("tanggal"),
            Distributor.nama_perusahaan, Outlet.nama_toko,
            _first_item_scalar(ProductCatalog.nama_produk).label("produk"),
            n_items.label("n_items"), first_kemasan.label("kemasan"), _qty_total().label("qty"),
            FkpResolution.tipe_resolusi, FkpResolution.persentase_kompensasi_disetujui, FkpResolution.nilai_cashback,
        )
        .select_from(FkpComplaint)
        .join(Distributor, Distributor.id == FkpComplaint.distributor_id)
        .join(Outlet, Outlet.id == FkpComplaint.outlet_id, isouter=True)
        .join(FkpResolution, FkpResolution.fkp_id == FkpComplaint.id, isouter=True)
        .where(FkpComplaint.id.in_(list(ids)))
    )
    out: Dict[uuid.UUID, FkpBrief] = {}
    for r in (await ctx.db.execute(stmt)).all():
        out[r[0]] = FkpBrief(
            id=r[0], nomor=r[1], status=r[2], jalur=r[3], pcs_tahap=r[4], tanggal=r[5], distributor=r[6], outlet=r[7],
            produk=r[8], n_items=int(r[9] or 0), kemasan=r[10], qty=int(r[11] or 0), tipe_resolusi=r[12],
            persentase=int(r[13]) if r[13] is not None else None, nilai=int(r[14]) if r[14] is not None else None,
        )
    return out


def _judul(b: FkpBrief) -> str:
    nama = b.produk or "(tanpa item)"
    return f"{nama} dan {b.n_items - 1} lainnya" if b.n_items > 1 else nama


def _subjudul(b: FkpBrief) -> str:
    return ", ".join(x for x in (b.distributor, b.outlet) if x)


def _kemasan_label(kemasan: Optional[str]) -> str:
    return (JenisKemasan.LABELS.get(kemasan) if kemasan else None) or (kemasan or "")


def _badge_fkp(key: str, b: FkpBrief, row) -> Optional[str]:
    if key == "antrian_pcs":
        return {None: "Belum disentuh", "dalam_pengajuan": "Dalam pengajuan", "dalam_proses": "Dalam proses"}.get(b.pcs_tahap)
    if key == "antrian_jalur":
        return "Jalur Direktur" if b.qty > BATAS_QTY_DIREKTUR else "Jalur RSM"
    if key == "antrian_resolusi":
        return "Ajukan approval resolusi" if b.status == FkpStatus.INVESTIGATED else "Resolusi belum dibuat"
    if key == "antrian_tutup":
        n = int(row.n_blockers or 0)
        return "Siap ditutup" if n == 0 else (f"+{n - 1} lainnya" if n > 1 else None)
    if key == "antrian_investigasi":
        n = int(row.extra_int or 0)
        return f"{n} sample belum diperiksa" if n else None
    if key == "antrian_paralel":
        return "Menahan penutupan" if b.status == FkpStatus.IN_PROCESS else None
    if key == "antrian_direktur":
        return f"{b.qty} {_kemasan_label(b.kemasan)}".strip()
    if key == "antrian_invoice":
        return f"Kompensasi {b.persentase}%" if b.persentase else None
    return None


async def _queue_items(ctx: Ctx, results: Dict[str, QueueResult]) -> Dict[str, List[QueueItem]]:
    fkp_ids: set = set()
    sample_ids, sj_ids, outlet_ids = [], [], []
    for qr in results.values():
        for r in qr.rows:
            if qr.kind == "fkp":
                fkp_ids.add(r.entity_id)
            elif qr.kind == "sample":
                sample_ids.append(r.entity_id)
                fkp_ids.add(r.fkp_id)
            elif qr.kind == "sj":
                sj_ids.append(r.entity_id)
                fkp_ids.add(r.fkp_id)
            else:
                outlet_ids.append(r.entity_id)
    briefs = await _fkp_briefs(ctx, list(fkp_ids))

    samples: Dict[uuid.UUID, Any] = {}
    if sample_ids:
        stmt = (
            select(SampleShipment.id, SampleShipment.nomor_resi, SampleShipment.ekspedisi)
            .where(SampleShipment.id.in_(sample_ids))
        )
        samples = {r[0]: r for r in (await ctx.db.execute(stmt)).all()}
    sjs: Dict[uuid.UUID, Any] = {}
    if sj_ids:
        stmt = select(WarehouseSuratJalan.id, WarehouseSuratJalan.nomor_surat_jalan, WarehouseSuratJalan.ekspedisi, WarehouseSuratJalan.nama_penerima).where(
            WarehouseSuratJalan.id.in_(sj_ids)
        )
        sjs = {r[0]: r for r in (await ctx.db.execute(stmt)).all()}
    outlets: Dict[uuid.UUID, Any] = {}
    if outlet_ids:
        stmt = (
            select(Outlet.id, Outlet.kode_outlet, Outlet.nama_toko, Distributor.nama_perusahaan)
            .join(Distributor, Distributor.id == Outlet.distributor_id)
            .where(Outlet.id.in_(outlet_ids))
        )
        outlets = {r[0]: r for r in (await ctx.db.execute(stmt)).all()}

    out: Dict[str, List[QueueItem]] = {}
    for key, qr in results.items():
        items: List[QueueItem] = []
        for r in qr.rows:
            sla = int(r.sla_jam) if r.sla_jam is not None else None
            if qr.kind == "fkp":
                b = briefs.get(r.entity_id)
                if not b:
                    continue
                items.append(QueueItem(
                    id=str(b.id), ref="fkp", nomor=b.nomor, judul=_judul(b), subjudul=_subjudul(b), status=b.status,
                    since=r.since, sla_jam=sla, badge=_badge_fkp(key, b, r), blocker=r.blocker, qty=b.qty,
                    nilai=b.nilai if key == "antrian_transfer" else None,
                ))
            elif qr.kind == "sample":
                b, s = briefs.get(r.fkp_id), samples.get(r.entity_id)
                if not (b and s):
                    continue
                resi = f"resi {s[1]} ({s[2]})" if s[1] and s[2] else (f"resi {s[1]}" if s[1] else "belum ada resi")
                items.append(QueueItem(
                    id=str(r.entity_id), ref="sample", nomor=b.nomor, judul=b.produk or "(tanpa item)",
                    subjudul=f"{b.distributor}, {resi}", since=r.since, sla_jam=sla, href=f"{HREF_FKP_LIST}/{b.id}",
                ))
            elif qr.kind == "sj":
                b, s = briefs.get(r.fkp_id), sjs.get(r.entity_id)
                if not (b and s):
                    continue
                items.append(QueueItem(
                    id=str(r.entity_id), ref="surat_jalan", nomor=b.nomor, judul=f"Surat jalan {s[1]}",
                    subjudul=f"{b.distributor}, {s[3]}", since=r.since, sla_jam=sla, badge=s[2] or "Belum ada ekspedisi",
                    href=f"{HREF_FKP_LIST}/{b.id}",
                ))
            else:
                o = outlets.get(r.entity_id)
                if not o:
                    continue
                items.append(QueueItem(
                    id=str(o[0]), ref="outlet", nomor=o[1], judul=o[2], subjudul=o[3], since=r.since, sla_jam=sla,
                    href=HREF_REGISTRASI_OUTLET,
                ))
        out[key] = items
    return out


def _aging_buckets(b: Tuple[int, int, int, int]) -> List[AgingBucket]:
    labels = [("a", "Kurang dari 1 hari", "emerald"), ("b", "1 sampai 2 hari", "sky"), ("c", "3 sampai 7 hari", "amber"), ("d", "Lebih dari 7 hari", "rose")]
    return [AgingBucket(key=k, label=lab, value=v, tone=t) for (k, lab, t), v in zip(labels, b)]


# ═══════════════════════════════════════════════════════════════════════════
# SUMMARY (kondisi sekarang)
# ═══════════════════════════════════════════════════════════════════════════
async def _status_counts(ctx: Ctx) -> Counter:
    """(status, jalur, pcs_tahap) -> jumlah. SATU query untuk semua KPI/tahapan berbasis status."""
    if "status_counts" not in ctx.memo:
        stmt = (
            select(FkpComplaint.status, FkpComplaint.jalur, FkpComplaint.pcs_tahap, func.count())
            .where(ctx.where())
            .group_by(FkpComplaint.status, FkpComplaint.jalur, FkpComplaint.pcs_tahap)
        )
        ctx.memo["status_counts"] = Counter({(r[0], r[1], r[2]): int(r[3]) for r in (await ctx.db.execute(stmt)).all()})
    return ctx.memo["status_counts"]


def _count(c: Counter, *, status=None, statuses=None, jalur="*", tahap="*") -> int:
    n = 0
    for (s, j, t), v in c.items():
        if status is not None and s != status:
            continue
        if statuses is not None and s not in statuses:
            continue
        if jalur != "*" and j != jalur:
            continue
        if tahap != "*" and t != tahap:
            continue
        n += v
    return n


async def _resolution_counts(ctx: Ctx) -> Counter:
    """(status, tipe, diproses_finance, diteruskan) -> (jumlah, SUM nilai_cashback). Satu query."""
    if "res_counts" not in ctx.memo:
        stmt = (
            select(FkpComplaint.status, FkpResolution.tipe_resolusi, FkpResolution.diproses_finance,
                   func.count(), func.coalesce(func.sum(FkpResolution.nilai_cashback), 0))
            .select_from(FkpComplaint)
            .join(FkpResolution, FkpResolution.fkp_id == FkpComplaint.id)
            .where(ctx.where())
            .group_by(FkpComplaint.status, FkpResolution.tipe_resolusi, FkpResolution.diproses_finance)
        )
        ctx.memo["res_counts"] = [(r[0], r[1], bool(r[2]), int(r[3]), int(r[4] or 0)) for r in (await ctx.db.execute(stmt)).all()]
    return ctx.memo["res_counts"]


async def build_summary(db: AsyncSession, user: User, kode_role: str) -> DashboardSummary:
    role = resolve_role(kode_role)
    if role is None:
        raise PermissionError("Dashboard belum tersedia untuk role ini.")
    need = REQUIRED["summary"][role]
    ctx = Ctx(db=db, user=user, role=role, now=datetime.now(timezone.utc), scope=scope_and_draft_rule(user, role))
    kpi_keys, cat_keys, stage_keys, aging_keys = need["kpis"], need["categories"], need["stages"], need["aging"]
    out = DashboardSummary(role=role, generated_at=ctx.now, scope_label=await _scope_label(ctx))

    # ── antrian yang harus dihitung ────────────────────────────────────────
    wanted_q = set(need["queues"])
    dep = set()
    if kpi_keys & {"perlu_tindakan", "sla_terlambat"} or "umur_antrian" in aging_keys:
        dep |= set(ACTION_QUEUES[role])
    for k, q in KPI_FROM_QUEUE.items():
        if k in kpi_keys:
            dep.add(q)
    results = await _run_queues(ctx, sorted(wanted_q | dep))
    items = await _queue_items(ctx, {k: results[k] for k in wanted_q}) if wanted_q else {}
    for k in sorted(wanted_q):
        label, hint = QUEUE_META[k]
        out.queues[k] = Queue(label=label, hint=hint, total=results[k].total, items=items.get(k, []))

    # ── KPI ────────────────────────────────────────────────────────────────
    sc = await _status_counts(ctx) if (kpi_keys & {"fkp_aktif", "perlu_revisi", "draft", "pcs_aktif"} or stage_keys) else Counter()
    action = [results[k] for k in ACTION_QUEUES[role] if k in results]
    K = out.kpis
    if "fkp_aktif" in kpi_keys:
        aktif = sum(v for (s, _, _), v in sc.items() if s not in (FkpStatus.DRAFT, FkpStatus.CLOSED, FkpStatus.REJECTED))
        K["fkp_aktif"] = _kpi("FKP aktif", aktif, tone="indigo", hint="Belum selesai atau ditolak", href=HREF_FKP_LIST)
    if "perlu_revisi" in kpi_keys:
        K["perlu_revisi"] = _kpi("Perlu revisi", _count(sc, status=FkpStatus.NEED_REVISION), tone="amber", hint="Menunggu perbaikan Anda", href=f"{HREF_FKP_LIST}?status=need_revision")
    if "draft" in kpi_keys:
        K["draft"] = _kpi("Draft", _count(sc, status=FkpStatus.DRAFT), tone="slate", hint="Belum disubmit", href=f"{HREF_FKP_LIST}?status=draft")
    if "pcs_aktif" in kpi_keys:
        K["pcs_aktif"] = _kpi("FKP pcs aktif", _count(sc, status=FkpStatus.PCS_DITANGANI_APSM), tone="amber", href=f"{HREF_FKP_LIST}?jalur=pcs")
    if "perlu_tindakan" in kpi_keys:
        K["perlu_tindakan"] = _kpi("Perlu tindakan", sum(q.actionable for q in action), tone="amber", hint="Menunggu Anda sekarang", href=HREF_FKP_LIST)
    if "sla_terlambat" in kpi_keys:
        K["sla_terlambat"] = _kpi("Melewati SLA", sum(q.late for q in action), tone="rose", better="down", hint="Dari antrian Anda")
    labels = {
        "sample_menunggu_periksa": ("Sample menunggu periksa", "sky", None, None),
        "catatan_paralel_menunggu": ("Catatan paralel belum diisi", "amber", "Menahan penutupan FKP", None),
        "sample_menunggu_terima": ("Sample menunggu diterima", "sky", None, None),
        "sj_siap_dibuat": ("Surat jalan siap dibuat", "teal", None, None),
        "menunggu_direktur": ("Menunggu keputusan", "violet", f"FKP qty lebih dari {BATAS_QTY_DIREKTUR}", f"{HREF_FKP_LIST}?status=direktur_approval"),
        "invoice_menunggu": ("Invoice menunggu terbit", "amber", None, f"{HREF_FKP_LIST}?status=accepted"),
        "transfer_menunggu": ("Transfer menunggu konfirmasi", "indigo", None, f"{HREF_FKP_LIST}?status=in_process"),
        "outlet_pending": ("Registrasi outlet", "sky", "Menunggu persetujuan", HREF_REGISTRASI_OUTLET),
    }
    for k, qk in KPI_FROM_QUEUE.items():
        if k in kpi_keys:
            lab, tone, hint, href = labels[k]
            K[k] = _kpi(lab, results[qk].total, tone=tone, hint=hint, href=href)
    if "qty_menunggu" in kpi_keys:
        stmt = select(func.coalesce(func.sum(_qty_total()), 0)).where(
            ctx.where(FkpComplaint.status.in_([FkpStatus.RSM_APPROVAL_INVESTIGASI, FkpStatus.RSM_APPROVAL_FINAL, FkpStatus.RSM_APPROVAL_RESOLUSI]))
        )
        K["qty_menunggu"] = _kpi("Qty klaim menunggu", int((await db.execute(stmt)).scalar_one() or 0), tone="violet", hint="Zak, ball, karton di antrian RSM")
    if "bapkp_belum" in kpi_keys:
        no_bapkp = not_(exists(select(1).where(FkpBapkp.fkp_id == FkpComplaint.id).correlate(FkpComplaint)))
        stmt = select(func.count()).select_from(FkpComplaint).where(
            ctx.where(_qc_ok(), no_bapkp, or_(FkpComplaint.jalur.is_(None), FkpComplaint.jalur != "pcs"), FkpComplaint.status.in_(STATUS_BOLEH_BUAT_BAPKP))
        )
        K["bapkp_belum"] = _kpi("BAPKP belum dibuat", int((await db.execute(stmt)).scalar_one()), tone="slate")
    sj_counts: Dict[str, int] = {}
    if kpi_keys & {"sj_perjalanan"} or "sj_status" in stage_keys:
        stmt = (
            select(WarehouseSuratJalan.status, func.count())
            .select_from(WarehouseSuratJalan)
            .join(FkpComplaint, FkpComplaint.id == WarehouseSuratJalan.fkp_id)
            .where(ctx.where())
            .group_by(WarehouseSuratJalan.status)
        )
        sj_counts = {r[0]: int(r[1]) for r in (await db.execute(stmt)).all()}
    if "sj_perjalanan" in kpi_keys:
        K["sj_perjalanan"] = _kpi("Surat jalan dalam perjalanan", sj_counts.get(SuratJalanStatus.SHIPPED, 0), tone="indigo")
    rc: list = []
    if "cashback_outstanding" in kpi_keys or "alur_finance" in stage_keys:
        rc = await _resolution_counts(ctx)
    if "cashback_outstanding" in kpi_keys:
        nilai = sum(n for (s, t, dp, c, n) in rc if s == FkpStatus.IN_PROCESS and t == TipeResolusi.POTONG_TAGIHAN and not dp)
        K["cashback_outstanding"] = _kpi("Cashback belum ditransfer", nilai, "rupiah", tone="rose", hint="Invoice sudah terbit")

    # ── kategori (snapshot): penghambat penutupan ──────────────────────────
    if "penghambat_tutup" in cat_keys:
        label = func.coalesce(_close_blocker_case(), "Siap ditutup")
        stmt = (
            select(label.label("lab"), func.count())
            .select_from(FkpComplaint)
            .join(FkpResolution, FkpResolution.fkp_id == FkpComplaint.id, isouter=True)
            .where(ctx.where(FkpComplaint.status == FkpStatus.IN_PROCESS))
            .group_by(label)
        )
        out.categories["penghambat_tutup"] = [
            CategoryDatum(key=r[0], label=r[0], value=int(r[1]), color=TONE_HEX[BLOCKER_COLOR.get(r[0], "slate")])
            for r in (await db.execute(stmt)).all()
        ]

    # ── tahapan ────────────────────────────────────────────────────────────
    if "alur_ringkas" in stage_keys:
        out.stages["alur_ringkas"] = [
            _stage(k, lab, sum(_count(sc, status=s) for s in sts), tone) for k, lab, tone, sts in STATUS_GROUPS if k != "ditolak"
        ]
    if "pcs_tahap" in stage_keys:
        pcs = lambda **kw: _count(sc, **kw)  # noqa: E731
        out.stages["pcs_tahap"] = [
            _stage("menunggu", "Menunggu APSM", pcs(status=FkpStatus.PCS_DITANGANI_APSM, tahap=None), "amber", "Belum disentuh"),
            _stage("dalam_pengajuan", "Dalam pengajuan", pcs(tahap="dalam_pengajuan", jalur="pcs") + pcs(status=FkpStatus.PCS_DITANGANI_APSM, tahap="dalam_pengajuan", jalur=None), "sky"),
            _stage("dalam_proses", "Dalam proses", pcs(tahap="dalam_proses", jalur="pcs") + pcs(status=FkpStatus.PCS_DITANGANI_APSM, tahap="dalam_proses", jalur=None), "indigo"),
            _stage("selesai", "Selesai", pcs(status=FkpStatus.CLOSED, jalur="pcs"), "emerald", "Otomatis menutup FKP"),
        ]
    if "alur_approval_rsm" in stage_keys:
        r = "approval_rsm"
        out.stages["alur_approval_rsm"] = [
            _stage("apsm_reviewed", "Menunggu Admin HO", _count(sc, status=FkpStatus.APSM_REVIEWED), "indigo", "Jalur belum ditetapkan"),
            _stage("rsm_final", "Approval akhir RSM", _count(sc, status=FkpStatus.RSM_APPROVAL_FINAL), "violet"),
            _stage("accepted", "Disetujui", _count(sc, status=FkpStatus.ACCEPTED, jalur=r), "teal"),
            _stage("in_process", "Diproses", _count(sc, status=FkpStatus.IN_PROCESS, jalur=r), "teal"),
            _stage("closed", "Selesai", _count(sc, status=FkpStatus.CLOSED, jalur=r), "emerald"),
        ]
    if "alur_approval_direktur" in stage_keys:
        d = "approval_direktur"
        out.stages["alur_approval_direktur"] = [
            _stage("rsm_inv", "Approval investigasi", _count(sc, status=FkpStatus.RSM_APPROVAL_INVESTIGASI), "violet"),
            _stage("inv", "Investigasi QC", _count(sc, status=FkpStatus.IN_INVESTIGATION), "sky"),
            _stage("investigated", "Investigasi selesai", _count(sc, status=FkpStatus.INVESTIGATED), "sky"),
            _stage("rsm_res", "Approval resolusi", _count(sc, status=FkpStatus.RSM_APPROVAL_RESOLUSI), "violet"),
            _stage("direktur", "Approval Direktur", _count(sc, status=FkpStatus.DIREKTUR_APPROVAL), "violet"),
            _stage("accepted", "Disetujui", _count(sc, status=FkpStatus.ACCEPTED, jalur=d), "teal"),
            _stage("in_process", "Diproses", _count(sc, status=FkpStatus.IN_PROCESS, jalur=d), "teal"),
            _stage("closed", "Selesai", _count(sc, status=FkpStatus.CLOSED, jalur=d), "emerald"),
        ]
    if "alur_finance" in stage_keys:
        pot = [x for x in rc if x[1] == TipeResolusi.POTONG_TAGIHAN]
        c = lambda st, dp=None: sum(x[3] for x in pot if x[0] == st and (dp is None or x[2] == dp))  # noqa: E731
        out.stages["alur_finance"] = [
            _stage("accepted", "Menunggu invoice", c(FkpStatus.ACCEPTED), "amber"),
            _stage("transfer", "Menunggu transfer", c(FkpStatus.IN_PROCESS, False), "indigo"),
            _stage("paid", "Transfer dikonfirmasi", c(FkpStatus.IN_PROCESS, True), "teal", "Menunggu ditutup Admin HO"),
            _stage("closed", "Selesai", c(FkpStatus.CLOSED), "emerald"),
        ]
    if "sample_status" in stage_keys:
        stmt = (
            select(SampleShipment.status, func.count())
            .select_from(SampleShipment)
            .join(FkpComplaint, FkpComplaint.id == SampleShipment.fkp_id)
            .where(ctx.where())
            .group_by(SampleShipment.status)
        )
        sc_s = {r[0]: int(r[1]) for r in (await db.execute(stmt)).all()}
        out.stages["sample_status"] = [
            _stage("shipped", "Dikirim", sc_s.get("shipped"), "slate"), _stage("delivered", "Terkirim", sc_s.get("delivered"), "sky"),
            _stage("received", "Diterima gudang", sc_s.get("received_by_warehouse"), "indigo"),
            _stage("forwarded", "Diserahkan ke QC", sc_s.get("forwarded_to_qc"), "violet"),
            _stage("review", "Diperiksa QC", sc_s.get("under_qc_review"), "amber"), _stage("examined", "Selesai periksa", sc_s.get("examined"), "emerald"),
        ]
    if "sj_status" in stage_keys:
        out.stages["sj_status"] = [
            _stage("draft", "Draft", sj_counts.get("draft"), "slate"), _stage("issued", "Diterbitkan", sj_counts.get("issued"), "sky"),
            _stage("shipped", "Dikirim", sj_counts.get("shipped"), "indigo"), _stage("delivered", "Diterima", sj_counts.get("delivered"), "emerald"),
        ]

    # ── umur ───────────────────────────────────────────────────────────────
    if "umur_antrian" in aging_keys:
        out.aging["umur_antrian"] = _aging_buckets(tuple(sum(q.buckets[i] for q in action) for i in range(4)))  # type: ignore[arg-type]
    if "umur_fkp_aktif" in aging_keys:
        since = _since_fkp()
        t24, t72, t168 = (ctx.now - timedelta(hours=h) for h in (24, 72, 168))
        stmt = select(
            func.count().filter(since > t24), func.count().filter(and_(since <= t24, since > t72)),
            func.count().filter(and_(since <= t72, since > t168)), func.count().filter(since <= t168),
        ).where(ctx.where(FkpComplaint.status.not_in([FkpStatus.DRAFT, FkpStatus.CLOSED, FkpStatus.REJECTED])))
        out.aging["umur_fkp_aktif"] = _aging_buckets(tuple(int(x) for x in (await db.execute(stmt)).one()))  # type: ignore[arg-type]

    # ── FKP terbaru ────────────────────────────────────────────────────────
    if need["recent"]:
        tgl = func.coalesce(FkpComplaint.tanggal_pengajuan, FkpComplaint.created_at)
        ids = (await db.execute(select(FkpComplaint.id).where(ctx.where()).order_by(tgl.desc(), FkpComplaint.id).limit(MAX_QUEUE_ITEMS))).scalars().all()
        briefs = await _fkp_briefs(ctx, list(ids))
        out.recent = [
            RecentFkp(id=str(b.id), nomor_fkp=b.nomor, judul=_judul(b), distributor=b.distributor, outlet=b.outlet,
                      status=b.status, jalur=b.jalur, tanggal=b.tanggal)
            for i in ids if (b := briefs.get(i))
        ]
    return out


# ═══════════════════════════════════════════════════════════════════════════
# ANALYTICS (mengikuti periode)
# ═══════════════════════════════════════════════════════════════════════════
def _validate_period(dari: date, sampai: date) -> None:
    if dari > sampai:
        raise ValueError("Tanggal awal tidak boleh setelah tanggal akhir.")
    if (sampai - dari).days + 1 > MAX_PERIODE_HARI:
        raise ValueError(f"Rentang maksimal {MAX_PERIODE_HARI} hari.")


def _iter_days(dari: date, sampai: date):
    d = dari
    while d <= sampai:
        yield d
        d += timedelta(days=1)


def _day_label(d: date) -> str:
    return f"{d.day} {MONTH_SHORT[d.month - 1]}"


async def build_analytics(db: AsyncSession, user: User, kode_role: str, dari: date, sampai: date) -> DashboardAnalytics:
    role = resolve_role(kode_role)
    if role is None:
        raise PermissionError("Dashboard belum tersedia untuk role ini.")
    _validate_period(dari, sampai)
    need = REQUIRED["analytics"][role]
    kpi_keys, cat_keys, series_keys, rank_keys = need["kpis"], need["categories"], need["series"], need["rankings"]
    ctx = Ctx(db=db, user=user, role=role, now=datetime.now(timezone.utc), scope=scope_and_draft_rule(user, role))
    n_days = (sampai - dari).days + 1
    start, end = wib_bounds(dari, sampai)
    prev_start, prev_end = start - timedelta(days=n_days), start
    out = DashboardAnalytics(role=role, generated_at=ctx.now, periode=PeriodeInfo(dari=dari, sampai=sampai, hari=n_days))
    cohort = [FkpComplaint.tanggal_pengajuan >= start, FkpComplaint.tanggal_pengajuan < end]
    TP, TS = FkpComplaint.tanggal_pengajuan, FkpComplaint.tanggal_selesai

    # ── KPI periodik ───────────────────────────────────────────────────────
    if kpi_keys & {"selesai_periode", "avg_durasi", "avg_durasi_pcs", "reject_rate"}:
        in_p = and_(TS >= start, TS < end)
        in_prev = and_(TS >= prev_start, TS < prev_end)
        dur = func.extract("epoch", TS - TP) / 86400.0
        stmt = select(
            func.count().filter(and_(FkpComplaint.status == FkpStatus.CLOSED, in_p)),
            func.count().filter(and_(FkpComplaint.status == FkpStatus.CLOSED, in_prev)),
            func.count().filter(and_(FkpComplaint.status == FkpStatus.REJECTED, in_p)),
            func.avg(dur).filter(and_(FkpComplaint.status == FkpStatus.CLOSED, in_p, TP.is_not(None))),
            func.avg(dur).filter(and_(FkpComplaint.status == FkpStatus.CLOSED, in_p, FkpComplaint.jalur == "pcs", TP.is_not(None))),
        ).where(ctx.where(TS >= prev_start, TS < end))
        closed_p, closed_prev, rejected_p, avg_all, avg_pcs = (await db.execute(stmt)).one()
        if "selesai_periode" in kpi_keys:
            out.kpis["selesai_periode"] = _kpi("FKP selesai", int(closed_p), tone="emerald", delta=_delta_pct(closed_p, closed_prev), hint=f"Periode sebelumnya {int(closed_prev)}")
        if "avg_durasi" in kpi_keys:
            out.kpis["avg_durasi"] = _kpi("Rata-rata penyelesaian", round(float(avg_all or 0), 1), "hari", tone="slate", better="down", hint="Periode terpilih")
        if "avg_durasi_pcs" in kpi_keys:
            out.kpis["avg_durasi_pcs"] = _kpi("Rata-rata selesai pcs", round(float(avg_pcs or 0), 1), "hari", tone="slate", better="down", hint="Periode terpilih")
        if "reject_rate" in kpi_keys:
            decided = int(closed_p) + int(rejected_p)
            out.kpis["reject_rate"] = _kpi("Tingkat penolakan", round(rejected_p / decided * 100, 1) if decided else 0, "persen", tone="rose", better="down", hint="Periode terpilih")
    if "cashback_dibayar_periode" in kpi_keys:
        P = FkpResolution.tanggal_proses_finance
        stmt = (
            select(
                func.coalesce(func.sum(FkpResolution.nilai_cashback).filter(and_(P >= start, P < end)), 0),
                func.coalesce(func.sum(FkpResolution.nilai_cashback).filter(and_(P >= prev_start, P < prev_end)), 0),
            )
            .select_from(FkpComplaint)
            .join(FkpResolution, FkpResolution.fkp_id == FkpComplaint.id)
            .where(ctx.where(P >= prev_start, P < end))
        )
        cur, prev = (int(x) for x in (await db.execute(stmt)).one())
        out.kpis["cashback_dibayar_periode"] = _kpi("Cashback dibayar" if role == "finance" else "Cashback diterima", cur, "rupiah", tone="emerald", delta=_delta_pct(cur, prev))
    if "sj_selesai_periode" in kpi_keys:
        D = WarehouseSuratJalan.tanggal_delivered
        stmt = (
            select(func.count()).select_from(WarehouseSuratJalan)
            .join(FkpComplaint, FkpComplaint.id == WarehouseSuratJalan.fkp_id)
            .where(ctx.where(WarehouseSuratJalan.status == SuratJalanStatus.DELIVERED, D >= start, D < end))
        )
        out.kpis["sj_selesai_periode"] = _kpi("Pengiriman diterima", int((await db.execute(stmt)).scalar_one()), tone="emerald")

    # ── rating & KPI rating ────────────────────────────────────────────────
    if need["rating"] or "rating_rata" in kpi_keys:
        T = FkpTestimoni
        stmt = (
            select(
                func.count(), func.avg(T.rating_keseluruhan), func.avg(T.rating_kecepatan), func.avg(T.rating_komunikasi),
                func.avg(T.rating_solusi), func.avg(T.rating_aplikasi),
                *[func.count().filter(T.rating_keseluruhan == i) for i in range(1, 6)],
            )
            .select_from(T)
            .join(FkpComplaint, FkpComplaint.id == T.fkp_id)
            .where(ctx.where(T.created_at >= start, T.created_at < end))
        )
        r = (await db.execute(stmt)).one()
        total = int(r[0])
        r2 = lambda x: round(float(x), 2) if x is not None else None  # noqa: E731
        if total:
            if need["rating"]:
                out.rating = RatingSummary(
                    total=total, rata_rata_keseluruhan=r2(r[1]), rata_rata_kecepatan=r2(r[2]), rata_rata_komunikasi=r2(r[3]),
                    rata_rata_solusi=r2(r[4]), rata_rata_aplikasi=r2(r[5]),
                    distribusi={str(i): int(r[5 + i]) for i in range(1, 6)},
                )
            if "rating_rata" in kpi_keys:
                out.kpis["rating_rata"] = _kpi("Kepuasan pelanggan", r2(r[1]) or 0, "rating", tone="emerald", hint=f"{total} testimoni")

    # ── kategori (kohort periode) ──────────────────────────────────────────
    if cat_keys & {"status_ringkas", "by_jalur"}:
        stmt = select(FkpComplaint.status, FkpComplaint.jalur, func.count()).where(ctx.where(*cohort)).group_by(FkpComplaint.status, FkpComplaint.jalur)
        rows = [(r[0], r[1], int(r[2])) for r in (await db.execute(stmt)).all()]
        if "status_ringkas" in cat_keys:
            cats = [(k, lab, tone, sum(v for s, _, v in rows if s in sts)) for k, lab, tone, sts in STATUS_GROUPS]
            out.categories["status_ringkas"] = [CategoryDatum(key=k, label=lab, value=v, color=TONE_HEX[t]) for k, lab, t, v in cats if v > 0]
        if "by_jalur" in cat_keys:
            by = Counter()
            for _, j, v in rows:
                by[j or "belum"] += v
            meta = [("approval_rsm", "Approval RSM", "teal"), ("approval_direktur", "Approval Direktur", "violet"), ("pcs", "Pcs (APSM)", "amber"), ("belum", "Belum ditentukan", "slate")]
            out.categories["by_jalur"] = [CategoryDatum(key=k, label=lab, value=by[k], color=TONE_HEX[t]) for k, lab, t in meta if by[k]]
    if "by_jenis_keluhan" in cat_keys:
        stmt = (
            select(FkpItem.jenis_keluhan, func.count(distinct(FkpItem.fkp_id)).label("n"))
            .join(FkpComplaint, FkpComplaint.id == FkpItem.fkp_id)
            .where(ctx.where(*cohort)).group_by(FkpItem.jenis_keluhan).order_by(desc("n"), FkpItem.jenis_keluhan)
        )
        out.categories["by_jenis_keluhan"] = [CategoryDatum(key=r[0], label=_label_keluhan(r[0]), value=int(r[1])) for r in (await db.execute(stmt)).all()]
    if "by_kemasan" in cat_keys:
        kem = func.coalesce(FkpItem.jenis_kemasan, ProductCatalog.jenis_kemasan)
        stmt = (
            select(kem, func.count(distinct(FkpItem.fkp_id)))
            .select_from(FkpItem).join(ProductCatalog, ProductCatalog.id == FkpItem.product_id)
            .join(FkpComplaint, FkpComplaint.id == FkpItem.fkp_id)
            .where(ctx.where(*cohort)).group_by(kem)
        )
        got = {r[0]: int(r[1]) for r in (await db.execute(stmt)).all()}
        out.categories["by_kemasan"] = [
            CategoryDatum(key=k, label=JenisKemasan.LABELS.get(k, k), value=got[k]) for k in (JenisKemasan.ZAK, JenisKemasan.BALL, JenisKemasan.KARTON, JenisKemasan.PCS) if got.get(k)
        ]
    if "by_area" in cat_keys:
        n = func.count(FkpComplaint.id)
        stmt = (
            select(Area.id, Area.nama_area, n.label("n")).select_from(Area)
            .join(Distributor, Distributor.area_id == Area.id, isouter=True)
            .join(FkpComplaint, and_(FkpComplaint.distributor_id == Distributor.id, ctx.where(*cohort)), isouter=True)
            .group_by(Area.id, Area.nama_area).order_by(desc("n"), Area.nama_area)
        )
        out.categories["by_area"] = [CategoryDatum(key=str(r[0]), label=r[1], value=int(r[2])) for r in (await db.execute(stmt)).all()]
        if ctx.role == "apsm":  # APSM hanya melihat areanya
            out.categories["by_area"] = [c for c in out.categories["by_area"] if c.value > 0] or out.categories["by_area"][:1]
    if "by_tipe_resolusi" in cat_keys:
        stmt = (
            select(FkpResolution.tipe_resolusi, func.count()).select_from(FkpResolution)
            .join(FkpComplaint, FkpComplaint.id == FkpResolution.fkp_id).where(ctx.where(*cohort)).group_by(FkpResolution.tipe_resolusi)
        )
        got = {r[0]: int(r[1]) for r in (await db.execute(stmt)).all()}
        out.categories["by_tipe_resolusi"] = [
            CategoryDatum(key=k, label=lab, value=got[k], color=TONE_HEX[t])
            for k, lab, t in ((TipeResolusi.TUKAR_BARANG, "Tukar barang", "indigo"), (TipeResolusi.POTONG_TAGIHAN, "Potong tagihan", "teal")) if got.get(k)
        ]
    # `sumber_ketidaksesuaian` sengaja TIDAK diisi: belum ada kolomnya di model (lihat docs bagian 10).
    sj_in_p = and_(WarehouseSuratJalan.created_at >= start, WarehouseSuratJalan.created_at < end)
    if "by_ekspedisi" in cat_keys:
        eks = func.coalesce(WarehouseSuratJalan.ekspedisi, "Tidak diisi")
        stmt = (
            select(eks, func.count().label("n")).select_from(WarehouseSuratJalan)
            .join(FkpComplaint, FkpComplaint.id == WarehouseSuratJalan.fkp_id)
            .where(ctx.where(sj_in_p)).group_by(eks).order_by(desc("n"), eks)
        )
        out.categories["by_ekspedisi"] = [CategoryDatum(key=r[0], label=r[0], value=int(r[1])) for r in (await db.execute(stmt)).all()]

    # ── peringkat (kohort periode) ─────────────────────────────────────────
    if "top_distributor" in rank_keys:
        n = func.count(FkpComplaint.id)
        stmt = (
            select(Distributor.id, Distributor.nama_perusahaan, Area.nama_area, n.label("n"))
            .select_from(FkpComplaint).join(Distributor, Distributor.id == FkpComplaint.distributor_id).join(Area, Area.id == Distributor.area_id)
            .where(ctx.where(*cohort)).group_by(Distributor.id, Distributor.nama_perusahaan, Area.nama_area).order_by(desc("n"), Distributor.nama_perusahaan).limit(6)
        )
        out.rankings["top_distributor"] = [RankItem(key=str(r[0]), label=r[1], sublabel=r[2], value=int(r[3])) for r in (await db.execute(stmt)).all()]
    if "top_outlet" in rank_keys:
        n = func.count(FkpComplaint.id)
        stmt = (
            select(Outlet.id, Outlet.nama_toko, n.label("n")).select_from(FkpComplaint).join(Outlet, Outlet.id == FkpComplaint.outlet_id)
            .where(ctx.where(*cohort)).group_by(Outlet.id, Outlet.nama_toko).order_by(desc("n"), Outlet.nama_toko).limit(6)
        )
        out.rankings["top_outlet"] = [RankItem(key=str(r[0]), label=r[1], value=int(r[2])) for r in (await db.execute(stmt)).all()]
    if "top_produk" in rank_keys:
        n = func.count(distinct(FkpItem.fkp_id))
        stmt = (
            select(ProductCatalog.id, ProductCatalog.nama_produk, ProductCatalog.jenis_kemasan, n.label("n")).select_from(FkpItem)
            .join(ProductCatalog, ProductCatalog.id == FkpItem.product_id).join(FkpComplaint, FkpComplaint.id == FkpItem.fkp_id)
            .where(ctx.where(*cohort)).group_by(ProductCatalog.id, ProductCatalog.nama_produk, ProductCatalog.jenis_kemasan).order_by(desc("n"), ProductCatalog.nama_produk).limit(6)
        )
        out.rankings["top_produk"] = [RankItem(key=str(r[0]), label=r[1], sublabel=JenisKemasan.LABELS.get(r[2], r[2]), value=int(r[3])) for r in (await db.execute(stmt)).all()]
    if "cashback_per_distributor" in rank_keys:
        s = func.coalesce(func.sum(FkpResolution.nilai_cashback), 0)
        stmt = (
            select(Distributor.id, Distributor.nama_perusahaan, s.label("s")).select_from(FkpComplaint)
            .join(FkpResolution, FkpResolution.fkp_id == FkpComplaint.id).join(Distributor, Distributor.id == FkpComplaint.distributor_id)
            .where(ctx.where(*cohort, FkpResolution.nilai_cashback.is_not(None))).group_by(Distributor.id, Distributor.nama_perusahaan).order_by(desc("s"), Distributor.nama_perusahaan).limit(6)
        )
        out.rankings["cashback_per_distributor"] = [RankItem(key=str(r[0]), label=r[1], value=int(r[2]), unit="rupiah") for r in (await db.execute(stmt)).all()]
    if "top_tujuan_sj" in rank_keys:
        n = func.count(WarehouseSuratJalan.id)
        stmt = (
            select(Distributor.id, Distributor.nama_perusahaan, n.label("n")).select_from(WarehouseSuratJalan)
            .join(FkpComplaint, FkpComplaint.id == WarehouseSuratJalan.fkp_id).join(Distributor, Distributor.id == FkpComplaint.distributor_id)
            .where(ctx.where(sj_in_p)).group_by(Distributor.id, Distributor.nama_perusahaan).order_by(desc("n"), Distributor.nama_perusahaan).limit(6)
        )
        out.rankings["top_tujuan_sj"] = [RankItem(key=str(r[0]), label=r[1], value=int(r[2])) for r in (await db.execute(stmt)).all()]

    # ── deret waktu ────────────────────────────────────────────────────────
    async def per_day(stmt) -> Dict[date, int]:
        return {r[0]: int(r[1]) for r in (await db.execute(stmt)).all()}

    if "trend_harian" in series_keys:
        masuk = await per_day(select(_wib_date(TP), func.count()).where(ctx.where(*cohort)).group_by(_wib_date(TP)))
        selesai = await per_day(
            select(_wib_date(TS), func.count()).where(ctx.where(FkpComplaint.status == FkpStatus.CLOSED, TS >= start, TS < end)).group_by(_wib_date(TS))
        )
        out.series["trend_harian"] = TimeSeries(
            series=[SeriesDef(key="masuk", label="FKP masuk", tone="teal"), SeriesDef(key="selesai", label="FKP selesai", tone="indigo")],
            points=[{"label": _day_label(d), "masuk": masuk.get(d, 0), "selesai": selesai.get(d, 0)} for d in _iter_days(dari, sampai)],
        )
    if "trend_sj_harian" in series_keys:
        base = lambda col, *c: (  # noqa: E731
            select(_wib_date(col), func.count()).select_from(WarehouseSuratJalan)
            .join(FkpComplaint, FkpComplaint.id == WarehouseSuratJalan.fkp_id)
            .where(ctx.where(col >= start, col < end, *c)).group_by(_wib_date(col))
        )
        dibuat = await per_day(base(WarehouseSuratJalan.created_at))
        diterima = await per_day(base(WarehouseSuratJalan.tanggal_delivered, WarehouseSuratJalan.status == SuratJalanStatus.DELIVERED))
        out.series["trend_sj_harian"] = TimeSeries(
            series=[SeriesDef(key="dibuat", label="Surat jalan dibuat", tone="teal"), SeriesDef(key="diterima", label="Barang diterima", tone="emerald")],
            points=[{"label": _day_label(d), "dibuat": dibuat.get(d, 0), "diterima": diterima.get(d, 0)} for d in _iter_days(dari, sampai)],
        )
    if series_keys & {"trend_bulanan", "trend_cashback"}:
        last = _month_start(sampai)
        months = [_add_months(last, i - 5) for i in range(6)]
        w_start = datetime(months[0].year, months[0].month, 1, tzinfo=WIB)
        w_end = datetime(_add_months(last, 1).year, _add_months(last, 1).month, 1, tzinfo=WIB)

        def key_of(v) -> date:  # date_trunc('month', timezone(...)) -> datetime naif WIB
            return date(v.year, v.month, 1)

        if "trend_bulanan" in series_keys:
            m_masuk = {key_of(r[0]): int(r[1]) for r in (await db.execute(
                select(_wib_month(TP), func.count()).where(ctx.where(TP >= w_start, TP < w_end)).group_by(_wib_month(TP)))).all()}
            m_sel: Dict[Tuple[date, str], int] = {(key_of(r[0]), r[1]): int(r[2]) for r in (await db.execute(
                select(_wib_month(TS), FkpComplaint.status, func.count())
                .where(ctx.where(FkpComplaint.status.in_([FkpStatus.CLOSED, FkpStatus.REJECTED]), TS >= w_start, TS < w_end))
                .group_by(_wib_month(TS), FkpComplaint.status))).all()}
            out.series["trend_bulanan"] = TimeSeries(
                series=[SeriesDef(key="masuk", label="Masuk", tone="teal"), SeriesDef(key="selesai", label="Selesai", tone="indigo"), SeriesDef(key="ditolak", label="Ditolak", tone="rose")],
                points=[{"label": MONTH_SHORT[m.month - 1], "masuk": m_masuk.get(m, 0), "selesai": m_sel.get((m, FkpStatus.CLOSED), 0), "ditolak": m_sel.get((m, FkpStatus.REJECTED), 0)} for m in months],
            )
        if "trend_cashback" in series_keys:
            inv = (
                select(FkpStatusLog.fkp_id.label("fkp_id"), func.min(FkpStatusLog.changed_at).label("t"))
                .where(FkpStatusLog.status_baru == FkpStatus.IN_PROCESS).group_by(FkpStatusLog.fkp_id).subquery()
            )
            ditagih = {key_of(r[0]): int(r[1]) for r in (await db.execute(
                select(_wib_month(inv.c.t), func.coalesce(func.sum(FkpResolution.nilai_cashback), 0))
                .select_from(FkpComplaint).join(FkpResolution, FkpResolution.fkp_id == FkpComplaint.id).join(inv, inv.c.fkp_id == FkpComplaint.id)
                .where(ctx.where(FkpResolution.tipe_resolusi == TipeResolusi.POTONG_TAGIHAN, inv.c.t >= w_start, inv.c.t < w_end))
                .group_by(_wib_month(inv.c.t)))).all()}
            P = FkpResolution.tanggal_proses_finance
            dibayar = {key_of(r[0]): int(r[1]) for r in (await db.execute(
                select(_wib_month(P), func.coalesce(func.sum(FkpResolution.nilai_cashback), 0))
                .select_from(FkpComplaint).join(FkpResolution, FkpResolution.fkp_id == FkpComplaint.id)
                .where(ctx.where(P >= w_start, P < w_end)).group_by(_wib_month(P)))).all()}
            out.series["trend_cashback"] = TimeSeries(
                series=[SeriesDef(key="ditagihkan", label="Invoice terbit", tone="amber"), SeriesDef(key="dibayar", label="Transfer dikonfirmasi", tone="emerald")],
                points=[{"label": MONTH_SHORT[m.month - 1], "ditagihkan": ditagih.get(m, 0), "dibayar": dibayar.get(m, 0)} for m in months],
            )
    return out


# ═══════════════════════════════════════════════════════════════════════════
# CALENDAR
# ═══════════════════════════════════════════════════════════════════════════
async def build_calendar(db: AsyncSession, user: User, kode_role: str, bulan: str) -> List[CalendarFkp]:
    role = resolve_role(kode_role)
    if role is None:
        raise PermissionError("Dashboard belum tersedia untuk role ini.")
    y, m = (int(x) for x in bulan.split("-"))
    first = date(y, m, 1)
    start, end = wib_bounds(first, _add_months(first, 1) - timedelta(days=1))
    ctx = Ctx(db=db, user=user, role=role, now=datetime.now(timezone.utc), scope=scope_and_draft_rule(user, role))
    stmt = (
        select(
            FkpComplaint.id, FkpComplaint.nomor_fkp, FkpComplaint.status, FkpComplaint.jalur, FkpComplaint.tanggal_pengajuan,
            Distributor.nama_perusahaan, Outlet.nama_toko, _first_item_scalar(ProductCatalog.nama_produk),
        )
        .select_from(FkpComplaint)
        .join(Distributor, Distributor.id == FkpComplaint.distributor_id)
        .join(Outlet, Outlet.id == FkpComplaint.outlet_id, isouter=True)
        .where(ctx.where(FkpComplaint.tanggal_pengajuan >= start, FkpComplaint.tanggal_pengajuan < end, FkpComplaint.status != FkpStatus.DRAFT))
        .order_by(FkpComplaint.tanggal_pengajuan, FkpComplaint.id)
    )
    return [
        CalendarFkp(id=str(r[0]), nomor_fkp=r[1], status=r[2], jalur=r[3], submitted_at=r[4], distributor=r[5], outlet=r[6], judul=r[7])
        for r in (await db.execute(stmt)).all()
    ]
