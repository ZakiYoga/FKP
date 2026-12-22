"""normalisasi_png dan validasi_nama_terang (murni, tanpa DB)."""
import base64
from io import BytesIO

import pytest
from fastapi import HTTPException
from PIL import Image

from app.services import signature_asset_service as svc
from tests.conftest import b64, gambar_ttd, png_bytes


def tolak(arg, pesan=None):
    with pytest.raises(HTTPException) as e:
        svc.normalisasi_png(arg)
    assert e.value.status_code == 400
    if pesan:
        assert pesan in e.value.detail
    return e.value


def buka(data: bytes) -> Image.Image:
    return Image.open(BytesIO(data))


# ─── Penolakan ───────────────────────────────────────────────────────────────

def test_tolak_non_png_jpeg():
    buf = BytesIO()
    gambar_ttd(transparan=False).save(buf, format="JPEG")
    tolak(b64(buf.getvalue()), "Gambar ttd tidak valid")


def test_tolak_non_png_teks_dan_base64_rusak():
    tolak(base64.b64encode(b"bukan gambar").decode(), "Gambar ttd tidak valid")
    tolak("%%%bukan-base64%%%", "Gambar ttd tidak valid")
    tolak("", "Gambar ttd tidak valid")


def test_tolak_data_url_selain_png():
    tolak("data:image/jpeg;base64," + b64(png_bytes(gambar_ttd())), "Gambar ttd tidak valid")


