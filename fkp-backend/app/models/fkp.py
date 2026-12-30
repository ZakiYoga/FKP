import uuid
from typing import TYPE_CHECKING, Optional, List, Any
from datetime import datetime, date, timezone
from decimal import Decimal
from sqlmodel import SQLModel, Field, Relationship
from sqlalchemy import DateTime, Column, JSON, Integer

if TYPE_CHECKING:
    from app.models.user import User
    from app.models.distributor import Distributor
    from app.models.outlet import Outlet
    from app.models.notification import Notification
    from app.models.product import ProductCatalog
    from app.models.testimoni import FkpTestimoni
    from app.models.sample import SampleShipment
    from app.models.warehouse import WarehouseSuratJalan


# ─── PENENTUAN JALUR APPROVAL ─────────────────────────────────────────────────
# Jalur approval FKP ditentukan SEKALI, di admin_ho_review() (fkp_service.py),
# murni dari TOTAL QTY KLAIM SAAT PENGAJUAN (FkpItem.qty, seluruh item FKP),
# hanya untuk kemasan di KEMASAN_DIHITUNG_JALUR (zak/ball/karton). FKP yang
# SEMUA itemnya pcs TIDAK lewat jalur approval: ditangani langsung APSM
# (FkpComplaint.jalur = pcs, status PCS_DITANGANI_APSM, lihat submit_fkp()).
# pcs tidak boleh bercampur dengan zak/ball/karton dalam satu FKP.
#
#   total qty ≤ BATAS_QTY_DIREKTUR  → JALUR APPROVAL RSM
#       apsm_reviewed → rsm_approval_final → accepted
#       RSM adalah approval terakhir. Direktur TIDAK dilibatkan.
#
#   total qty > BATAS_QTY_DIREKTUR  → JALUR APPROVAL DIREKTUR
#       apsm_reviewed → rsm_approval_investigasi → in_investigation
#       → investigated → rsm_approval_resolusi → direktur_approval → accepted
#       Direktur WAJIB approve untuk SEMUA tipe_resolusi.
#
# Yang TIDAK mempengaruhi jalur (dan tidak boleh dipakai sebagai gate):
#   - FkpItem.qty_disetujui (acc Admin HO)
#   - tipe_resolusi
#   - persentase persetujuan (APSM / QC / kompensasi)

class JenisKemasan:
    """
    Standarisasi jenis kemasan item FKP. Dipakai oleh schema (validasi input)
    dan KEMASAN_DIHITUNG_JALUR (penentu jalur approval). Nilai harus persis
    sama dengan ProductCatalog.jenis_kemasan karena dibandingkan lewat
    coalesce di _hitung_total_qty_jalur().
    """
    KARTON  = "karton"
    BALL    = "ball"
    ZAK     = "zak"
    PCS     = "pcs"

    ALL = [KARTON, BALL, ZAK, PCS]

    LABELS = {
        KARTON:  "Karton",
        BALL:    "Ball",
        ZAK:     "Zak",
        PCS:     "Pcs (ecer)",
    }

BATAS_QTY_DIREKTUR = 10
KEMASAN_DIHITUNG_JALUR = (JenisKemasan.ZAK, JenisKemasan.BALL, JenisKemasan.KARTON)
# KEMASAN_PCS dan KEMASAN_DIHITUNG_JALUR harus MEMBAGI JenisKemasan.ALL tanpa irisan
# (dijaga lewat test). Didefinisikan di sini, bukan di product.py, karena product.py
# meng-import FkpItem dari file ini.
KEMASAN_PCS = (JenisKemasan.PCS,)

# ─── KONSTANTA ────────────────────────────────────────────────────────────────

