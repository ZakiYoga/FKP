"""
Cleaning CSV outlet STT sebelum masuk ke seeds/outlet_stt_seeder.py.
Output: CSV bersih (format kolom sama dengan sumber), log keputusan, daftar tinjau.
Aturan:
 1. Kode sama + nama mirip (>= THRESH_MERGE) -> satu outlet. Beda kode + nama identik (100%) -> satu outlet.
 2. Tanpa kode, namanya sama dengan outlet berkode di distributor yang sama -> pakai yang berkode.
 3. Nama berakhiran kode (mis. 'TRIMO KBT005'): jika kode itu dipakai outlet lain di distributor yang sama
    -> pakai outlet berkode (nama sama = digabung; nama beda = yang berkode menang, dicatat).
"""
import csv, re, sys, collections, difflib
from pathlib import Path

SRC = sys.argv[1]; OUT = Path(sys.argv[2]); OUT.mkdir(parents=True, exist_ok=True)
DEC = {}
if len(sys.argv) > 3:   # tinjau_manual.csv yang kolom 'keputusan'-nya sudah diisi: gabung | satu | pisah
    for x in csv.DictReader(open(sys.argv[3], encoding='utf-8-sig')):
        if (x.get('keputusan') or '').strip(): DEC[(x['distributor'], x['kode'])] = x['keputusan'].strip().lower()
CROSS_MIN_TOKENS = 3     # lintas kode: gabung hanya jika nama >= 3 kata (nama pendek/nama orang = toko beda)
CROSS_MAX_CODES = 3      # dan nama itu muncul di <= 3 kode
THRESH_MERGE = 0.90      # kemiripan nama utk menggabung dalam 1 kode
PLACEHOLDER_MIN_CLUSTER = 3   # >=3 nama berbeda pada 1 kode = kode bersama (bukan kode outlet)
STRIP_SUFFIX = True      # buang akhiran kode dari nama jika sama dengan kode barisnya

PREFIX = re.compile(r'^\s*\[[A-Z0-9]{2}\.[A-Z0-9]\]\s*')
BL = re.compile(r'\(?\s*(BLACKLIST|BACKLIST|BLACK LIST)\s*\)?', re.I)
SUF = re.compile(r'\s+([A-Z]{2,4}\d{3,5})\s*$', re.I)
TITLE = re.compile(r'[, ]+S\.?\s?(PD|HUT|E|KOM|SOS|H|T)\.?\s*$', re.I)

STOP = {'TOKO','TK','CV','PT','UD','BU','PAK','IBU','HJ','H','CASH','MART','FROZEN','PLASTIK','K','CABANG','SEMBAKO'}
def saran(a, b):
    ta = {t for t in key(a).split() if len(t) >= 3 and t not in STOP}; tb = {t for t in key(b).split() if len(t) >= 3 and t not in STOP}
    return 'gabung' if ta & tb else 'pisah'
def normcode(k): return re.sub(r'\s+', '', (k or '').upper())
def suffix_of(n):
    m = SUF.search(n.strip()); return m.group(1).upper() if m else None
def strip_suffix(n): return SUF.sub('', n.strip())
def basename(n):
    n = PREFIX.sub('', n); n = BL.sub('', n); return re.sub(r'\s+', ' ', n).strip()
def key(n, known_suffix=None):
    n = basename(n).upper()
    s = suffix_of(n)
    if s and (known_suffix is None or s in known_suffix): n = strip_suffix(n)
    n = TITLE.sub('', n)
    n = re.sub(r'[^A-Z0-9 ]', ' ', n)
    return re.sub(r'\s+', ' ', n).strip()
def guard_tokens(k): return {t for t in k.split() if t.isdigit() or len(t) == 1 or t in ('II', 'III', 'IV')}
def similar(a, b, guard=True):
    if a == b: return 1.0
    if guard and guard_tokens(a) != guard_tokens(b): return 0.0          # beda angka / huruf tunggal (2, B, II) = outlet beda
    r = difflib.SequenceMatcher(None, a, b).ratio()
    ta, tb = a.split(), b.split(); s, l = (ta, tb) if len(ta) <= len(tb) else (tb, ta)
    if len(s) >= 2 and all(t in l for t in s): r = max(r, 0.95)  # 'SHIFA SHOP' termuat di 'FAJAR (SHIFA SHOP)'
    return r

src = list(csv.reader(open(SRC, encoding='utf-8-sig'))); data = src[1:]
rows = [dict(line=i + 2, nama=r[0].strip(), kode=normcode(r[1]), kode_raw=r[1].strip(), dist=r[2].strip()) for i, r in enumerate(data)]
byd = collections.defaultdict(list)
for r in rows: byd[r['dist']].append(r)

final, log, review, BLK = [], [], [], []
def L(jenis, dist, kode, nama, ket, lines): log.append(dict(jenis=jenis, distributor=dist, kode=kode, nama=nama, keterangan=ket, baris=lines))

