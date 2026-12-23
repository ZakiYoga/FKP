import { TIPE_TOKO_OPTIONS } from '@/types/outlet'

export const CAN_MANAGE = ['superadmin', 'admin_ho', 'apsm', 'sc_spv', 'distributor']
// Sama dengan permission `outlet_registration.approve` (+ superadmin via bypass)
export const CAN_APPROVE = ['superadmin', 'admin_ho', 'apsm', 'sc_spv', 'distributor']

export const PAGE_SIZE = 12

export const STATUS_SECTIONS = [
    { status: 'pending', title: 'Menunggu Persetujuan' },
    { status: 'aktif', title: 'Outlet Aktif' },
    { status: 'nonaktif', title: 'Nonaktif' },
] as const

export const TIPE_TOKO_SELECT_OPTIONS = TIPE_TOKO_OPTIONS.map((t) => ({
    value: t.value,
    label: t.label,
}))