class FkpStatus:
    DRAFT                    = "draft"
    SUBMITTED                = "submitted"
    APSM_REVIEWED            = "apsm_reviewed"
    RSM_APPROVAL_INVESTIGASI = "rsm_approval_investigasi"
    IN_INVESTIGATION         = "in_investigation"
    INVESTIGATED             = "investigated"
    RSM_APPROVAL_RESOLUSI    = "rsm_approval_resolusi"
    DIREKTUR_APPROVAL        = "direktur_approval"
    # Jalur approval RSM (total qty klaim ≤ BATAS_QTY_DIREKTUR). Tidak melewati
    # investigasi QC yang menahan status, dan tidak melewati Direktur.
    # Admin HO membuat resolusi (+ qty_disetujui bila tukar_barang) SAAT
    # status masih di sini, SEBELUM MSM approve — MSM_approve_final()
    # menolak approval kalau resolusi belum ada. QC tetap bisa investigasi,
    # tapi PARALEL dan tidak pernah menahan status ini
    RSM_APPROVAL_FINAL       = "rsm_approval_final"
    ACCEPTED                 = "accepted"
    IN_PROCESS               = "in_process"
    NEED_REVISION            = "need_revision"
    REJECTED                 = "rejected"
    CLOSED                   = "closed"
    # Jalur pcs: FKP yang SEMUA itemnya pcs ditangani langsung APSM, tanpa
    # Admin HO / RSM / QC / Direktur. Penutupan -> CLOSED, penolakan -> REJECTED.
    PCS_DITANGANI_APSM       = "pcs_ditangani_apsm"

    ALL = [
        DRAFT, SUBMITTED, APSM_REVIEWED,
        RSM_APPROVAL_INVESTIGASI, IN_INVESTIGATION, INVESTIGATED,
        RSM_APPROVAL_RESOLUSI, DIREKTUR_APPROVAL, RSM_APPROVAL_FINAL,
        ACCEPTED, IN_PROCESS,
        NEED_REVISION, REJECTED, CLOSED,
        PCS_DITANGANI_APSM,
    ]

    LABELS = {
        DRAFT:                    "Draft",
        SUBMITTED:                "Menunggu Review APSM",
        APSM_REVIEWED:            "Direview APSM — Menunggu Admin HO",
        RSM_APPROVAL_INVESTIGASI: "Menunggu Persetujuan RSM",
        IN_INVESTIGATION:         "Sedang Diinvestigasi QC",
        INVESTIGATED:             "Investigasi Selesai",
        RSM_APPROVAL_RESOLUSI:    "Menunggu Persetujuan RSM (Resolusi)",
        DIREKTUR_APPROVAL:        "Menunggu Persetujuan Direktur",
        RSM_APPROVAL_FINAL:       "Menunggu Persetujuan Akhir RSM",
        ACCEPTED:                 "Disetujui — Menunggu Pelaksanaan Resolusi",
        IN_PROCESS:               "Sedang Diproses (Pengiriman / Potong Tagihan)",
        NEED_REVISION:            "Perlu Revisi",
        REJECTED:                 "Ditolak",
        CLOSED:                   "Selesai / Ditutup",
        PCS_DITANGANI_APSM:       "Pcs — Ditangani APSM",
    }

    # Status di mana FKP masih bisa diedit oleh distributor/outlet
    EDITABLE = [DRAFT, NEED_REVISION]

    # Status terminal — tidak bisa transisi lagi
    TERMINAL = [REJECTED, CLOSED]
    
    FINANCE_VISIBLE = [ACCEPTED, IN_PROCESS, CLOSED]


class JalurFkp:
    """
    Jalur penanganan FKP (kolom FkpComplaint.jalur). Menggantikan istilah
    'jalur approval RSM/reguler'. NULL = belum ditentukan (FKP sebelum admin_ho_review,
    atau FKP lama yang tidak ter-backfill).
    """
    PCS               = "pcs"
    APPROVAL_RSM      = "approval_rsm"        # total zak/ball/karton <= BATAS_QTY_DIREKTUR
    APPROVAL_DIREKTUR = "approval_direktur"   # total zak/ball/karton >  BATAS_QTY_DIREKTUR
    ALL = [PCS, APPROVAL_RSM, APPROVAL_DIREKTUR]


class TahapPcs:
    """Tahap penanganan jalur pcs (FkpComplaint.pcs_tahap). Hanya maju."""
    DALAM_PENGAJUAN = "dalam_pengajuan"
    DALAM_PROSES    = "dalam_proses"
    SELESAI         = "selesai"
    URUTAN = (DALAM_PENGAJUAN, DALAM_PROSES, SELESAI)


class FkpPrioritas:
    TOP_URGENT = "top_urgent"
    URGENT     = "urgent"
    REGULER    = "reguler"
    LOW        = "low"

    ALL = [TOP_URGENT, URGENT, REGULER, LOW]


class RekomendasiTipe:
    """
    Pilihan dropdown rekomendasi APSM (Admin HO tidak lagi mengisi). Dua kelompok,
    masing-masing untuk satu kolom:
      PENANGANAN → rekomendasi_penanganan_apsm (apa yang dilakukan pada barang fisik)
      KOMPENSASI → rekomendasi_kompensasi_apsm (padanan TipeResolusi)
    """
    MUSNAHKAN         = "musnahkan"
    JUAL_PAKAN_TERNAK = "jual_pakan_ternak"
    JUAL_LIMBAH       = "jual_limbah"
    KIRIM_KE_HO       = "kirim_ke_ho"
    GANTI_BARANG      = "ganti_barang"
    POTONG_TAGIHAN    = "potong_tagihan"

    PENANGANAN = [MUSNAHKAN, JUAL_PAKAN_TERNAK, JUAL_LIMBAH, KIRIM_KE_HO]
    KOMPENSASI = [GANTI_BARANG, POTONG_TAGIHAN]
    ALL = PENANGANAN + KOMPENSASI

    LABELS = {
        MUSNAHKAN:            "Dimusnahkan",
        JUAL_PAKAN_TERNAK:    "Dijual sebagai pakan ternak",
        JUAL_LIMBAH:          "Dijual ke limbah",
        KIRIM_KE_HO:          "Dikirim kembali ke HO",
        GANTI_BARANG:         "Ganti barang baru",
        POTONG_TAGIHAN:       "Potong tagihan (cashback)",
    }


class StatusItem:
    PENDING  = "pending"
    DITERIMA = "diterima"
    DITOLAK  = "ditolak"

    ALL = [PENDING, DITERIMA, DITOLAK]


