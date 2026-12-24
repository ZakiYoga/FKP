"""
Seeder Outlet STT — FKP SaktiFood.

Memasukkan outlet dari CSV distributor (STT) ke tabel outlets.
Data minimal: distributor, nama outlet, dan kode outlet dari distributor.

Urutan jalan:
    1. python -m seeds.seeder                    (role)
    2. python -m seeds.distributor_area_seeder   (area + distributor)
    3. migrasi Alembic: kolom outlets.kode_outlet_distributor
    4. python -m seeds.outlet_stt_seeder --csv ... --dist-map ... --dry-run
    5. python -m seeds.outlet_stt_seeder --csv ... --dist-map ... --by <username>

Pemetaan distributor memakai FILE (distributor_map.csv: nama_csv -> kode_distributor).

Aturan pencocokan (per distributor):
  1. Baris berkode    -> kunci (distributor, kode outlet distributor ternormalisasi).
  2. Baris tanpa kode -> kunci (distributor, nama ternormalisasi).

Keputusan:
  - distributor tidak terpetakan / tidak ada di DB -> dilewati + dilaporkan
  - pemilik_toko = nama outlet, tipe_toko = "lainnya", status = "aktif"
  - prefix [K1.0] dst. dihapus dari nama
  - label (BLACKLIST)/(BACKLIST) dihapus dari nama, outlet dibuat "nonaktif"
  - kode generik (KODE_GENERIK) diperlakukan sebagai tanpa kode
  - kode di akhir nama (DIST_SUFFIX_KODE) dihapus
  - kode sama + nama beda -> tidak dimasukkan, dilaporkan
  - baris tanpa kode yang namanya sudah ada berkode -> dilewati, dilaporkan
  - baris berkode yang namanya sudah ada di DB tanpa kode -> dilewati, dilaporkan
  - laporan CSV berisi yang dilewati DAN yang akan dimasukkan; run nyata juga menulis manifest JSON

Aman dijalankan berulang untuk data yang sama. Perubahan KODE (atau nama pada outlet
tanpa kode) tidak bisa dikenali dan akan menjadi outlet baru: selalu dry-run dulu.
"""
from __future__ import annotations

import argparse
import asyncio
import csv
import hashlib
import json
import os
import re
import sys
import unicodedata
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from dotenv import load_dotenv
load_dotenv()

from sqlmodel import select

from app.core.database import AsyncSessionLocal
from app.models.outlet import Outlet
from app.models.distributor import Distributor
from app.services.kode_generator import OUTLET_SEQ_WIDTH, generate_kode_outlet

# ============================ KONFIGURASI ============================
KODE_DIST_ATTR = "kode_outlet_distributor"  # disimpan huruf besar, tanpa spasi

DEFAULT_TIPE_TOKO = "lainnya"
DEFAULT_STATUS = "aktif"
STATUS_BLACKLIST = "nonaktif"  # sesuaikan dengan nilai status di model Outlet
BATCH_SIZE = 1000
MAX_NAMA_TOKO = 200
MAX_PEMILIK = 150
EXPECTED_HEADER = ["NAMA OUTLET", "KODE OUTLET", "DISTRIBUTOR"]

# kode yang bukan kode outlet (dipakai banyak toko) -> diperlakukan sebagai tanpa kode
KODE_GENERIK = {("TUJUH BERLIAN SAKTI JOMBANG", k) for k in ("SA000116", "SA000127", "SA000148")}
# distributor yang menempelkan kode di akhir nama outlet
DIST_SUFFIX_KODE = {"BINTANG MAJU"}
# =====================================================================

_WS = re.compile(r"\s+")
_TAG_RE = re.compile(r"^\s*(\[[^\]]*\])\s*")
_SUFFIX_KODE = re.compile(r"\s+[A-Z]{3}\d{3}$")
_BLACKLIST = re.compile(r"\(\s*(?:black|back)list\s*\)", re.IGNORECASE)


