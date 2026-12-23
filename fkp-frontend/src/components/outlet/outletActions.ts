import type { Outlet } from '@/types'

export type OutletActionType = 'approve' | 'reject' | 'deactivate' | 'activate'

export type PendingOutletAction = { type: OutletActionType; outlet: Outlet }

export const ACTION_CONFIG: Record<
    OutletActionType,
    {
        variant: 'success' | 'danger'
        title: string
        message: (namaToko: string) => string
        confirmLabel: string
    }
> = {
    approve: {
        variant: 'success',
        title: 'Setujui Pendaftaran Outlet',
        message: (nama) =>
            `Setujui pendaftaran toko "${nama}"? Outlet akan aktif dan pemilik dapat login ke aplikasi.`,
        confirmLabel: 'Ya, Setujui',
    },
    reject: {
        variant: 'danger',
        title: 'Tolak Pendaftaran Outlet',
        message: (nama) => `Tolak pendaftaran toko "${nama}"? Pemilik tidak akan bisa login dengan outlet ini.`,
        confirmLabel: 'Ya, Tolak',
    },
    deactivate: {
        variant: 'danger',
        title: 'Nonaktifkan Outlet',
        message: (nama) => `Yakin ingin menonaktifkan toko "${nama}"?`,
        confirmLabel: 'Ya, Nonaktifkan',
    },
    activate: {
        variant: 'success',
        title: 'Aktifkan Outlet',
        message: (nama) => `Aktifkan kembali toko "${nama}"?`,
        confirmLabel: 'Ya, Aktifkan',
    },
}