import type { FkpStatusKey } from '@/types'

// Satu sumber kebenaran untuk Lab QC. Harus sinkron dengan backend
// (investigasi_qc_service.STATUS_QC_BOLEH_ISI, ROLES_EDIT_INVESTIGASI, ROLES_LIHAT_INVESTIGASI).
// Backend tetap otoritas; daftar ini hanya untuk menampilkan atau menyembunyikan UI.

/** Status FKP yang boleh diisi data investigasinya. */
export const LAB_QC_STATUSES: FkpStatusKey[] = [
  'in_investigation',
  'investigated',
  'rsm_approval_final',
  'accepted',
  'in_process',
]

/** Role yang boleh mengubah data investigasi. */
export const LAB_QC_EDIT_ROLES: string[] = ['qc', 'superadmin']

/** Role yang boleh membuka Lab QC (selain edit, sisanya baca saja). */
export const LAB_QC_VIEW_ROLES: string[] = ['qc', 'admin_ho', 'rsm', 'direktur', 'superadmin']

/** Satuan untuk kiriman dan produksi (cermin JenisKemasan di backend). */
export const SATUAN_KIRIMAN: string[] = ['zak', 'ball', 'karton', 'pcs']

/** Satuan stok saat ini: hanya zak atau ball. */
// export const SATUAN_STOK: string[] = ['zak', 'ball']

/** Satuan ketikan stok; disimpan dalam ton. */
export const UNIT_STOK = [
  { value: 'ton', label: 'Ton' },
  { value: 'kg', label: 'Kg' },
]