# ----------------------------- normalisasi -----------------------------
def _nfkc(s: str) -> str:
    return unicodedata.normalize("NFKC", s or "")


def prefix_tag(raw: str) -> str:
    m = _TAG_RE.match(_nfkc(raw))
    return m.group(1) if m else ""


def is_blacklist(raw: str) -> bool:
    return bool(_BLACKLIST.search(_nfkc(raw)))


def clean_name(raw: str) -> str:
    """Hapus prefix [..] dan label blacklist, rapikan spasi."""
    s = _BLACKLIST.sub(" ", _TAG_RE.sub("", _nfkc(raw)))
    return _WS.sub(" ", s).strip()


def key_name(raw: str) -> str:
    return clean_name(raw).casefold()


def banding(nama: str) -> str:
    """Pembanding nama dalam satu kode: abaikan label, spasi, dan tanda baca."""
    return re.sub(r"[\W_]+", "", key_name(nama))


def norm_kode(raw: str) -> str | None:
    s = _WS.sub("", _nfkc(raw)).upper()
    return s or None


def norm_dist(raw: str) -> str:
    """'PT.' / 'PT' / 'CV.' / 'CV' / tanpa awalan dianggap sama."""
    s = re.sub(r"[.,]", " ", _nfkc(raw).upper())
    s = _WS.sub(" ", s).strip()
    return re.sub(r"^(PT|CV)\s+", "", s)


# ------------------------------ struktur data ------------------------------
@dataclass
class Row:
    line: int
    dist_raw: str
    nama_raw: str
    kode_raw: str
    dist_key: str
    nama: str
    nama_key: str
    kode: str | None
    tag: str
    blacklist: bool


@dataclass
class ExistingDist:
    kode: set = field(default_factory=set)          # kode distributor yang sudah ada di DB
    name_coded: set = field(default_factory=set)    # nama outlet berkode di DB
    name_uncoded: set = field(default_factory=set)  # nama outlet tanpa kode di DB


@dataclass
class Plan:
    inserts: list = field(default_factory=list)   # list[(distributor_id, Row)]
    report: list = field(default_factory=list)    # list[dict]
    outcome: dict = field(default_factory=dict)   # line -> hasil akhir
    rows_by_line: dict = field(default_factory=dict)

    def insert(self, did, r: Row):
        self.inserts.append((did, r))
        self.outcome[r.line] = "dimasukkan"

    def skip(self, r: Row, jenis: str, ket: str):
        self.outcome[r.line] = jenis
        self.report.append(report_row(r, jenis, ket))


def report_row(r: Row, jenis: str, ket: str) -> dict:
    return {
        "jenis": jenis,
        "keterangan": ket,
        "baris_csv": r.line,
        "distributor": r.dist_raw.strip(),
        "nama_asli": r.nama_raw.strip(),
        "nama_bersih": r.nama,
        "kode": r.kode_raw.strip(),
        "prefix_dihapus": r.tag,
    }


# ------------------------------ baca file ------------------------------
def read_rows(path: Path) -> list[Row]:
    rows: list[Row] = []
    with open(path, newline="", encoding="utf-8-sig") as f:
        reader = csv.reader(f)
        header = next(reader, None)
        if header is None or [h.strip().upper() for h in header[:3]] != EXPECTED_HEADER:
            raise SystemExit(f"Header CSV tidak sesuai. Diharapkan kolom awal: {EXPECTED_HEADER}, ditemukan: {header}")
        for i, r in enumerate(reader, start=2):
            r = list(r) + [""] * (3 - len(r))
            nama_raw, kode_raw, dist_raw = r[0], r[1], r[2]
            if not (nama_raw.strip() or kode_raw.strip() or dist_raw.strip()):
                continue

            dist_key = norm_dist(dist_raw)
            kode = norm_kode(kode_raw)
            if (dist_key, kode) in KODE_GENERIK:
                kode = None
            nama = clean_name(nama_raw)
            if dist_key in DIST_SUFFIX_KODE:
                nama = _SUFFIX_KODE.sub("", nama)

            rows.append(Row(
                line=i, dist_raw=dist_raw, nama_raw=nama_raw, kode_raw=kode_raw,
                dist_key=dist_key, nama=nama, nama_key=nama.casefold(), kode=kode,
                tag=prefix_tag(nama_raw), blacklist=is_blacklist(nama_raw),
            ))
    return rows


