"""
Skema respons Dashboard FKP.

Padanan persis `src/types/dashboard.ts` di frontend. Nama dan tipe tidak boleh berubah tanpa
mengubah FE. Spesifikasi dan definisi tiap dataset: docs/DOKUMENTASI_API_DASHBOARD.md.
"""
from datetime import date, datetime
from typing import Dict, List, Literal, Optional

from pydantic import BaseModel, Field

Tone = Literal["teal", "indigo", "amber", "rose", "emerald", "violet", "sky", "slate"]
KpiUnit = Literal["angka", "rupiah", "hari", "persen", "rating"]


class KpiItem(BaseModel):
    label: str
    value: float                       # rupiah = bilangan bulat; hari/rating boleh desimal
    unit: KpiUnit
    delta_pct: Optional[int] = None    # null bila tidak ada pembanding
    better: Optional[Literal["up", "down"]] = None
    tone: Optional[Tone] = None
    hint: Optional[str] = None
    href: Optional[str] = None


class CategoryDatum(BaseModel):
    key: str
    label: str
    value: int
    color: Optional[str] = None        # hex; kosong = palet bawaan FE


class SeriesDef(BaseModel):
    key: str
    label: str
    tone: Tone


class TimeSeries(BaseModel):
    series: List[SeriesDef]
    # Tiap titik: {"label": "27 Okt", "<series.key>": angka, ...}. Urut dari terlama ke terbaru.
    points: List[Dict[str, object]]


class QueueItem(BaseModel):
    id: str
    ref: Literal["fkp", "outlet", "sample", "surat_jalan"]
    nomor: str
    judul: str
    subjudul: Optional[str] = None
    status: Optional[str] = None
    since: datetime
    sla_jam: Optional[int] = None
    badge: Optional[str] = None
    blocker: Optional[str] = None
    qty: Optional[int] = None
    nilai: Optional[int] = None
    href: Optional[str] = None


class Queue(BaseModel):
    label: str
    hint: Optional[str] = None
    total: int                         # jumlah sebenarnya
    items: List[QueueItem]             # maksimum 8, terlama dulu


class RankItem(BaseModel):
    key: str
    label: str
    sublabel: Optional[str] = None
    value: int
    unit: Optional[KpiUnit] = None
    secondary: Optional[str] = None


class StageDatum(BaseModel):
    key: str
    label: str
    value: int
    hint: Optional[str] = None
    tone: Optional[Tone] = None


class AgingBucket(BaseModel):
    key: str
    label: str
    value: int
    tone: Tone


class RecentFkp(BaseModel):
    id: str
    nomor_fkp: str
    judul: str
    distributor: str
    outlet: Optional[str] = None
    status: str
    jalur: Optional[str] = None
    tanggal: datetime                  # tanggal_pengajuan, atau created_at untuk draft


class RatingSummary(BaseModel):
    total: int
    rata_rata_keseluruhan: Optional[float] = None
    rata_rata_kecepatan: Optional[float] = None
    rata_rata_komunikasi: Optional[float] = None
    rata_rata_solusi: Optional[float] = None
    rata_rata_aplikasi: Optional[float] = None
    distribusi: Dict[Literal["1", "2", "3", "4", "5"], int]


class DashboardSummary(BaseModel):
    """GET /dashboard/summary — kondisi saat ini."""
    role: str
    generated_at: datetime
    scope_label: str
    kpis: Dict[str, KpiItem] = Field(default_factory=dict)
    categories: Dict[str, List[CategoryDatum]] = Field(default_factory=dict)
    series: Dict[str, TimeSeries] = Field(default_factory=dict)
    queues: Dict[str, Queue] = Field(default_factory=dict)
    rankings: Dict[str, List[RankItem]] = Field(default_factory=dict)
    stages: Dict[str, List[StageDatum]] = Field(default_factory=dict)
    aging: Dict[str, List[AgingBucket]] = Field(default_factory=dict)
    recent: List[RecentFkp] = Field(default_factory=list)
    rating: Optional[RatingSummary] = None


class PeriodeInfo(BaseModel):
    dari: date
    sampai: date
    hari: int                          # jumlah hari inklusif


class DashboardAnalytics(BaseModel):
    """GET /dashboard/analytics — data yang mengikuti periode."""
    role: str
    generated_at: datetime
    periode: PeriodeInfo
    kpis: Dict[str, KpiItem] = Field(default_factory=dict)
    categories: Dict[str, List[CategoryDatum]] = Field(default_factory=dict)
    series: Dict[str, TimeSeries] = Field(default_factory=dict)
    rankings: Dict[str, List[RankItem]] = Field(default_factory=dict)
    rating: Optional[RatingSummary] = None


class CalendarFkp(BaseModel):
    """GET /dashboard/calendar — satu FKP yang masuk pada bulan tertentu."""
    id: str
    nomor_fkp: str
    status: str
    jalur: Optional[str] = None
    submitted_at: datetime             # tanggal_pengajuan
    distributor: str
    outlet: Optional[str] = None
    judul: Optional[str] = None
