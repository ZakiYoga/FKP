"""
Membaca IP klien dengan aman, termasuk di belakang reverse proxy (nginx).

Masalah yang dipecahkan: tanpa ini `request.client.host` adalah IP proxy, sehingga semua
pengunjung memakai satu bucket rate limit dan satu penyerang bisa mengunci semua orang;
sebaliknya, memercayai X-Forwarded-For dari sembarang klien membiarkan penyerang memalsukan
IP untuk menghindari rate limit.

Aturan:
  - Peer langsung BUKAN proxy tepercaya (settings.TRUSTED_PROXIES) → IP peer; header
    X-Forwarded-For diabaikan sama sekali (tidak bisa dipalsukan).
  - Peer proxy tepercaya → baca X-Forwarded-For dari KANAN, lewati entri yang juga proxy
    tepercaya; entri pertama yang bukan proxy tepercaya adalah IP klien. Entri di kiri
    (yang bisa disuntik klien) tidak pernah dipakai selama ada entri yang lebih kanan.
  - Entri yang bukan IP valid dihentikan: dipakai IP peer (fail-safe).
  - Kompatibel dengan uvicorn --proxy-headers: bila uvicorn sudah menulis ulang
    request.client.host menjadi IP klien, peer itu tidak ada di daftar tepercaya sehingga
    dipakai apa adanya.
"""
import ipaddress
from functools import lru_cache
from typing import Optional

from fastapi import Request

from app.core.config import settings

IP_TIDAK_DIKETAHUI = "unknown"


@lru_cache(maxsize=16)
def _jaringan_tepercaya(daftar: str):
    hasil = []
    for bagian in daftar.split(","):
        bagian = bagian.strip()
        if bagian:
            hasil.append(ipaddress.ip_network(bagian, strict=False))
    return tuple(hasil)


def _ke_ip(teks: str) -> Optional[ipaddress._BaseAddress]:
    try:
        ip = ipaddress.ip_address(teks.strip())
    except ValueError:
        return None
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped is not None:
        return ip.ipv4_mapped          # ::ffff:1.2.3.4 → 1.2.3.4
    return ip


def _tepercaya(ip, jaringan) -> bool:
    return any(ip in n for n in jaringan)


def get_client_ip(request: Request) -> str:
    """IP klien (string ternormalisasi) atau 'unknown' bila peer tidak diketahui."""
    peer = request.client.host if request.client else None
    peer_ip = _ke_ip(peer) if peer else None
    if peer_ip is None:
        return IP_TIDAK_DIKETAHUI

    jaringan = _jaringan_tepercaya(settings.TRUSTED_PROXIES)
    if not jaringan or not _tepercaya(peer_ip, jaringan):
        return str(peer_ip)

    xff = request.headers.get("x-forwarded-for", "")
    entri = [e for e in (x.strip() for x in xff.split(",")) if e]
    for teks in reversed(entri):
        ip = _ke_ip(teks)
        if ip is None:
            return str(peer_ip)        # entri aneh: jangan menebak
        if not _tepercaya(ip, jaringan):
            return str(ip)
    return str(peer_ip)                # semua entri proxy tepercaya / header kosong


def kunci_ip_limiter(ip: str) -> str:
    """
    Bentuk IP untuk kunci rate limit. IPv6 dipetakan ke prefix /64 (pengguna biasa memegang
    seluruh /64, jadi satu alamat saja mudah dilompati). IPv4 apa adanya.
    """
    ip_obj = _ke_ip(ip) if ip != IP_TIDAK_DIKETAHUI else None
    if isinstance(ip_obj, ipaddress.IPv6Address):
        return str(ipaddress.ip_network(f"{ip_obj}/64", strict=False))
    return ip


def get_client_ip_atau_none(request: Request) -> Optional[str]:
    """Untuk kolom audit nullable: None bila peer tidak diketahui."""
    ip = get_client_ip(request)
    return None if ip == IP_TIDAK_DIKETAHUI else ip