def read_dist_map(path: Path) -> tuple[dict[str, str], dict[str, str]]:
    """
    Kolom nama_csv dan kode_distributor wajib, nama_distributor_db opsional (pengaman).
    Mengembalikan ({kunci nama csv: kode}, {kode: nama distributor di DB}).
    """
    mapping: dict[str, str] = {}
    expected: dict[str, str] = {}
    with open(path, newline="", encoding="utf-8-sig") as f:
        reader = csv.DictReader(f)
        cols = {c.strip().lower() for c in (reader.fieldnames or [])}
        if not {"nama_csv", "kode_distributor"} <= cols:
            raise SystemExit("File pemetaan harus punya kolom 'nama_csv' dan 'kode_distributor'.")
        for rec in reader:
            rec = {k.strip().lower(): (v or "").strip() for k, v in rec.items() if k}
            nama, kode = rec.get("nama_csv", ""), rec.get("kode_distributor", "")
            if not nama or not kode:
                continue
            key = norm_dist(nama)
            if key in mapping and mapping[key] != kode:
                raise SystemExit(f"Pemetaan ganda untuk '{nama}': {mapping[key]} dan {kode}")
            mapping[key] = kode
            exp = rec.get("nama_distributor_db", "")
            if exp:
                if kode in expected and norm_dist(expected[kode]) != norm_dist(exp):
                    raise SystemExit(f"Nama distributor yang diharapkan untuk {kode} berbeda-beda di file pemetaan.")
                expected[kode] = exp
    return mapping, expected


def check_names(expected: dict[str, str], kode_to_nama: dict[str, str]) -> list[tuple[str, str, str]]:
    return sorted(
        (kode, exp, kode_to_nama[kode])
        for kode, exp in expected.items()
        if kode in kode_to_nama and norm_dist(kode_to_nama[kode]) != norm_dist(exp)
    )


# ------------------------------ perencanaan (murni, tanpa DB) ------------------------------
def pick(grp: list[Row]) -> Row:
    """Utamakan baris berlabel blacklist supaya status nonaktif tidak hilang."""
    return next((r for r in grp if r.blacklist), grp[0])