def test_tolak_png_terpotong():
    data = png_bytes(gambar_ttd())
    tolak(b64(data[: len(data) // 2]), "Gambar ttd tidak valid")


def test_tolak_kanvas_kosong_transparan():
    kosong = Image.new("RGBA", (300, 120), (0, 0, 0, 0))
    tolak(b64(png_bytes(kosong)), "kosong")


def test_tolak_kanvas_kosong_putih_opaque():
    putih = Image.new("RGB", (300, 120), (255, 255, 255))
    tolak(b64(png_bytes(putih)), "kosong")


def test_tolak_coretan_terlalu_sedikit_dari_total_piksel():
    # 250 piksel tinta di kanvas 2000x1000 (2 juta px): >=200 px tapi < 0,2% (4000 px)
    img = Image.new("RGBA", (2000, 1000), (0, 0, 0, 0))
    for x in range(250):
        img.putpixel((x, 10), (0, 0, 0, 255))
    tolak(b64(png_bytes(img)), "kosong")


def test_tolak_coretan_di_bawah_200_piksel():
    img = Image.new("RGBA", (60, 25), (0, 0, 0, 0))  # kecil: 0,2% = 3 px, tapi tetap butuh >= 200
    for x in range(60):
        img.putpixel((x, 5), (0, 0, 0, 255))  # 60 px
    tolak(b64(png_bytes(img)), "kosong")


def test_tolak_string_base64_terlalu_panjang_sebelum_decode(monkeypatch):
    def jangan_decode(*_a, **_k):
        raise AssertionError("base64 tidak boleh di-decode bila string terlalu panjang")

    monkeypatch.setattr(svc.base64, "b64decode", jangan_decode)
    panjang = "A" * (svc.MAX_BASE64_CHARS + 1)
    e = tolak(panjang)
    assert "200 KB" in e.detail


def test_batas_panjang_dihitung_setelah_prefix_data_url_dibuang(monkeypatch):
    # Panjang persis di batas + prefix: tidak boleh ditolak karena prefix.
    sampel = b64(png_bytes(gambar_ttd()))
    assert len(sampel) < svc.MAX_BASE64_CHARS
    assert svc.normalisasi_png("data:image/png;base64," + sampel)


@pytest.mark.parametrize("w,h", [(2001, 100), (100, 2001)])
def test_tolak_dimensi_melebihi_maks(w, h):
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    img.paste((0, 0, 0, 255), (10, 10, 400, 60))
    data = png_bytes(img)
    assert len(data) < svc.MAX_UPLOAD_BYTES  # lolos ukuran file, gagal di dimensi
    tolak(b64(data), "Dimensi")


@pytest.mark.parametrize("w,h", [(49, 100), (100, 19)])
def test_tolak_dimensi_di_bawah_minimum(w, h):
    img = Image.new("RGBA", (w, h), (0, 0, 0, 255))
    tolak(b64(png_bytes(img)), "Dimensi")


def test_tolak_total_piksel_di_atas_batas(monkeypatch):
    # Dengan batas dimensi 2000x2000 total piksel maks = 4_000_000 persis, jadi batas total
    # diuji dengan menurunkannya: 1500x1000 = 1,5 juta > 1 juta.
    monkeypatch.setattr(svc, "MAX_TOTAL_PIXELS", 1_000_000)
    img = Image.new("RGBA", (1500, 1000), (0, 0, 0, 0))
    img.paste((0, 0, 0, 255), (50, 50, 900, 300))
    data = png_bytes(img)
    assert len(data) < svc.MAX_UPLOAD_BYTES
    tolak(b64(data), "total piksel")


def test_png_kosong_raksasa_ditolak_dari_header_tanpa_decode_penuh(monkeypatch):
    """PNG 'kosong' 2000x2000 kecil di jaringan tapi besar di memori: batas dimensi/piksel
    diperiksa dari header sebelum load()/convert()."""
    img = Image.new("RGBA", (2000, 2000), (0, 0, 0, 0))
    data = png_bytes(img)
    assert len(data) < 20 * 1024  # sangat kecil

    # Dimensi/piksel LOLOS (2000x2000 = 4 juta), jadi sampai tahap kanvas kosong.
    # Untuk membuktikan penolakan terjadi SEBELUM decode, perkecil batas dan awasi load().
    monkeypatch.setattr(svc, "MAX_TOTAL_PIXELS", 1_000_000)
    dipanggil = []
    asli_load = Image.Image.load
    monkeypatch.setattr(Image.Image, "load", lambda self, *a, **k: dipanggil.append(1) or asli_load(self, *a, **k))
    tolak(b64(data), "total piksel")
    assert dipanggil == [], "load() tidak boleh dipanggil sebelum batas dimensi/piksel lolos"


def test_png_2000x2000_terbesar_yang_diizinkan_diterima():
    img = Image.new("RGBA", (2000, 2000), (0, 0, 0, 0))
    img.paste((0, 0, 0, 255), (100, 100, 1500, 400))
    hasil = svc.normalisasi_png(b64(png_bytes(img)))
    assert buka(hasil).width == svc.OUTPUT_MAX_WIDTH


# ─── Keluaran ────────────────────────────────────────────────────────────────

def test_keluaran_png_rgba_valid():
    hasil = svc.normalisasi_png(b64(png_bytes(gambar_ttd())))
    img = buka(hasil)
    assert hasil.startswith(b"\x89PNG\r\n\x1a\n")
    assert img.format == "PNG" and img.mode == "RGBA"
    assert getattr(img, "n_frames", 1) == 1


def test_keluaran_tanpa_metadata():
    src = gambar_ttd()
    from PIL.PngImagePlugin import PngInfo
    info = PngInfo()
    info.add_text("Author", "Rahasia Pembuat")
    info.add_text("Comment", "GPS=-6.2,106.8")
    data = png_bytes(src, pnginfo=info, dpi=(300, 300))
    assert b"Rahasia Pembuat" in data  # prasyarat: input memang membawa metadata

    hasil = svc.normalisasi_png(b64(data))
    assert b"Rahasia Pembuat" not in hasil and b"GPS" not in hasil
    img = buka(hasil)
    assert set(img.info) <= {"dpi", "gamma"} or not img.info  # tidak ada teks/komentar
    assert not any(k in img.info for k in ("Author", "Comment", "icc_profile", "exif"))
    # Tidak ada chunk teks sama sekali
    for chunk in (b"tEXt", b"zTXt", b"iTXt", b"eXIf", b"iCCP"):
        assert chunk not in hasil


def test_keluaran_membuang_frame_tambahan_apng():
    f1 = gambar_ttd()
    f2 = Image.new("RGBA", f1.size, (255, 0, 0, 255))
    buf = BytesIO()
    f1.save(buf, format="PNG", save_all=True, append_images=[f2], duration=100, loop=0)
    data = buf.getvalue()
    assert buka(data).n_frames == 2  # prasyarat: input APNG
    hasil = svc.normalisasi_png(b64(data))
    assert getattr(buka(hasil), "n_frames", 1) == 1
    assert b"acTL" not in hasil and b"fcTL" not in hasil


def test_png_opaque_berlatar_putih_menjadi_transparan():
    opaque = gambar_ttd(transparan=False)  # RGB, latar putih, tinta hitam
    assert opaque.mode == "RGB"
    img = buka(svc.normalisasi_png(b64(png_bytes(opaque)))).convert("RGBA")
    assert img.getpixel((2, 2))[3] == 0        # latar putih -> transparan
    alphas = [img.getpixel((x, 60))[3] for x in range(img.width)]
    assert max(alphas) == 255                  # tinta tetap pekat
    ink = [p for p in img.getdata() if p[3] > 200]
    assert ink and all(p[0] < 40 and p[1] < 40 and p[2] < 40 for p in ink)  # tinta tetap gelap


def test_png_rgba_transparan_dipertahankan():
    img = buka(svc.normalisasi_png(b64(png_bytes(gambar_ttd())))).convert("RGBA")
    assert img.getpixel((2, 2))[3] == 0


def test_downscale_ke_lebar_maks_600_proporsional():
    besar = gambar_ttd(1200, 400)
    img = buka(svc.normalisasi_png(b64(png_bytes(besar))))
    assert img.width == 600 and img.height == 200


def test_tidak_diperbesar_bila_lebar_di_bawah_600():
    img = buka(svc.normalisasi_png(b64(png_bytes(gambar_ttd(300, 120)))))
    assert img.size == (300, 120)


def test_data_url_dan_base64_mentah_sama_sama_diterima():
    data = png_bytes(gambar_ttd())
    mentah = svc.normalisasi_png(b64(data))
    url = svc.normalisasi_png(b64(data, data_url=True))
    assert mentah == url


def test_spasi_di_ujung_string_diabaikan():
    data = png_bytes(gambar_ttd())
    assert svc.normalisasi_png("  " + b64(data) + "\n")


# ─── validasi_nama_terang ────────────────────────────────────────────────────

def test_nama_terlalu_pendek():
    with pytest.raises(HTTPException) as e:
        svc.validasi_nama_terang("Al")
    assert e.value.status_code == 400 and "minimal 3" in e.value.detail


def test_panjang_nama_dihitung_setelah_dirapikan():
    assert svc.validasi_nama_terang("  A    B  ") == "A B"  # 3 karakter setelah dirapikan: lolos
    with pytest.raises(HTTPException):
        svc.validasi_nama_terang("   A   ")  # 1 karakter setelah dirapikan


def test_nama_terlalu_panjang():
    with pytest.raises(HTTPException) as e:
        svc.validasi_nama_terang("A" * 101)
    assert e.value.status_code == 400 and "maksimal 100" in e.value.detail
    assert svc.validasi_nama_terang("A" * 100) == "A" * 100


@pytest.mark.parametrize("nama", ["Budi\x00Santoso", "Budi\nSantoso", "Budi\tSantoso",
                                  "Budi\u202eSantoso", "Budi\u200bSantoso", "Budi\x7fSantoso"])
def test_nama_dengan_karakter_kontrol_ditolak(nama):
    with pytest.raises(HTTPException) as e:
        svc.validasi_nama_terang(nama)
    assert e.value.status_code == 400 and "karakter kontrol" in e.value.detail


def test_spasi_ganda_dirapikan_dan_strip():
    assert svc.validasi_nama_terang("  Budi   Santoso  ") == "Budi Santoso"
    assert svc.validasi_nama_terang("Budi\u00a0\u00a0Santoso") == "Budi Santoso"  # NBSP = spasi


def test_nfc_diterapkan():
    nfd = "Jose\u0301 Pe\u0301rez"      # e + combining acute (NFD)
    nfc = "Jos\u00e9 P\u00e9rez"
    assert nfd != nfc
    assert svc.validasi_nama_terang(nfd) == nfc