# Dropdown bertingkat di form FKP:
#   1. AdaSampleKeluhan: Ada (sample fisik dikirim) / Foto (bukti hanya
#      lewat foto) — TIDAK ADA opsi "tidak ada sample sama sekali", karena
#      foto bukti (foto_expired/foto_keluhan) selalu wajib per item di FE.
#   2. Kalau "Ada" -> KondisiSample: Kemasan Utuh / Kemasan Sudah Dibuka /
#      Kemasan Plastik (sample kecil non-zak untuk dianalisa QC, bukan
#      kiriman produk utuh) / Lainnya (free text)
class AdaSampleKeluhan:
    ADA  = "ada"
    FOTO = "foto"

    ALL = [ADA, FOTO]

    LABELS = {
        ADA:  "Ada",
        FOTO: "Foto",
    }


class KondisiSample:
    UTUH             = "utuh"              # kemasan utuh / masih segel
    TERBUKA           = "terbuka"           # kemasan sudah dibuka
    KEMASAN_PLASTIK   = "kemasan_plastik"
    LAINNYA           = "lainnya"           # free text, diisi user di field terpisah

    ALL = [UTUH, TERBUKA, KEMASAN_PLASTIK, LAINNYA]

    LABELS = {
        UTUH:           "Kemasan Utuh (segel)",
        TERBUKA:        "Kemasan Sudah Dibuka",
        KEMASAN_PLASTIK: "Kemasan Plastik (sample kecil untuk analisa QC)",
        LAINNYA:        "Lainnya",
    }


class TipeResolusi:
    TUKAR_BARANG   = "tukar_barang"
    POTONG_TAGIHAN = "potong_tagihan"

    ALL = [TUKAR_BARANG, POTONG_TAGIHAN]


class MetodePenangananFisik:
    """
    Apa yang secara fisik dilakukan terhadap barang bermasalah.
    Ini TERPISAH dari tipe_resolusi (kompensasi finansial).
    
    Contoh: barang berkutu → metode=dimusnahkan, tipe_resolusi=tukar_barang
    """
    DIMUSNAHKAN          = "dimusnahkan"         # dibakar, dikubur, insinerator
    DIJUAL_PAKAN_TERNAK  = "dijual_pakan_ternak"
    DIJUAL_LIMBAH        = "dijual_limbah"
    DIKIRIM_KE_HO        = "dikirim_ke_ho"
    LAINNYA              = "lainnya"

    ALL = [DIMUSNAHKAN, DIJUAL_PAKAN_TERNAK, DIJUAL_LIMBAH, DIKIRIM_KE_HO, LAINNYA]

    LABELS = {
        DIMUSNAHKAN:          "Dimusnahkan (dibakar/dikubur)",
        DIJUAL_PAKAN_TERNAK:  "Dijual sebagai pakan ternak",
        DIJUAL_LIMBAH:        "Dijual ke limbah",
        DIKIRIM_KE_HO:        "Dikirim kembali ke Head Office",
        LAINNYA:              "Lainnya",
    }

