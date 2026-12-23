"""
Bangun ulang distributor_map.csv dari daftar distributor yang ada di database.

Dipakai kalau kode distributor di database berubah (mis. seeder distributor diubah mengikuti
kode sistem) sehingga kolom kode_distributor di file pemetaan sudah usang.

Skrip ini TIDAK menyentuh database. Ia hanya membaca dua file CSV:
  1. daftar distributor dari database (hasil ekspor, lihat bawah)
  2. file pemetaan lama

Cara mengekspor daftar distributor (psql):
  psql "$DATABASE_URL" -c "\\copy (SELECT d.kode_distributor, d.nama_perusahaan, a.kode_area, d.created_at
     FROM distributors d JOIN areas a ON a.id = d.area_id ORDER BY d.created_at, d.kode_distributor)
     TO 'distributors_db.csv' CSV HEADER"

Pemakaian:
  python -m seeds.rebuild_dist_map --db distributors_db.csv --map seeds/distributor_map.csv

Aturan pencocokan, per baris pemetaan:
  - Nama yang dicari = kolom nama_distributor_db (kalau kosong: nama_csv).
    Nama dinormalisasi (huruf besar, tanda baca dibuang, awalan PT/CV diabaikan).
  - Kalau kode yang tercatat masih ada di database DAN namanya cocok -> dipertahankan.
  - Kalau tidak: cari distributor dengan nama sama di area yang sama (kolom kode_area).
      * tepat 1 kandidat           -> dipakai
      * lebih dari 1 kandidat      -> dipakai yang TERAKHIR dibuat (keputusan "pilih yang paling akhir"),
                                      dan ditandai untuk ditinjau
      * tidak ada                  -> kode dikosongkan, ditandai
Hasil: file pemetaan baru (default menimpa --map, cadangan .bak dibuat) dan laporan di terminal.
Aman dijalankan berulang.
"""
from __future__ import annotations

import argparse
import csv
import re
import shutil
import sys
import unicodedata
from collections import defaultdict
from pathlib import Path

_WS = re.compile(r"\s+")
OUT_COLS = ["nama_csv", "jumlah_baris", "kode_distributor", "nama_distributor_db", "kode_area",
            "kode_lama", "status", "keterangan"]


def norm(s: str) -> str:
    s = unicodedata.normalize("NFKC", s or "").upper()
    s = _WS.sub(" ", re.sub(r"[.,]", " ", s)).strip()
    return re.sub(r"^(PT|CV)\s+", "", s)


def area_from_code(kode: str) -> str:
    """DIST-A02129 -> A02. Format lama DIST-A2-129 juga dikenali."""
    m = re.match(r"^DIST-A(?:(\d{2})\d{3}|(\d)-\d+)$", kode or "")
    return f"A{int(m.group(1) or m.group(2)):02d}" if m else ""


def normalize_area(kode_area: str) -> str:
    """Nilai lama di file pemetaan (AREA-01) -> A01."""
    m = re.match(r"^(?:AREA-|A)(\d{1,2})$", (kode_area or "").upper())
    return f"A{int(m.group(1)):02d}" if m else kode_area


