import { beforeEach, describe, expect, it, vi } from 'vitest'

const post = vi.fn()
const get = vi.fn()
vi.mock('@/lib/axios', () => ({ default: { post: (...a: unknown[]) => post(...a), get: (...a: unknown[]) => get(...a) } }))

import { denganTtd, fkpApi } from './fkp'
import { signatureAssetsApi } from './signatureAssets'

const TTD = { ttd_asset_id: '11111111-1111-4111-8111-111111111111', password_konfirmasi: 'rahasia' }

beforeEach(() => {
  post.mockReset().mockResolvedValue({ data: { ok: true } })
  get.mockReset().mockResolvedValue({ data: [] })
})

describe('fkpApi: body ttd', () => {
  it('submit tanpa ttd (jalur pcs) TIDAK mengirim body', async () => {
    await fkpApi.submit('f1')
    expect(post).toHaveBeenCalledWith('/fkp/f1/submit', undefined)
  })

  it('submit dengan ttd mengirim kedua field berpasangan', async () => {
    await fkpApi.submit('f1', TTD)
    expect(post).toHaveBeenCalledWith('/fkp/f1/submit', TTD)
    const body = post.mock.calls[0][1]
    expect(body).not.toBe(TTD) // salinan, bukan objek yang sama
  })

  it.each([
    ['apsmReview', '/fkp/f1/apsm-review', { catatan_apsm: 'ok', items: [] }],
    ['adminHoReview', '/fkp/f1/admin-ho-review', { catatan_admin: 'lanjut' }],
  ] as const)('%s menggabungkan ttd ke body lama', async (fn, url, data) => {
    await fkpApi[fn]('f1', data, TTD)
    expect(post).toHaveBeenCalledWith(url, { ...data, ...TTD })
  })

  it.each([
    ['rsmApproveFinal', '/fkp/f1/rsm-approve-final'],
    ['rsmApproveResolusi', '/fkp/f1/rsm-approve-resolusi'],
    ['direkturApprove', '/fkp/f1/direktur-approve'],
  ] as const)('%s: setuju membawa ttd', async (fn, url) => {
    await fkpApi[fn]('f1', { disetujui: true, catatan: 'ok' }, TTD)
    expect(post).toHaveBeenCalledWith(url, { disetujui: true, catatan: 'ok', ...TTD })
  })

  it.each([
    ['rsmApproveFinal'],
    ['rsmApproveResolusi'],
    ['direkturApprove'],
  ] as const)('%s: menolak tanpa ttd TIDAK membawa field ttd/password', async (fn) => {
    await fkpApi[fn]('f1', { disetujui: false, catatan: 'tidak' })
    const body = post.mock.calls[0][1]
    expect(body).toEqual({ disetujui: false, catatan: 'tidak' })
    expect(body).not.toHaveProperty('ttd_asset_id')
    expect(body).not.toHaveProperty('password_konfirmasi')
  })

  it('apsmReview tanpa ttd (APSM pengaju sendiri) body persis seperti sebelumnya', async () => {
    const data = { catatan_apsm: 'saya sendiri', items: [] }
    await fkpApi.apsmReview('f1', data)
    expect(post.mock.calls[0][1]).toEqual(data)
  })

  it('rsm-approve-investigasi tidak punya parameter ttd (tidak menandatangani)', () => {
    expect(fkpApi.rsmApproveInvestigasi.length).toBeLessThanOrEqual(2)
  })

  it('denganTtd tidak memutasi input', () => {
    const data = { a: 1 }
    const hasil = denganTtd(data, TTD)
    expect(data).toEqual({ a: 1 })
    expect(hasil).toEqual({ a: 1, ...TTD })
    expect(denganTtd(data)).toBe(data)
  })
})

describe('signatureAssetsApi', () => {
  it('list: GET /signature-assets/me', async () => {
    get.mockResolvedValue({ data: [{ id: 'a' }] })
    expect(await signatureAssetsApi.list()).toEqual([{ id: 'a' }])
    expect(get).toHaveBeenCalledWith('/signature-assets/me')
  })

  it('create: POST /signature-assets/ dengan payload apa adanya', async () => {
    const payload = { nama_terang: 'Siti', png_base64: 'data:image/png;base64,AAAA', password_konfirmasi: 'x' }
    await signatureAssetsApi.create(payload)
    expect(post).toHaveBeenCalledWith('/signature-assets/', payload)
  })

  it('deactivate: hanya mengirim password_konfirmasi', async () => {
    await signatureAssetsApi.deactivate('abc', 'pw')
    expect(post).toHaveBeenCalledWith('/signature-assets/abc/nonaktifkan', { password_konfirmasi: 'pw' })
  })

  it('previewBlob: GET dengan responseType blob (header Auth lewat interceptor)', async () => {
    const blob = new Blob(['x'])
    get.mockResolvedValue({ data: blob })
    expect(await signatureAssetsApi.previewBlob('abc')).toBe(blob)
    expect(get).toHaveBeenCalledWith('/signature-assets/abc/preview', { responseType: 'blob' })
  })
})