class TipeDokumen:
    """
    Enum tipe dokumen/lampiran FKP.
    Gunakan `ALL` untuk validasi di service/schema.
    Tambahkan nilai baru di sini jika ada kebutuhan tipe baru.
 
    Pengelompokan:
      KELUHAN     → lampiran saat pengajuan keluhan
      INVESTIGASI → lampiran saat proses investigasi QC
      RESOLUSI    → bukti setelah proses resolusi dijalankan
      DOKUMEN     → dokumen formal (BA, surat, invoice)
      SAMPLE      → dokumen terkait modul Sample Shipment
      LAINNYA     → catch-all
    """
    
    # ── Keluhan & Investigasi ─────────────────────────────
    FOTO_KELUHAN        = "foto_keluhan"         # foto produk bermasalah saat pengajuan
    FOTO_SAMPLE         = "foto_sample"          # foto sample yang dikirim ke QC
    FOTO_INVESTIGASI    = "foto_investigasi"     # foto hasil investigasi QC
    FOTO_EXPIRED        = "foto_expired"         # foto produk yang sudah kadaluarsa
    FOTO_KODE_PRODUKSI  = "foto_kode_produksi"   # foto kode produksi / BTN
 
    # ── Resolusi — penjualan (pakan ternak / limbah) ──────
    INVOICE_PENJUALAN = "invoice_penjualan"  # wajib sebelum close_fkp()
    
    # ── Resolusi — tukar barang ───────────────────────────
    SURAT_JALAN             = "surat_jalan"          # surat jalan pengiriman barang pengganti
    FOTO_SERAH_TERIMA       = "foto_serah_terima"    # foto serah terima barang
    BERITA_ACARA_PENUKARAN  = "berita_acara_penukaran"
 
    # ── Resolusi — potong tagihan ─────────────────────────
    INVOICE_TERPOTONG   = "invoice_terpotong"    # invoice yang sudah dipotong tagihan
    BUKTI_TRANSFER      = "bukti_transfer"       # bukti transfer cashback ke rekening
    NOTA_RETUR          = "nota_retur"           # nota retur produk
 
    # ── Resolusi — pemusnahan ─────────────────────────────
    FOTO_PEMUSNAHAN         = "foto_pemusnahan"      # foto dokumentasi proses pemusnahan
    BERITA_ACARA_PEMUSNAHAN = "berita_acara_pemusnahan"

    # ── Resolusi — pemusnahan (metode_penanganan_fisik = DIMUSNAHKAN) ────
    # Berita Acara yang SUDAH DITANDATANGANI wajib diupload sebelum close_fkp().
    # Tipenya dipilih menurut tipe_resolusi:
    #   potong_tagihan → BERITA_ACARA_PEMUSNAHAN
    #   tukar_barang   → BERITA_ACARA_PEMUSNAHAN_TUKAR_BARANG
    BERITA_ACARA_PEMUSNAHAN_TUKAR_BARANG = "berita_acara_pemusnahan_tukar_barang"

    # ── Sample Shipment ──────────────────────────────────────────────────
    TANDA_TERIMA_SAMPLE  = "tanda_terima_sample"   # tanda terima fisik warehouse
    FOTO_KONDISI_MASUK   = "foto_kondisi_masuk"    # kondisi sample saat diterima
    HASIL_PEMERIKSAAN_QC = "hasil_pemeriksaan_qc"  # laporan/sertifikat hasil QC
 
    # ── Dokumen umum ─────────────────────────────────────
    BA_PEMERIKSAAN      = "ba_pemeriksaan"       # berita acara pemeriksaan produk
    SURAT_PERNYATAAN    = "surat_pernyataan"     # surat pernyataan dari distributor/outlet
    DOKUMEN_LAINNYA     = "dokumen_lainnya"      # catch-all untuk dokumen lain

    # ── Dokumen formal (disimpan di FkpDocument, bukan FkpAttachment) ─────
    INVOICE_POTONG_TAGIHAN = "invoice_potong_tagihan"
 
    ALL = [
        FOTO_KELUHAN, FOTO_SAMPLE, FOTO_INVESTIGASI, FOTO_EXPIRED, FOTO_KODE_PRODUKSI,
        SURAT_JALAN, FOTO_SERAH_TERIMA, BERITA_ACARA_PENUKARAN,
        INVOICE_TERPOTONG, BUKTI_TRANSFER, NOTA_RETUR, INVOICE_PENJUALAN,
        FOTO_PEMUSNAHAN, BERITA_ACARA_PEMUSNAHAN, BERITA_ACARA_PEMUSNAHAN_TUKAR_BARANG,
        TANDA_TERIMA_SAMPLE, FOTO_KONDISI_MASUK, HASIL_PEMERIKSAAN_QC,
        BA_PEMERIKSAAN, SURAT_PERNYATAAN, DOKUMEN_LAINNYA,
    ]
 
    # Shortcut per tipe resolusi — untuk FE filter/suggestions
    UNTUK_TUKAR_BARANG   = [SURAT_JALAN, FOTO_SERAH_TERIMA, BERITA_ACARA_PENUKARAN, NOTA_RETUR]
    UNTUK_POTONG_TAGIHAN = [INVOICE_TERPOTONG, BUKTI_TRANSFER, NOTA_RETUR]
    UNTUK_PEMUSNAHAN     = [FOTO_PEMUSNAHAN, BERITA_ACARA_PEMUSNAHAN]
    UNTUK_PEMUSNAHAN_TUKAR_BARANG = [BERITA_ACARA_PEMUSNAHAN_TUKAR_BARANG]
    UNTUK_SAMPLE_INBOUND = [TANDA_TERIMA_SAMPLE, FOTO_KONDISI_MASUK]
    UNTUK_SAMPLE_QC      = [HASIL_PEMERIKSAAN_QC, FOTO_INVESTIGASI]


class SampleStatus:
    """State machine modul Sample Shipment (tracking sample fisik ke QC)."""
    SHIPPED               = "shipped"
    DELIVERED             = "delivered"
    RECEIVED_BY_WAREHOUSE = "received_by_warehouse"
    FORWARDED_TO_QC       = "forwarded_to_qc"
    UNDER_QC_REVIEW       = "under_qc_review"
    EXAMINED              = "examined"
    CANCELLED             = "cancelled"

    ALL = [
        SHIPPED, DELIVERED, RECEIVED_BY_WAREHOUSE,
        FORWARDED_TO_QC, UNDER_QC_REVIEW, EXAMINED, CANCELLED,
    ]
    TERMINAL = [EXAMINED, CANCELLED]

    LABELS = {
        SHIPPED:               "Dikirim oleh Pengirim",
        DELIVERED:             "Terkirim ke Tujuan",
        RECEIVED_BY_WAREHOUSE: "Diterima Warehouse",
        FORWARDED_TO_QC:       "Diserahkan ke QC",
        UNDER_QC_REVIEW:       "Sedang Diperiksa QC",
        EXAMINED:              "Pemeriksaan Selesai",
        CANCELLED:             "Dibatalkan",
    }