def build_plan(rows: list[Row], dist_index: dict, existing: dict, dist_reason: dict | None = None) -> Plan:
    dist_reason = dist_reason or {}
    plan = Plan()
    by_dist: dict = defaultdict(list)

    for r in rows:
        plan.rows_by_line[r.line] = r
        did = dist_index.get(r.dist_key)
        if did is None:
            ket = dist_reason.get(r.dist_key) or \
                "distributor belum dipetakan di file pemetaan (nama tidak terdaftar atau kode_distributor kosong)"
            plan.skip(r, "distributor_tidak_ditemukan", ket)
            continue
        if not r.nama:
            plan.skip(r, "nama_kosong", "nama outlet kosong setelah prefix/label dihapus")
            continue
        by_dist[did].append(r)

    for did, drows in by_dist.items():
        ex = existing.get(did) or ExistingDist()
        coded_groups: dict = defaultdict(list)
        uncoded: list = []
        for r in drows:
            (coded_groups[r.kode] if r.kode else uncoded).append(r)

        coded_names = set(ex.name_coded)
        for g in coded_groups.values():
            coded_names.update(r.nama_key for r in g)

        # --- Aturan 1: baris berkode, kunci (distributor, kode) ---
        for kode, grp in coded_groups.items():
            if kode in ex.kode:
                for r in grp:
                    plan.skip(r, "sudah_ada", "data sudah ada (distributor + kode cocok)")
                continue
            if len({banding(r.nama) for r in grp}) > 1:
                daftar = " | ".join(dict.fromkeys(r.nama for r in grp))
                baris = ", ".join(str(r.line) for r in grp)
                for r in grp:
                    plan.skip(r, "konflik_kode_nama_beda",
                              f"kode sama, nama berbeda; cek manual. Nama: {daftar} (baris {baris})")
                continue
            if any(r.nama_key in ex.name_uncoded for r in grp):
                for r in grp:
                    plan.skip(r, "nama_sama_tanpa_kode",
                              "nama sudah ada di database tanpa kode; cek manual, isi kodenya di outlet lama")
                continue
            first = pick(grp)
            plan.insert(did, first)
            for r in grp:
                if r is not first:
                    plan.skip(r, "duplikat_di_csv", f"duplikat dari baris {first.line} (kode sama, nama setara)")

        # --- Aturan 2: baris tanpa kode, kunci (distributor, nama) ---
        by_name: dict = defaultdict(list)
        for r in uncoded:
            by_name[r.nama_key].append(r)
        for nkey, grp in by_name.items():
            if nkey in coded_names:
                for r in grp:
                    plan.skip(r, "lewati_nama_sudah_berkode",
                              "tanpa kode, nama sama dengan outlet berkode di distributor yang sama; cek manual")
                continue
            if nkey in ex.name_uncoded:
                for r in grp:
                    plan.skip(r, "sudah_ada", "data sudah ada (distributor + nama cocok)")
                continue
            first = pick(grp)
            plan.insert(did, first)
            for r in grp:
                if r is not first:
                    plan.skip(r, "duplikat_di_csv", f"duplikat dari baris {first.line} (nama sama, tanpa kode)")

    if len(plan.inserts) != len({r.line for _, r in plan.inserts}):
        raise RuntimeError("Ada baris CSV yang masuk rencana insert lebih dari sekali")
    return plan


# ------------------------------ laporan ------------------------------
REPORT_COLS = ["jenis", "keterangan", "baris_csv", "distributor", "nama_asli", "nama_bersih", "kode", "prefix_dihapus"]
LABEL = {
    "dimasukkan": "Outlet baru dimasukkan",
    "sudah_ada": "Dilewati: data sudah ada",
    "duplikat_di_csv": "Duplikat di dalam CSV (diambil satu)",
    "konflik_kode_nama_beda": "Konflik: kode sama, nama beda (tidak dimasukkan)",
    "nama_sama_tanpa_kode": "Dilewati: nama sudah ada di DB tanpa kode",
    "lewati_nama_sudah_berkode": "Dilewati: tanpa kode, nama sudah ada berkode",
    "distributor_tidak_ditemukan": "Dilewati: distributor tidak terpetakan / tidak ada",
    "nama_kosong": "Dilewati: nama kosong",
}
ATTENTION = ["konflik_kode_nama_beda", "nama_sama_tanpa_kode", "lewati_nama_sudah_berkode",
             "duplikat_di_csv", "nama_kosong"]


def write_csv(path: Path, header: list, rows) -> Path:
    with open(path, "w", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f)
        w.writerow(header)
        w.writerows(rows)
    return path


