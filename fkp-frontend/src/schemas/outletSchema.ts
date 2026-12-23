import { z } from 'zod'
import type { Outlet } from '@/types'

// Koordinat diisi sebagai string (input menghasilkan string),
// dikonversi ke number | null saat submit. String kosong = tidak diisi.
const coordField = (min: number, max: number, label: string) =>
    z
        .string()
        .optional()
        .refine(
            (v) => {
                if (v == null || v.trim() === '') return true
                const n = Number(v)
                return !Number.isNaN(n) && n >= min && n <= max
            },
            `${label} harus berupa angka antara ${min} dan ${max}`,
        )

export const outletSchema = z.object({
    distributor_id: z.string().min(1, 'Distributor wajib dipilih'),
    nama_toko: z.string().min(1, 'Nama toko wajib diisi'),
    pemilik_toko: z.string().min(1, 'Pemilik toko wajib diisi'),
    tipe_toko: z.string().min(1, 'Tipe toko wajib dipilih'),
    pic_user_id: z.string().optional(),
    no_hp: z.string().optional(),
    email: z.string().email('Format email tidak valid').optional().or(z.literal('')),
    alamat_lengkap: z.string().trim().min(1, 'Alamat lengkap wajib diisi'),
    kelurahan_id: z.number().nullable().optional(),
    kode_pos: z.string().regex(/^\d*$/, 'Kode pos harus berupa angka').max(10, 'Maks. 10 digit').optional(),
    latitude: coordField(-90, 90, 'Latitude'),
    longitude: coordField(-180, 180, 'Longitude'),
})

export type OutletFormValues = z.infer<typeof outletSchema>

export const OUTLET_DEFAULT_VALUES: OutletFormValues = {
    distributor_id: '',
    nama_toko: '',
    pemilik_toko: '',
    tipe_toko: '',
    pic_user_id: '',
    no_hp: '',
    email: '',
    alamat_lengkap: '',
    kelurahan_id: null,
    kode_pos: '',
    latitude: '',
    longitude: '',
}

/** Outlet dari API → nilai awal form (mode edit). */
export const toOutletFormValues = (o: Outlet): OutletFormValues => ({
    distributor_id: o.distributor_id,
    nama_toko: o.nama_toko,
    pemilik_toko: o.pemilik_toko,
    tipe_toko: o.tipe_toko,
    pic_user_id: o.pic_user_id ?? '',
    no_hp: o.no_hp ?? '',
    email: o.email ?? '',
    alamat_lengkap: o.alamat_lengkap ?? '',
    kelurahan_id: o.kelurahan_id ?? null,
    kode_pos: o.kode_pos ?? '',
    latitude: o.latitude != null ? String(o.latitude) : '',
    longitude: o.longitude != null ? String(o.longitude) : '',
})

export const toCoord = (v?: string): number | null =>
    v == null || v.trim() === '' ? null : Number(v)

/** Nilai form → payload API. distributor_id & kode_outlet hanya dipakai saat create. */
export const toOutletPayload = (data: OutletFormValues, opts: { includePic: boolean }) => {
    const { distributor_id, pic_user_id, ...rest } = data
    const common = {
        ...rest,
        no_hp: rest.no_hp || '',
        email: rest.email?.trim() || null,
        alamat_lengkap: rest.alamat_lengkap || '',
        kelurahan_id: rest.kelurahan_id ?? null,
        kode_pos: rest.kode_pos?.trim() || null,
        latitude: toCoord(rest.latitude),
        longitude: toCoord(rest.longitude),
        // hanya dikirim bila user boleh assign dan ada isinya
        ...(opts.includePic && pic_user_id ? { pic_user_id } : {}),
    }
    return { distributor_id, common }
}