class SuratJalanStatus:
    """State machine modul Warehouse Surat Jalan (barang pengganti outbound)."""
    DRAFT     = "draft"      # sedang disiapkan warehouse
    ISSUED    = "issued"     # diterbitkan — PDF di-generate, siap cetak
    SHIPPED   = "shipped"    # barang diserahkan ke ekspedisi
    DELIVERED = "delivered"  # dikonfirmasi diterima outlet/distributor

    ALL      = [DRAFT, ISSUED, SHIPPED, DELIVERED]
    TERMINAL = [DELIVERED]


class JenisKeluhan:
    """Standarisasi jenis keluhan agar konsisten antara FE dan BE."""
    PRODUK_RUSAK_CACAT    = "produk_rusak_cacat"
    EXPIRED               = "expired"
    BENDA_ASING           = "benda_asing"
    KEMASAN_BOCOR         = "kemasan_bocor"
    SALAH_PRODUK          = "salah_produk"
    KUALITAS_TIDAK_SESUAI = "kualitas_tidak_sesuai"
    LAINNYA               = "lainnya"

    ALL = [
        PRODUK_RUSAK_CACAT, EXPIRED, BENDA_ASING,
        KEMASAN_BOCOR, SALAH_PRODUK, KUALITAS_TIDAK_SESUAI, LAINNYA,
    ]

    LABELS = {
        PRODUK_RUSAK_CACAT:    "Produk rusak / cacat fisik",
        EXPIRED:               "Produk kadaluarsa",
        BENDA_ASING:           "Ditemukan benda asing",
        KEMASAN_BOCOR:         "Kemasan bocor / rusak",
        SALAH_PRODUK:          "Produk tidak sesuai pesanan",
        LAINNYA:               "Lainnya",
    }


# ─── FKP COMPLAINTS (master) ──────────────────────────────────────────────────

class FkpComplaint(SQLModel, table=True):
    __tablename__ = "fkp_complaints"

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    nomor_fkp: str = Field(max_length=30, unique=True, index=True)

    # Sumber FKP
    outlet_id: Optional[uuid.UUID] = Field(default=None, foreign_key="outlets.id", index=True)
    distributor_id: uuid.UUID = Field(foreign_key="distributors.id", index=True)
    submitted_by: uuid.UUID = Field(foreign_key="users.id")
    handled_by: Optional[uuid.UUID] = Field(default=None, foreign_key="users.id")

    # Info level FKP
    prioritas: str = Field(default=FkpPrioritas.REGULER, max_length=20)
    status: str = Field(default=FkpStatus.DRAFT, max_length=40, index=True)

    # Jalur penanganan (lihat JalurFkp). Semua kolom di bawah nullable supaya
    # data lama tidak perlu diubah.
    jalur: Optional[str] = Field(default=None, max_length=20, index=True)
    # Jalur pcs: tahap aktif. NULL = baru masuk, belum disentuh APSM.
    pcs_tahap: Optional[str] = Field(default=None, max_length=20)
    # Timestamp = checklist tahap (terisi = tercentang) sekaligus bahan durasi/KPI.
    pcs_pengajuan_at: Optional[datetime] = Field(
        default=None, sa_column=Column(DateTime(timezone=True), nullable=True)
    )
    pcs_proses_at: Optional[datetime] = Field(
        default=None, sa_column=Column(DateTime(timezone=True), nullable=True)
    )
    pcs_selesai_at: Optional[datetime] = Field(
        default=None, sa_column=Column(DateTime(timezone=True), nullable=True)
    )

    lokasi_pembelian: Optional[str] = Field(default=None, max_length=255)
    
    # Catatan level FKP (ringkasan, bukan per item)
    catatan_distributor: Optional[str] = Field(default=None)
    catatan_sc_spv: Optional[str] = Field(default=None)
    catatan_apsm: Optional[str] = Field(default=None)
    catatan_admin: Optional[str] = Field(default=None)
    catatan_qc: Optional[str] = Field(default=None)
    catatan_rsm_investigasi: Optional[str] = Field(default=None)
    catatan_rsm_resolusi: Optional[str] = Field(default=None)
    catatan_direktur: Optional[str] = Field(default=None)

    # Nomor surat jalan (Admin HO input manual)
    nomor_surat_jalan: Optional[str] = Field(default=None, max_length=50)
    
    approved_by_marketing: Optional[uuid.UUID] = Field(default=None, foreign_key="users.id")

    # Penanda "siapa yang men-set status ke ACCEPTED". Dua field di bawah
    # SALING EKSKLUSIF — satu FKP hanya punya salah satunya terisi, sesuai
    # jalur approval-nya (lihat penjelasan jalur di atas BATAS_QTY_DIREKTUR):
    #
    #   approved_by_direktur  → jalur approval_direktur (total qty klaim > batas).
    #       Diisi direktur_approve(). Direktur selalu terlibat.
    #   approved_by_rsm_final → jalur approval_rsm (total qty klaim ≤ batas).
    #       Diisi rsm_approve_final(). Direktur tidak pernah terlibat.
    #
    # Dipakai PDF FKP (section D. Tanda Tangan) untuk kolom TTD ke-4:
    # ada direktur_name → tampilkan Direktur; kalau tidak, tampilkan
    # rsm_final_name sebagai "RSM (Manager Sales & Marketing)".
    approved_by_direktur: Optional[uuid.UUID] = Field(default=None, foreign_key="users.id")
    approved_by_rsm_final: Optional[uuid.UUID] = Field(default=None, foreign_key="users.id")

    # Timestamp
    tanggal_pengajuan: Optional[datetime] = Field(
        default=None, sa_column=Column(DateTime(timezone=True), nullable=True)
    )
    tanggal_selesai: Optional[datetime] = Field(
        default=None, sa_column=Column(DateTime(timezone=True), nullable=True)
    )
    created_at: datetime = Field(
        default_factory=lambda: datetime.now(timezone.utc),
        sa_column=Column(DateTime(timezone=True))
    )
    updated_at: datetime = Field(
        default_factory=lambda: datetime.now(timezone.utc),
        sa_column=Column(DateTime(timezone=True))
    )

    # Relasi
    outlet: Optional["Outlet"] = Relationship(back_populates="fkp_complaints")
    distributor: Optional["Distributor"] = Relationship(back_populates="fkp_complaints")
    submitted_by_user: Optional["User"] = Relationship(
        back_populates="fkp_submitted",
        sa_relationship_kwargs={"foreign_keys": "[FkpComplaint.submitted_by]"},
    )
    handled_by_user: Optional["User"] = Relationship(
        back_populates="fkp_handled",
        sa_relationship_kwargs={"foreign_keys": "[FkpComplaint.handled_by]"},
    )
    
    
    marketing_approver: Optional["User"] = Relationship(
        back_populates="fkp_approved_as_marketing",
        sa_relationship_kwargs={"foreign_keys": "[FkpComplaint.approved_by_marketing]"},
    )
    direktur_approver: Optional["User"] = Relationship(
        back_populates="fkp_approved_as_direktur",
        sa_relationship_kwargs={"foreign_keys": "[FkpComplaint.approved_by_direktur]"},
    )
    items: List["FkpItem"] = Relationship(back_populates="fkp")
    status_logs: List["FkpStatusLog"] = Relationship(back_populates="fkp")
    resolution: Optional["FkpResolution"] = Relationship(back_populates="fkp")
    attachments: List["FkpAttachment"] = Relationship(back_populates="fkp")
    documents: List["FkpDocument"] = Relationship(back_populates="fkp")
    notifications: List["Notification"] = Relationship(back_populates="fkp")
    testimoni: List["FkpTestimoni"] = Relationship(back_populates="fkp")
    # Sample Shipment
    sample_shipments: List["SampleShipment"] = Relationship(back_populates="fkp")
    warehouse_surat_jalan: List["WarehouseSuratJalan"] = Relationship(back_populates="fkp")