def write_reports(plan: Plan, outdir: Path, stamp: str) -> list[Path]:
    outdir.mkdir(parents=True, exist_ok=True)
    main = write_csv(outdir / f"laporan_seeder_{stamp}.csv", REPORT_COLS,
                     ([row[c] for c in REPORT_COLS] for row in plan.report))
    prefix = write_csv(
        outdir / f"prefix_nama_{stamp}.csv",
        ["baris_csv", "distributor", "prefix", "nama_asli", "nama_bersih", "kode", "hasil"],
        ([line, r.dist_raw.strip(), r.tag, r.nama_raw.strip(), r.nama, r.kode_raw.strip(),
          plan.outcome.get(line, "")] for line, r in plan.rows_by_line.items() if r.tag))
    masuk = write_csv(
        outdir / f"akan_dimasukkan_{stamp}.csv",
        ["baris_csv", "distributor", "nama_asli", "nama_bersih", "kode", "status"],
        ([r.line, r.dist_raw.strip(), r.nama_raw.strip(), r.nama, r.kode or "",
          STATUS_BLACKLIST if r.blacklist else DEFAULT_STATUS] for _, r in plan.inserts))
    return [main, prefix, masuk]


def print_summary(plan: Plan, total_rows: int, dry_run: bool, files, show: int):
    c = Counter(plan.outcome.values())
    print("\n" + "=" * 70)
    print("RINGKASAN SEEDER OUTLET STT" + ("  [DRY-RUN, tidak ada yang ditulis]" if dry_run else ""))
    print("=" * 70)
    print(f"Baris CSV dibaca : {total_rows}")
    for k, label in LABEL.items():
        print(f"  {label:<52} {c.get(k, 0):>7}")
    print(f"  {'Di antara yang dimasukkan: blacklist (nonaktif)':<52} "
          f"{sum(r.blacklist for _, r in plan.inserts):>7}")

    unmatched = Counter(r["distributor"] for r in plan.report if r["jenis"] == "distributor_tidak_ditemukan")
    if unmatched:
        print("\nDistributor tidak terpetakan / tidak ada di DB (lengkapi distributor_map.csv):")
        for name, n in unmatched.most_common():
            print(f"  - {name}  ({n} baris)")

    for k in ATTENTION:
        items = [r for r in plan.report if r["jenis"] == k]
        if not items:
            continue
        print(f"\n{LABEL[k]}: {len(items)} baris (contoh {min(show, len(items))}):")
        for r in items[:show]:
            print(f"  baris {r['baris_csv']:>6} | {r['distributor'][:28]:<28} | {r['kode']:<14} | "
                  f"{r['nama_bersih'][:34]:<34} | {r['keterangan'][:80]}")

    tags = Counter(r.tag for r in plan.rows_by_line.values() if r.tag)
    if tags:
        print("\nPrefix nama yang dihapus:")
        for tag, n in tags.most_common():
            print(f"  {tag:<10} {n} baris")

    print("\nFile laporan:")
    for f in files:
        print(f"  {f}")


def write_manifest(outdir: Path, stamp: str, *, args, started_at, finished_at, csv_sha, counts, inserted) -> Path:
    path = outdir / f"manifest_{stamp}.json"
    data = {
        "seeder": "outlet_stt_seeder",
        "by": args.by,
        "csv": args.csv.name,
        "csv_sha256": csv_sha,
        "dist_map": args.dist_map.name,
        "started_at_utc": started_at.isoformat(),
        "finished_at_utc": finished_at.isoformat(),
        "kode_outlet_pertama": inserted[0]["kode_outlet"] if inserted else None,
        "kode_outlet_terakhir": inserted[-1]["kode_outlet"] if inserted else None,
        "counts": counts,
        "inserted": inserted,
    }
    path.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    return path