def read_csv(path: Path) -> list[dict]:
    with open(path, newline="", encoding="utf-8-sig") as f:
        reader = csv.DictReader(f)
        return [{(k or "").strip().lower(): (v or "").strip() for k, v in rec.items()} for rec in reader]


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="Bangun ulang distributor_map.csv dari daftar distributor di database")
    ap.add_argument("--db", required=True, type=Path, help="CSV ekspor distributors (kode_distributor, nama_perusahaan, kode_area, created_at)")
    ap.add_argument("--map", required=True, type=Path, help="file pemetaan lama")
    ap.add_argument("--out", type=Path, default=None, help="file hasil (default: menimpa --map)")
    args = ap.parse_args(argv)
    out_path = args.out or args.map

    dbrows = read_csv(args.db)
    need = {"kode_distributor", "nama_perusahaan"}
    if not dbrows or not need <= set(dbrows[0]):
        raise SystemExit("CSV database harus punya kolom kode_distributor dan nama_perusahaan "
                         "(disarankan juga kode_area dan created_at).")
    by_kode = {r["kode_distributor"]: r for r in dbrows}
    by_name: dict[str, list[dict]] = defaultdict(list)
    for i, r in enumerate(dbrows):
        r["_urut"] = i  # urutan baris ekspor, dipakai kalau created_at tidak ada
        by_name[norm(r["nama_perusahaan"])].append(r)

    def latest(c: dict):
        return (c.get("created_at", ""), c["_urut"], c["kode_distributor"])

    maprows = read_csv(args.map)
    if not maprows or not {"nama_csv", "kode_distributor"} <= set(maprows[0]):
        raise SystemExit("File pemetaan harus punya kolom nama_csv dan kode_distributor.")

    kept, unique, multi, missing = [], [], [], []
    out = []
    for r in maprows:
        cur = r.get("kode_distributor", "")
        exp = r.get("nama_distributor_db") or r["nama_csv"]
        area = normalize_area(r.get("kode_area", "")) or area_from_code(cur)
        kode_lama = r.get("kode_lama") or cur
        note = r.get("keterangan", "")

        if cur and cur in by_kode and norm(by_kode[cur]["nama_perusahaan"]) == norm(exp):
            chosen, how = by_kode[cur], "kept"
        else:
            cands = by_name.get(norm(exp), [])
            if area:
                in_area = [c for c in cands if c.get("kode_area", "") == area]
                if in_area:
                    cands = in_area
            if len(cands) == 1:
                chosen, how = cands[0], "unique"
            elif len(cands) > 1:
                chosen, how = max(cands, key=latest), "multi"
                note = (f"dipilih yang terakhir dibuat dari {len(cands)} kandidat: "
                        + ", ".join(sorted(c["kode_distributor"] for c in cands)))
            else:
                chosen, how = None, "missing"
                note = f"tidak ada distributor bernama '{exp}' di database" + (f" (area {area})" if area else "")

        new = dict(r)
        new["kode_lama"] = kode_lama
        new["kode_area"] = area
        if chosen:
            new["kode_distributor"] = chosen["kode_distributor"]
            new["nama_distributor_db"] = chosen["nama_perusahaan"]
            if not area:
                new["kode_area"] = chosen.get("kode_area", "")
        else:
            new["kode_distributor"] = ""
            new["status"] = "tidak_ditemukan"
        new["keterangan"] = note
        {"kept": kept, "unique": unique, "multi": multi, "missing": missing}[how].append(new)
        out.append(new)

    if out_path == args.map and args.map.exists():
        shutil.copyfile(args.map, args.map.with_suffix(args.map.suffix + ".bak"))
    with open(out_path, "w", newline="", encoding="utf-8-sig") as f:
        w = csv.DictWriter(f, fieldnames=OUT_COLS, extrasaction="ignore")
        w.writeheader()
        w.writerows(out)

    print(f"Baris pemetaan : {len(out)}")
    print(f"  dipertahankan (kode masih ada, nama cocok) : {len(kept)}")
    print(f"  ditemukan lewat nama, 1 kandidat            : {len(unique)}")
    print(f"  ditemukan lewat nama, beberapa kandidat     : {len(multi)}  <- tinjau")
    print(f"  tidak ditemukan                             : {len(missing)}  <- perbaiki")
    for r in multi:
        print(f"    [tinjau] {r['nama_csv']} -> {r['kode_distributor']}  ({r['keterangan']})")
    for r in missing:
        print(f"    [kosong] {r['nama_csv']}  ({r['keterangan']})")

    shared = defaultdict(list)
    for r in out:
        if r["kode_distributor"]:
            shared[r["kode_distributor"]].append(r["nama_csv"])
    dupes = {k: v for k, v in shared.items() if len(v) > 1}
    if dupes:
        print("\nKode yang dipakai beberapa nama CSV (penggabungan, pastikan memang disengaja):")
        for k, v in sorted(dupes.items()):
            print(f"  {k}: {' | '.join(v)}")
    print(f"\nDitulis ke: {out_path}" + (f" (cadangan: {args.map.name}.bak)" if out_path == args.map else ""))
    return 1 if missing else 0


if __name__ == "__main__":
    sys.exit(main())