# ─── FKP ITEMS (per produk dalam 1 FKP) ──────────────────────────────────────

class FkpItem(SQLModel, table=True):
    __tablename__ = "fkp_items"

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    fkp_id: uuid.UUID = Field(foreign_key="fkp_complaints.id", index=True)
    product_id: uuid.UUID = Field(foreign_key="product_catalog.id", index=True)
    # SNAPSHOT WAJIB saat komplain dibuat — independen dari
    # ProductCatalog.jenis_kemasan setelah tersimpan. Hanya bisa diedit
    # ulang selagi status draft/need_revision.
    jenis_kemasan: Optional[str] = Field(default=None, max_length=20)

    # Qty klaim saat pengajuan. Penjumlahan qty seluruh item (khusus kemasan
    # di KEMASAN_DIHITUNG_JALUR) inilah SATU-SATUNYA penentu jalur approval RSM vs
    # reguler + keterlibatan Direktur (lihat BATAS_QTY_DIREKTUR di atas).
    qty: int = Field(default=0) 
    batch_number: Optional[str] = Field(default=None, max_length=50)
    expired_date: Optional[date] = Field(default=None)

    # Detail keluhan
    ada_sample_keluhan: str = Field(default=AdaSampleKeluhan.FOTO, max_length=20)
    ada_foto_sample: bool = Field(default=False)
    # kondisi_sample hanya relevan kalau ada_sample_keluhan == "ada".
    # Nilai: utuh | terbuka | kemasan_plastik | lainnya (lihat KondisiSample).
    kondisi_sample: Optional[str] = Field(default=None, max_length=20)
    # Wajib diisi user HANYA kalau kondisi_sample == "lainnya".
    kondisi_sample_lainnya: Optional[str] = Field(default=None, max_length=100)

    tanggal_pembelian: Optional[date] = Field(default=None)
    tanggal_dikonsumsi: Optional[date] = Field(default=None)

    jenis_keluhan: str = Field(max_length=100)
    deskripsi_keluhan: Optional[str] = Field(default=None)

    # Rekomendasi APSM (per item)
    rekomendasi_penanganan_apsm: Optional[str]
    rekomendasi_kompensasi_apsm: Optional[str]
    catatan_apsm: Optional[str] = Field(default=None)
    persentase_disetujui_apsm: Optional[int] = Field(default=None)

    # Rekomendasi Admin HO (per item)
    # DEPRECATED — Admin HO tidak lagi mengisi rekomendasi per item (lihat
    # admin_ho_review(), fkp_service.py). Kolom dipertahankan untuk keperluan pengembangan
    rekomendasi_penanganan_admin_ho: Optional[str]
    rekomendasi_kompensasi_admin_ho: Optional[str]
    catatan_admin_ho: Optional[str] = Field(default=None)
    persentase_disetujui_admin_ho: Optional[int] = Field(default=None)

    # ── Status per item ─────────────────────────────────────────────────────
    # status_item TIDAK diisi langsung oleh QC. QC hanya mengisi
    # persentase_disetujui_qc (di bawah) sebagai rekomendasi/insight.
    # status_item berubah dari 'pending' ke 'diterima' otomatis di titik
    # approval TERAKHIR yang menyetujui FKP:
    #   - jalur approval RSM   → rsm_approve_final()
    #   - jalur approval Direktur → direktur_approve()
    # (lihat _tandai_item_diterima_setelah_approval_final() di fkp_service.py).
    # Dengan begitu status_item tidak pernah 'diterima' untuk FKP yang pada
    # akhirnya ditolak approval akhir.
    status_item: str = Field(default=StatusItem.PENDING, max_length=20)
    catatan_qc: Optional[str] = Field(default=None)
    alasan_penolakan: Optional[str] = Field(default=None)

    # Rekomendasi persentase dari QC — MURNI insight/dokumentasi, tidak
    # mengikat resolusi maupun status_item (lihat catatan di atas). Setara
    # persentase_disetujui_apsm tapi dari sisi hasil pemeriksaan QC.                                    
    persentase_disetujui_qc: Optional[int] = Field(default=None)

    qty_disetujui: Optional[int] = Field(
        default=None,
        description=(
            "Jumlah unit final yang disetujui untuk diganti. Khusus resolusi "
            "tukar_barang. Diisi Admin HO di buat_resolusi() (Fase 1, sebelum "
            "approval final, atau Fase 2 sebagai koreksi). qty_disetujui = 0 "
            "berarti item ditolak (alasan_penolakan wajib); >0 berarti "
            "diterima — nilai ini langsung menentukan status_item di atas."
        )
    )

    created_at: datetime = Field(
        default_factory=lambda: datetime.now(timezone.utc),
        sa_column=Column(DateTime(timezone=True))
    )
    updated_at: datetime = Field(
        default_factory=lambda: datetime.now(timezone.utc),
        sa_column=Column(DateTime(timezone=True))
    )

    # Relasi
    fkp: Optional[FkpComplaint] = Relationship(back_populates="items")
    product: Optional["ProductCatalog"] = Relationship(back_populates="fkp_items")
    attachments: List["FkpAttachment"] = Relationship(back_populates="fkp_item")
    # 1 item bisa punya beberapa sample terkirim
    # (misal dikirim ulang kalau sample pertama rusak di jalan)
    sample_shipments: List["SampleShipment"] = Relationship(back_populates="fkp_item")