# ------------------------------ lapisan database (async) ------------------------------
async def load_db_state(session, dist_map: dict):
    res = await session.execute(select(Distributor.id, Distributor.kode_distributor, Distributor.nama_perusahaan))
    drows = res.all()
    kode_to_id = {kode: did for did, kode, _ in drows}
    id_to_kode = {did: kode for kode, did in kode_to_id.items()}
    kode_to_nama = {kode: nama for _, kode, nama in drows}

    dist_index: dict = {}
    dist_reason: dict = {}
    for key, kode in dist_map.items():
        did = kode_to_id.get(kode)
        dist_index[key] = did
        if did is None:
            dist_reason[key] = f"kode_distributor '{kode}' pada file pemetaan tidak ada di database"

    existing: dict = defaultdict(ExistingDist)
    kode_col = getattr(Outlet, KODE_DIST_ATTR)
    res = await session.execute(select(Outlet.distributor_id, kode_col, Outlet.nama_toko))
    for did, kode, nama in res.all():
        ex = existing[did]
        k = norm_kode(kode or "")
        if k:
            ex.kode.add(k)
            ex.name_coded.add(key_name(nama))
        else:
            ex.name_uncoded.add(key_name(nama))

    return dist_index, dist_reason, existing, id_to_kode, kode_to_nama


def print_dist_table(plan: Plan, rows: list[Row], dist_index: dict, id_to_kode: dict, kode_to_nama: dict):
    csv_rows = Counter(dist_index.get(r.dist_key) for r in rows)
    masuk = Counter(did for did, _ in plan.inserts)
    print("\nRingkasan per distributor tujuan (kode | nama di database | baris CSV | outlet masuk):")
    for did in sorted((d for d in csv_rows if d is not None), key=lambda d: id_to_kode.get(d, "")):
        kode = id_to_kode.get(did, "?")
        print(f"  {kode:<12} {kode_to_nama.get(kode, '?')[:42]:<42} {csv_rows[did]:>6} {masuk.get(did, 0):>7}")


async def update_names(session, plan: Plan, dist_index: dict) -> int:
    """
    --update: samakan nama outlet berkode yang sudah ada dengan CSV.
    Status hanya diubah ke nonaktif jika nama di DB masih memuat label blacklist,
    supaya outlet yang sudah diaktifkan lagi lewat aplikasi tidak dinonaktifkan ulang.
    """
    names: dict = defaultdict(dict)  # (distributor, kode) -> {pembanding: nama}
    for r in plan.rows_by_line.values():
        did = dist_index.get(r.dist_key)
        if did is not None and r.kode and r.nama:
            names[(did, r.kode)][banding(r.nama)] = r.nama

    res = await session.execute(select(Outlet).where(getattr(Outlet, KODE_DIST_ATTR).is_not(None)))
    changed = 0
    for outlet in res.scalars().all():
        found = names.get((outlet.distributor_id, norm_kode(getattr(outlet, KODE_DIST_ATTR))), {})
        if len(found) != 1:  # tidak ada di CSV, atau satu kode punya beberapa nama
            continue
        nama = next(iter(found.values()))
        if outlet.nama_toko == nama[:MAX_NAMA_TOKO]:
            continue
        if is_blacklist(outlet.nama_toko):
            outlet.status = STATUS_BLACKLIST
        if outlet.pemilik_toko == outlet.nama_toko[:MAX_PEMILIK]:
            outlet.pemilik_toko = nama[:MAX_PEMILIK]
        outlet.nama_toko = nama[:MAX_NAMA_TOKO]
        session.add(outlet)
        changed += 1
    return changed


