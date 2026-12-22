"""get_client_ip / kunci_ip_limiter / validasi setting TRUSTED_PROXIES (tanpa DB)."""
import pytest
from pydantic import ValidationError
from starlette.requests import Request

from app.core import client_ip as cip
from app.core.config import settings
from tests.test_signature_config import buat


def req(peer, xff=None, **header_lain):
    headers = []
    if xff is not None:
        headers.append((b"x-forwarded-for", xff.encode()))
    headers += [(k.replace("_", "-").encode(), v.encode()) for k, v in header_lain.items()]
    return Request({"type": "http", "headers": headers, "client": (peer, 5555) if peer else None})


@pytest.fixture
def proxy(monkeypatch):
    def atur(daftar):
        monkeypatch.setattr(settings, "TRUSTED_PROXIES", daftar)
    return atur


def test_tanpa_trusted_proxies_memakai_ip_peer_dan_mengabaikan_xff(proxy):
    proxy("")
    assert cip.get_client_ip(req("198.51.100.7", "1.1.1.1, 2.2.2.2")) == "198.51.100.7"


def test_peer_tidak_tepercaya_tidak_bisa_memalsukan_ip_lewat_xff(proxy):
    proxy("127.0.0.1/32")
    assert cip.get_client_ip(req("198.51.100.7", "1.1.1.1")) == "198.51.100.7"      # peer BUKAN proxy


def test_peer_tepercaya_membaca_xff(proxy):
    proxy("127.0.0.1/32")
    assert cip.get_client_ip(req("127.0.0.1", "203.0.113.5")) == "203.0.113.5"


def test_xff_dibaca_dari_kanan_melewati_proxy_tepercaya_dan_mengabaikan_entri_palsu_di_kiri(proxy):
    proxy("127.0.0.1/32, 172.18.0.0/16")
    # klien menyuntik "6.6.6.6"; nginx menambahkan IP klien asli; proxy kedua menambahkan IP internal
    assert cip.get_client_ip(req("127.0.0.1", "6.6.6.6, 203.0.113.5, 172.18.0.5")) == "203.0.113.5"


def test_peer_tepercaya_tanpa_xff_atau_semua_entri_proxy_memakai_peer(proxy):
    proxy("127.0.0.1/32,172.18.0.0/16")
    assert cip.get_client_ip(req("127.0.0.1")) == "127.0.0.1"
    assert cip.get_client_ip(req("127.0.0.1", "172.18.0.9, 172.18.0.8")) == "127.0.0.1"
    assert cip.get_client_ip(req("127.0.0.1", "  ,, ")) == "127.0.0.1"


def test_entri_xff_tidak_valid_memakai_peer_fail_safe(proxy):
    proxy("127.0.0.1/32")
    assert cip.get_client_ip(req("127.0.0.1", "bukan-ip")) == "127.0.0.1"
    assert cip.get_client_ip(req("127.0.0.1", "203.0.113.5, sampah")) == "127.0.0.1"    # entri kanan aneh: jangan menebak
    assert cip.get_client_ip(req("127.0.0.1", "sampah, 203.0.113.5")) == "203.0.113.5"  # kanan valid dipakai


def test_ipv6_dinormalisasi_dan_ipv4_mapped_menjadi_ipv4(proxy):
    proxy("::1/128,127.0.0.1/32")
    assert cip.get_client_ip(req("::1", "2001:0DB8:0:0:0:0:0:1234")) == "2001:db8::1234"
    assert cip.get_client_ip(req("127.0.0.1", "::ffff:203.0.113.5")) == "203.0.113.5"


def test_peer_tidak_diketahui(proxy):
    proxy("127.0.0.1/32")
    assert cip.get_client_ip(req(None)) == "unknown"
    assert cip.get_client_ip_atau_none(req(None)) is None
    assert cip.get_client_ip_atau_none(req("203.0.113.1")) == "203.0.113.1"
    assert cip.get_client_ip(req("bukan-ip")) == "unknown"


def test_kunci_ip_limiter_ipv6_per_64_ipv4_apa_adanya():
    assert cip.kunci_ip_limiter("203.0.113.5") == "203.0.113.5"
    a, b = cip.kunci_ip_limiter("2001:db8:1:2::1"), cip.kunci_ip_limiter("2001:db8:1:2:ffff::9")
    assert a == b == "2001:db8:1:2::/64"
    assert cip.kunci_ip_limiter("2001:db8:1:3::1") != a                       # /64 lain
    assert cip.kunci_ip_limiter("unknown") == "unknown"
    assert len("verify:" + cip.kunci_ip_limiter("2001:db8:ffff:ffff::1")) <= 100   # muat di kolom key


def test_pengaturan_trusted_proxies_tidak_valid_gagal_start(tmp_path):
    with pytest.raises(ValidationError, match="TRUSTED_PROXIES"):
        buat(DEBUG=True, TRUSTED_PROXIES="127.0.0.1/32, bukan-cidr", SIGNATURE_DIR=str(tmp_path / "s"),
             UPLOAD_DIR=str(tmp_path / "u"))
    ok = buat(DEBUG=True, TRUSTED_PROXIES="127.0.0.1/32, 172.18.0.0/16 ,::1", SIGNATURE_DIR=str(tmp_path / "s"),
              UPLOAD_DIR=str(tmp_path / "u"))
    assert "172.18.0.0/16" in ok.TRUSTED_PROXIES


def test_url_verifikasi_default_dan_override(tmp_path):
    dasar = dict(DEBUG=True, SIGNATURE_DIR=str(tmp_path / "s"), UPLOAD_DIR=str(tmp_path / "u"))
    assert buat(FRONTEND_BASE_URL="https://fkp.example.com/", **dasar).VERIFIKASI_BASE_URL == \
        "https://fkp.example.com/api/public/verifikasi"
    assert buat(VERIFIKASI_BASE_URL=" https://v.example.com/cek/ ", **dasar).VERIFIKASI_BASE_URL == \
        "https://v.example.com/cek"


def test_startup_memberi_peringatan_bila_trusted_proxies_kosong_di_luar_debug():
    import inspect
    import app.main as main
    sumber = inspect.getsource(main.lifespan)
    assert "TRUSTED_PROXIES" in sumber and "warning" in sumber