# ─── FKP STATUS LOGS ──────────────────────────────────────────────────────────

class FkpStatusLog(SQLModel, table=True):
    __tablename__ = "fkp_status_logs"

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    fkp_id: uuid.UUID = Field(foreign_key="fkp_complaints.id", index=True)
    status_lama: Optional[str] = Field(default=None, max_length=40)
    status_baru: str = Field(max_length=40)
    catatan: Optional[str] = Field(default=None)
    changed_by: uuid.UUID = Field(foreign_key="users.id")
    changed_at: datetime = Field(
        default_factory=lambda: datetime.now(timezone.utc),
        sa_column=Column(DateTime(timezone=True))
    )

    fkp: Optional[FkpComplaint] = Relationship(back_populates="status_logs")
    changed_by_user: Optional["User"] = Relationship(back_populates="fkp_status_logs")


# ─── FKP RESOLUTIONS (1 per FKP, level master) ───────────────────────────────

class FkpResolution(SQLModel, table=True):
    __tablename__ = "fkp_resolutions"

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    fkp_id: uuid.UUID = Field(foreign_key="fkp_complaints.id", unique=True, index=True)
    tipe_resolusi: str = Field(max_length=20)

    persentase_kompensasi_disetujui: Optional[int] = Field(
        default=None,
        description=(
            "Persentase potongan/cashback yang disetujui (1–100). "
            "Ditentukan Admin HO saat membuat resolusi (Fase 1), "
            "berdasarkan rekomendasi APSM per item. "
            "Dipakai terbitkan_invoice() untuk menghitung nilai_cashback "
            "dari nilai_nota_penjualan."
        )
    )
    
    nilai_nota_penjualan: Optional[Decimal] = Field(
        default=None, decimal_places=2, max_digits=15,
        description=(
            "Nilai nota penjualan aktual dari distributor. "
            "Diisi saat penerbitan invoice (terbitkan_invoice(), "
            "status accepted → in_process), bukan saat proses_finance()."
        )
    )

    # Potong tagihan
    nilai_cashback: Optional[Decimal] = Field(
        default=None, decimal_places=2, max_digits=15,
        description=(
            "Nominal cashback final yang dibayarkan. "
            "Dihitung otomatis di terbitkan_invoice(): "
            "nilai_nota_penjualan × (persentase_kompensasi_disetujui / 100)."
        )
    )
    
    nama_bank: Optional[str] = Field(default=None, max_length=100)
    nomor_rekening: Optional[str] = Field(default=None, max_length=50)
    atas_nama: Optional[str] = Field(default=None, max_length=150)
    nomor_nota_retur: Optional[str] = Field(default=None, max_length=50)

    # Tukar barang
    nomor_do: Optional[str] = Field(default=None, max_length=50)
    tanggal_pengiriman: Optional[datetime] = Field(
        default=None, sa_column=Column(DateTime(timezone=True), nullable=True)
    )
    ekspedisi: Optional[str] = Field(default=None, max_length=100)
    resi_pengiriman: Optional[str] = Field(default=None, max_length=100)

    metode_penanganan_fisik: Optional[str] = Field(default=None, max_length=30)
    detail_penanganan: Optional[str] = Field(default=None, max_length=255)

    # Pemusnahan
    tanggal_pemusnahan: Optional[date] = Field(default=None)
    lokasi_pemusnahan: Optional[str] = Field(default=None, max_length=255)

    keterangan: Optional[str] = Field(default=None)

    diteruskan_ke_warehouse: bool = Field(default=False)
    tanggal_diteruskan_ke_warehouse: Optional[datetime] = Field(
        default=None, sa_column=Column(DateTime(timezone=True), nullable=True)
    )
    diteruskan_oleh: Optional[uuid.UUID] = Field(default=None, foreign_key="users.id")
    
    catatan_finance: Optional[str] = Field(default=None)
    diproses_finance: bool = Field(default=False)
    tanggal_proses_finance: Optional[datetime] = Field(
        default=None, sa_column=Column(DateTime(timezone=True), nullable=True)
    )
    finance_user_id: Optional[uuid.UUID] = Field(
        default=None, foreign_key="users.id", nullable=True
    )
    
    dibuat_oleh: uuid.UUID = Field(foreign_key="users.id")
    created_at: datetime = Field(
        default_factory=lambda: datetime.now(timezone.utc),
        sa_column=Column(DateTime(timezone=True))
    )

    fkp: Optional[FkpComplaint] = Relationship(back_populates="resolution")
    finance_user: Optional["User"] = Relationship(
        back_populates="fkp_resolutions_as_finance",
        sa_relationship_kwargs={"foreign_keys": "[FkpResolution.finance_user_id]"},
    )
    dibuat_oleh_user: Optional["User"] = Relationship(
        back_populates="fkp_resolutions_created",
        sa_relationship_kwargs={"foreign_keys": "[FkpResolution.dibuat_oleh]"},
    )