for dist, rs in byd.items():
    codes = {r['kode'] for r in rs if r['kode']}
    for r in rs: r['key'] = key(r['nama'], codes)
    # ---------- kelompokkan per kode ----------
    bycode = collections.defaultdict(list)
    nocode = []
    for r in rs: (bycode[r['kode']] if r['kode'] else nocode).append(r)
    kept_coded = []      # (kode, nama_raw, key, lines)
    for kode, g in bycode.items():
        # cluster nama (union-find sederhana)
        names = collections.OrderedDict()
        for r in g: names.setdefault(r['key'], []).append(r)
        ks = list(names); parent = {k: k for k in ks}
        def f(x):
            while parent[x] != x: parent[x] = parent[parent[x]]; x = parent[x]
            return x
        band = {}
        for i in range(len(ks)):
            for j in range(i + 1, len(ks)):
                s = similar(ks[i], ks[j], guard=False)
                if s >= THRESH_MERGE: parent[f(ks[i])] = f(ks[j]); band[(ks[i], ks[j])] = s
        cl = collections.defaultdict(list)
        for k in ks: cl[f(k)].append(k)
        clusters = [[r for k in c for r in names[k]] for c in cl.values()]
        # nama kanonik per cluster: terbanyak, lalu terpanjang; buang penanda blacklist & akhiran kode
        def canon(c):
            cnt = collections.Counter(basename(r['nama']) for r in c)
            best = sorted(cnt, key=lambda n: (-cnt[n], -len(n)))[0]
            if STRIP_SUFFIX and suffix_of(best) == kode: best = strip_suffix(best)
            return best
        isbl = lambda c: any(BL.search(r['nama']) for r in c)
        if len(clusters) == 1:
            c = clusters[0]
            if len({r['key'] for r in c}) > 1 or len({basename(r['nama']) for r in c}) > 1:
                L('gabung_kode_sama_nama_mirip', dist, kode, canon(c), 'variasi nama digabung: ' + ' | '.join(sorted({r['nama'] for r in c})), ','.join(str(r['line']) for r in c))
            elif len(c) > 1:
                L('duplikat_persis', dist, kode, canon(c), f'{len(c)} baris identik jadi 1', ','.join(str(r['line']) for r in c))
            kept_coded.append(dict(kode=kode, nama=canon(c), key=key(canon(c), codes), lines=[r['line'] for r in c], bl=isbl(c)))
        elif len(clusters) >= PLACEHOLDER_MIN_CLUSTER:
            for c in clusters:
                L('kode_bersama_dikosongkan', dist, kode, canon(c), f'kode dipakai {len(clusters)} nama berbeda -> bukan kode outlet, kode dikosongkan', ','.join(str(r['line']) for r in c))
                kept_coded.append(dict(kode='', nama=canon(c), key=key(canon(c), codes), lines=[r['line'] for r in c], bl=isbl(c)))
        elif DEC.get((dist, kode)) in ('gabung', 'satu'):
            clusters.sort(key=lambda c: (-len(c), c[0]['line']))
            if DEC[(dist, kode)] == 'gabung':
                c = [r for cc in clusters for r in cc]; nm = canon(clusters[0])
                L('keputusan_gabung', dist, kode, nm, 'digabung sesuai keputusan: ' + ' | '.join(canon(x) for x in clusters), ','.join(str(r['line']) for r in c))
            else:
                c = clusters[0]; nm = canon(c)
                L('keputusan_satu', dist, kode, nm, 'hanya satu dipakai sesuai keputusan; dibuang: ' + ' | '.join(canon(x) for x in clusters[1:]), ','.join(str(r['line']) for r in c))
            kept_coded.append(dict(kode=kode, nama=nm, key=key(nm, codes), lines=[r['line'] for r in c], bl=isbl(c)))
        else:
            clusters.sort(key=lambda c: (-len(c), c[0]['line']))
            for n, c in enumerate(clusters):
                kd = kode if n == 0 else ''
                kept_coded.append(dict(kode=kd, nama=canon(c), key=key(canon(c), codes), lines=[r['line'] for r in c], bl=isbl(c)))
            review.append(dict(distributor=dist, kode=kode,
                nama_pegang_kode=canon(clusters[0]), nama_tanpa_kode=' | '.join(canon(c) for c in clusters[1:]),
                baris=' ; '.join(','.join(str(r['line']) for r in c) for c in clusters)))
            L('kode_sama_nama_beda', dist, kode, ' | '.join(canon(c) for c in clusters), f'default: nama terbanyak pegang kode, lainnya tanpa kode', '')
    # ---------- aturan 1 (beda kode, nama identik) ----------
    seen = {}; out_coded = []
    kodes_per_key = collections.defaultdict(set)
    for k in kept_coded:
        if k['kode']: kodes_per_key[k['key']].add(k['kode'])
    for k in kept_coded:
        if (k['kode'] and k['key'] in seen and seen[k['key']]['kode'] and seen[k['key']]['kode'] != k['kode']
                and len(k['key'].split()) >= CROSS_MIN_TOKENS and len(kodes_per_key[k['key']]) <= CROSS_MAX_CODES):
            keep = seen[k['key']]
            L('gabung_beda_kode_nama_sama', dist, keep['kode'], keep['nama'], f"kode {k['kode']} digabung ke {keep['kode']} (nama identik)", ','.join(map(str, keep['lines'] + k['lines'])))
            keep['lines'] += k['lines']; keep.setdefault('alias', []).append(k['kode']); continue
        if k['kode'] and k['key'] in seen and seen[k['key']]['kode'] and seen[k['key']]['kode'] != k['kode']:
            L('nama_sama_kode_beda_tidak_digabung', dist, k['kode'], k['nama'], f"nama sama dengan kode {seen[k['key']]['kode']} tapi nama pendek/umum; dibiarkan terpisah", ','.join(map(str, k['lines'])))
        if k['key'] not in seen or not k['kode']: seen.setdefault(k['key'], k)
        out_coded.append(k)
    by_code = collections.defaultdict(list)
    for k in out_coded:
        if k['kode']: by_code[k['kode']].append(k)
    keyset = {k['key'] for k in out_coded}
    # ---------- aturan 2 & 3 (tanpa kode) ----------
    seen_nc = set()
    for r in nocode:
        s = suffix_of(r['nama']); kk = r['key']
        if s and s in by_code:
            target = by_code[s][0]
            if kk == target['key']: L('aturan3_akhiran_kode_nama_sama', dist, s, target['nama'], f"'{r['nama']}' digabung ke outlet berkode {s}", r['line'])
            else:
                L('aturan3_akhiran_kode_nama_beda', dist, s, target['nama'], f"'{r['nama']}' dibuang, outlet berkode {s} = '{target['nama']}' dipakai", r['line'])
                review.append(dict(distributor=dist, kode=s, nama_pegang_kode=target['nama'], nama_tanpa_kode=r['nama'], baris=r['line'], jenis='aturan3_nama_beda'))
            continue
        if kk in keyset:
            L('aturan2_nama_sama_berkode', dist, '', r['nama'], 'tanpa kode, nama sama dengan outlet berkode -> pakai yang berkode', r['line']); continue
        if kk in seen_nc:
            L('duplikat_tanpa_kode', dist, '', r['nama'], 'nama tanpa kode ganda', r['line']); continue
        seen_nc.add(kk)
        if s: L('akhiran_kode_tidak_dikenal', dist, s, r['nama'], 'akhiran mirip kode tapi tidak ada outlet berkode itu; dimasukkan tanpa kode', r['line'])
        out_coded.append(dict(kode='', nama=r['nama'], key=kk, lines=[r['line']]))
    for k in out_coded:
        final.append((k['nama'], k['kode'], dist))
        if k.get('bl'): BLK.append((dist, k['kode'], k['nama']))

