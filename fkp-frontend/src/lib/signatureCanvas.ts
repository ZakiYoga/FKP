// Fungsi murni untuk SignaturePad (dites tanpa DOM). Server tetap otoritatif untuk
// validasi gambar (kanvas kosong, ukuran, dimensi); ini hanya UX di sisi klien.

/** Ukuran logis kanvas; piksel nyata = logis × SKALA_PIKSEL (maks backend 2000×2000). */
export const KANVAS_LEBAR = 600
export const KANVAS_TINGGI = 200
export const SKALA_PIKSEL = 2

/** Total panjang goresan minimum (piksel logis) agar dianggap tanda tangan, bukan sentuhan tak sengaja. */
export const MIN_PANJANG_GORESAN = 60

/** Batas backend untuk file PNG (200 KB). */
export const MAKS_BYTES_PNG = 200 * 1024

export interface Titik {
  x: number
  y: number
}

export function jarak(a: Titik, b: Titik): number {
  return Math.hypot(b.x - a.x, b.y - a.y)
}

export function tambahPanjang(total: number, a: Titik | null, b: Titik): number {
  return a ? total + jarak(a, b) : total
}

export function goresanCukup(totalPanjang: number): boolean {
  return totalPanjang >= MIN_PANJANG_GORESAN
}

/** Perkiraan ukuran byte dari data URL base64 (tanpa decode). */
export function perkiraanBytesDataUrl(dataUrl: string): number {
  const koma = dataUrl.indexOf(',')
  const b64 = koma >= 0 ? dataUrl.slice(koma + 1) : dataUrl
  const pad = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0
  return Math.max(0, Math.floor((b64.length * 3) / 4) - pad)
}

export function dataUrlMuatDiBatas(dataUrl: string): boolean {
  return perkiraanBytesDataUrl(dataUrl) <= MAKS_BYTES_PNG
}

/**
 * Konversi koordinat pointer (layar) ke koordinat kanvas logis, memperhitungkan kanvas yang
 * diskalakan CSS (lebar tampil ≠ lebar logis).
 */
export function keKoordinatKanvas(
  clientX: number,
  clientY: number,
  rect: { left: number; top: number; width: number; height: number },
): Titik {
  const skalaX = rect.width > 0 ? KANVAS_LEBAR / rect.width : 1
  const skalaY = rect.height > 0 ? KANVAS_TINGGI / rect.height : 1
  return { x: (clientX - rect.left) * skalaX, y: (clientY - rect.top) * skalaY }
}

// Sama dengan backend: tolak SEMUA karakter kategori Unicode "C" (kontrol, format/zero-width,
// arah teks, tak terpakai). NBSP dan spasi lain (kategori Z) bukan kontrol.
export const NAMA_TERANG_POLA_KONTROL = /\p{C}/u

/** Validasi nama terang di sisi klien (cermin ringkas backend; server tetap menentukan). */
export function validasiNamaTerang(nama: string, min = 3, maks = 100): string | null {
  const rapi = nama.normalize('NFC').split(/\s+/).filter(Boolean).join(' ')
  if (NAMA_TERANG_POLA_KONTROL.test(nama)) return 'Nama terang tidak boleh mengandung karakter kontrol.'
  if (rapi.length < min) return `Nama terang minimal ${min} karakter.`
  if (rapi.length > maks) return `Nama terang maksimal ${maks} karakter.`
  return null
}