async def insert_outlets(session, plan: Plan, id_to_kode: dict) -> list[dict]:
    # Nomor awal tiap distributor diambil lewat generator aplikasi (sekaligus mengunci
    # baris distributornya), lalu penomoran dilanjutkan di memori.
    next_code: dict = {}
    for did in sorted({d for d, _ in plan.inserts}, key=lambda d: id_to_kode[d]):
        prefix, _, seq = (await generate_kode_outlet(session, did)).rpartition("-")
        next_code[did] = [f"{prefix}-", int(seq)]

    batch, inserted = [], []
    for did, r in plan.inserts:
        prefix, seq = next_code[did]
        if seq >= 10 ** OUTLET_SEQ_WIDTH:
            raise ValueError(f"Nomor urut untuk '{prefix}' sudah penuh.")
        kode_sistem = f"{prefix}{seq:0{OUTLET_SEQ_WIDTH}d}"
        next_code[did][1] = seq + 1
        batch.append(Outlet(**{
            "distributor_id": did,
            "kode_outlet": kode_sistem,
            KODE_DIST_ATTR: r.kode,
            "nama_toko": r.nama[:MAX_NAMA_TOKO],
            "pemilik_toko": r.nama[:MAX_PEMILIK],
            "tipe_toko": DEFAULT_TIPE_TOKO,
            "status": STATUS_BLACKLIST if r.blacklist else DEFAULT_STATUS,
        }))
        inserted.append({
            "kode_outlet": kode_sistem,
            "kode_outlet_distributor": r.kode,
            "distributor": id_to_kode.get(did),
            "nama_toko": r.nama[:MAX_NAMA_TOKO],
            "baris_csv": r.line,
        })
        if len(batch) >= BATCH_SIZE:
            session.add_all(batch)
            await session.flush()
            batch = []
    if batch:
        session.add_all(batch)
        await session.flush()
    return inserted


async def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="Seeder outlet STT untuk FKP")
    ap.add_argument("--csv", required=True, type=Path, help="CSV outlet STT")
    ap.add_argument("--dist-map", required=True, type=Path, help="CSV pemetaan nama_csv -> kode_distributor")
    ap.add_argument("--dry-run", action="store_true", help="hitung dan buat laporan tanpa menulis ke database")
    ap.add_argument("--update", action="store_true", help="timpa nama outlet berkode yang sudah ada")
    ap.add_argument("--by", default=None, help="username pelaksana (dicatat di manifest)")
    ap.add_argument("--skip-name-check", action="store_true",
                    help="lanjut walau nama distributor di database tidak cocok dengan file pemetaan")
    ap.add_argument("--report-dir", type=Path, default=Path("seed_reports"))
    ap.add_argument("--show", type=int, default=10, help="jumlah contoh per kategori di terminal")
    args = ap.parse_args(argv)

    started_at = datetime.now(timezone.utc)
    rows = read_rows(args.csv)
    dist_map, expected = read_dist_map(args.dist_map)
    csv_sha = hashlib.sha256(args.csv.read_bytes()).hexdigest()

    inserted: list[dict] = []
    async with AsyncSessionLocal() as session:
        dist_index, dist_reason, existing, id_to_kode, kode_to_nama = await load_db_state(session, dist_map)

        bad = check_names(expected, kode_to_nama)
        if bad:
            print(f"\n!! {len(bad)} kode distributor di file pemetaan tidak cocok dengan nama di database:")
            for kode, exp, got in bad:
                print(f"   {kode}: pemetaan mengharapkan '{exp}', database berisi '{got}'")
            if not args.dry_run and not args.skip_name_check:
                print("\nSeeder dihentikan, tidak ada yang ditulis. Perbaiki file pemetaan "
                      "(atau --skip-name-check bila memang disengaja).")
                return 2

        plan = build_plan(rows, dist_index, existing, dist_reason)
        try:
            if args.update:
                jumlah = await update_names(session, plan, dist_index)
                print(f"\nNama outlet yang {'akan ' if args.dry_run else ''}diperbarui: {jumlah}")
            if args.dry_run:
                await session.rollback()
            else:
                inserted = await insert_outlets(session, plan, id_to_kode)
                await session.commit()
        except Exception:
            await session.rollback()
            raise
    finished_at = datetime.now(timezone.utc)

    stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    files = write_reports(plan, args.report_dir, stamp)
    if not args.dry_run:
        files.append(write_manifest(
            args.report_dir, stamp, args=args, started_at=started_at, finished_at=finished_at,
            csv_sha=csv_sha, counts=dict(Counter(plan.outcome.values())), inserted=inserted))
    print_summary(plan, len(rows), args.dry_run, files, args.show)
    print_dist_table(plan, rows, dist_index, id_to_kode, kode_to_nama)
    return 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))