with open(OUT / 'outlet_stt_bersih.csv', 'w', newline='', encoding='utf-8-sig') as f:
    w = csv.writer(f); w.writerow(['NAMA OUTLET', 'KODE OUTLET', 'DISTRIBUTOR', '', ''])
    for n, k, d in final: w.writerow([n, k, d, '', ''])
bl = [(d, k['kode'], k['nama']) for d, rs_ in [(None, None)] for k in []]
with open(OUT / 'log_keputusan_cleaning.csv', 'w', newline='', encoding='utf-8-sig') as f:
    w = csv.DictWriter(f, fieldnames=['jenis', 'distributor', 'kode', 'nama', 'keterangan', 'baris']); w.writeheader(); w.writerows(log)
rv = [dict(keputusan='', saran=saran(x['nama_pegang_kode'], x['nama_tanpa_kode'].split(' | ')[0]), distributor=x['distributor'], kode=x['kode'], nama_pegang_kode=x['nama_pegang_kode'], nama_tanpa_kode=x['nama_tanpa_kode'], baris=x['baris'], jenis=x.get('jenis', 'kode_sama_nama_beda')) for x in review]
with open(OUT / 'tinjau_manual.csv', 'w', newline='', encoding='utf-8-sig') as f:
    w = csv.DictWriter(f, fieldnames=['keputusan', 'saran', 'jenis', 'distributor', 'kode', 'nama_pegang_kode', 'nama_tanpa_kode', 'baris']); w.writeheader(); w.writerows(rv)

with open(OUT / 'outlet_blacklist.csv', 'w', newline='', encoding='utf-8-sig') as f:
    w = csv.writer(f); w.writerow(['distributor', 'kode', 'nama (penanda BLACKLIST dibuang dari nama)']); w.writerows(BLK)
print('outlet bertanda blacklist:', len(BLK))
print('baris sumber', len(rows), '-> outlet bersih', len(final), '| berkode', sum(1 for x in final if x[1]), '| tanpa kode', sum(1 for x in final if not x[1]))
for j, c in sorted(collections.Counter(x['jenis'] for x in log).items()): print(f'  {j:38s}{c:6d}')
print('tinjau manual:', collections.Counter(x['jenis'] for x in rv))