# ─── FKP ATTACHMENTS ──────────────────────────────────────────────────────────

class FkpAttachment(SQLModel, table=True):
    __tablename__ = "fkp_attachments"

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    fkp_id: uuid.UUID = Field(foreign_key="fkp_complaints.id", index=True)

    fkp_item_id: Optional[uuid.UUID] = Field(
        default=None, foreign_key="fkp_items.id", index=True
    )

    # Opsional — diisi kalau attachment ini terkait dengan pengiriman sample
    # tertentu (tanda terima, foto kondisi masuk, hasil pemeriksaan QC),
    # bukan lampiran FKP level umum.
    sample_shipment_id: Optional[uuid.UUID] = Field(
        default=None, foreign_key="sample_shipments.id", index=True
    )

    tipe_dokumen: str = Field(max_length=50)
    
    nama_file: str = Field(max_length=255)
    url: str = Field(max_length=500)
    ukuran_bytes: Optional[int] = Field(default=None)
    tipe_file: str = Field(max_length=20)
    
    keterangan: Optional[str] = Field(default=None, max_length=255)
    
    uploaded_by: uuid.UUID = Field(foreign_key="users.id")
    uploaded_at: datetime = Field(
        default_factory=lambda: datetime.now(timezone.utc),
        sa_column=Column(DateTime(timezone=True))
    )

    fkp: Optional[FkpComplaint] = Relationship(back_populates="attachments")
    fkp_item: Optional["FkpItem"] = Relationship(back_populates="attachments")
    sample_shipment: Optional["SampleShipment"] = Relationship(back_populates="documents")


# ─── FKP DOCUMENTS ────────────────────────────────────────────────────────────

class FkpDocument(SQLModel, table=True):
    __tablename__ = "fkp_documents"

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    fkp_id: uuid.UUID = Field(foreign_key="fkp_complaints.id", index=True)
    tipe_dokumen: str = Field(max_length=100)
    nomor_dokumen: Optional[str] = Field(default=None, max_length=50)
    tanggal_dokumen: Optional[date] = Field(default=None)
    url_file: str = Field(max_length=500)
    dibuat_oleh: uuid.UUID = Field(foreign_key="users.id")
    created_at: datetime = Field(
        default_factory=lambda: datetime.now(timezone.utc),
        sa_column=Column(DateTime(timezone=True))
    )

    fkp: Optional[FkpComplaint] = Relationship(back_populates="documents")