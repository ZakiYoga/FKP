import type {
  DashboardRole,
  FkpStatusCode,
  JalurCode,
  Tone,
  WidgetSize,
  WidgetType,
} from '@/types/dashboard'

// ── Rute ────────────────────────────────────────────────────────────────────
// SESUAIKAN dengan router aplikasi Anda. Yang dipakai dashboard lama (/fkp,
// /fkp/:id) sudah pasti ada; sisanya adalah tebakan.
export const ROUTES = {
  fkpList: '/fkp',
  fkpDetail: (id: string) => `/fkp/${id}`,
  fkpBaru: '/fkp/baru',
  registrasiOutlet: '/outlet-registrations',
}

// ── Versi penyimpanan layout (naikkan bila struktur WidgetConfig berubah) ───
export const LAYOUT_VERSION = 1

// ── Nada warna (tema gelap) ─────────────────────────────────────────────────
// Kelas Tailwind ditulis literal agar terdeteksi scanner Tailwind v4.
// Latar nada memakai warna tingkat 400 berkanal alfa di atas kartu gray-800;
// teks nada tingkat 300; titik dan seri chart tingkat 400. TONE_HEX = nilai heksa
// tingkat 400 Tailwind v4 (sama dengan kelas `bg-*-400`), diverifikasi di test/contrast.test.ts.
export const TONE_HEX: Record<Tone, string> = {
  teal: '#00d5be',
  indigo: '#7c86ff',
  amber: '#ffb900',
  rose: '#ff637e',
  emerald: '#00d492',
  violet: '#a684ff',
  sky: '#00bcff',
  slate: '#99a1af',
}

export const TONE_CLASS: Record<
  Tone,
  { soft: string; text: string; dot: string; border: string; solid: string }
> = {
  teal: {
    soft: 'bg-teal-400/10',
    text: 'text-teal-800 dark:text-teal-300',
    dot: 'bg-teal-400',
    border: 'border-teal-400/30',
    solid: 'bg-teal-400 text-gray-900',
  },
  indigo: {
    soft: 'bg-indigo-400/10',
    text: 'text-indigo-800 dark:text-indigo-300',
    dot: 'bg-indigo-400',
    border: 'border-indigo-400/30',
    solid: 'bg-indigo-400 text-gray-900',
  },
  amber: {
    soft: 'bg-amber-400/10',
    text: 'text-amber-800 dark:text-amber-300',
    dot: 'bg-amber-400',
    border: 'border-amber-400/30',
    solid: 'bg-amber-400 text-gray-900',
  },
  rose: {
    soft: 'bg-rose-400/10',
    text: 'text-rose-800 dark:text-rose-300',
    dot: 'bg-rose-400',
    border: 'border-rose-400/30',
    solid: 'bg-rose-400 text-gray-900',
  },
  emerald: {
    soft: 'bg-emerald-400/10',
    text: 'text-emerald-800 dark:text-emerald-300',
    dot: 'bg-emerald-400',
    border: 'border-emerald-400/30',
    solid: 'bg-emerald-400 text-gray-900',
  },
  violet: {
    soft: 'bg-violet-400/10',
    text: 'text-violet-800 dark:text-violet-300',
    dot: 'bg-violet-400',
    border: 'border-violet-400/30',
    solid: 'bg-violet-400 text-gray-900',
  },
  sky: {
    soft: 'bg-sky-400/10',
    text: 'text-sky-800 dark:text-sky-300',
    dot: 'bg-sky-400',
    border: 'border-sky-400/30',
    solid: 'bg-sky-400 text-gray-900',
  },
  slate: {
    soft: 'bg-subtle',
    text: 'text-muted',
    dot: 'bg-gray-400',
    border: 'border-line',
    solid: 'bg-gray-400 text-gray-900',
  },
}

/** Palet bawaan chart bila datum tidak membawa warna. */
export const CHART_PALETTE = [
  TONE_HEX.teal,
  TONE_HEX.indigo,
  TONE_HEX.amber,
  TONE_HEX.violet,
  TONE_HEX.sky,
  TONE_HEX.rose,
  TONE_HEX.emerald,
  TONE_HEX.slate,
]

// ── Status FKP ──────────────────────────────────────────────────────────────
export interface StatusMeta {
  /** Label lengkap (sama dengan FkpStatus.LABELS di backend, diringkas). */
  label: string
  /** Label ringkas untuk chip. */
  short: string
  tone: Tone
  /** Siapa yang sedang ditunggu pada status ini. */
  aktor: string
  /**
   * Target SLA (jam) di status ini. USULAN AWAL — belum ada di backend,
   * konfirmasi dengan bisnis. null = tidak ada SLA.
   */
  slaJam: number | null
}

export const STATUS_META: Record<FkpStatusCode, StatusMeta> = {
  draft: { label: 'Draft', short: 'Draft', tone: 'slate', aktor: 'Pembuat FKP', slaJam: null },
  submitted: {
    label: 'Menunggu review APSM',
    short: 'Menunggu APSM',
    tone: 'indigo',
    aktor: 'APSM',
    slaJam: 24,
  },
  apsm_reviewed: {
    label: 'Direview APSM, menunggu Admin HO',
    short: 'Menunggu Admin HO',
    tone: 'indigo',
    aktor: 'Admin HO',
    slaJam: 24,
  },
  rsm_approval_investigasi: {
    label: 'Menunggu persetujuan RSM (investigasi)',
    short: 'Approval RSM',
    tone: 'violet',
    aktor: 'RSM',
    slaJam: 48,
  },
  in_investigation: {
    label: 'Sedang diinvestigasi QC',
    short: 'Investigasi QC',
    tone: 'sky',
    aktor: 'QC',
    slaJam: 120,
  },
  investigated: {
    label: 'Investigasi selesai',
    short: 'Investigasi selesai',
    tone: 'sky',
    aktor: 'Admin HO',
    slaJam: 24,
  },
  rsm_approval_resolusi: {
    label: 'Menunggu persetujuan RSM (resolusi)',
    short: 'Approval RSM',
    tone: 'violet',
    aktor: 'RSM',
    slaJam: 48,
  },
  direktur_approval: {
    label: 'Menunggu persetujuan Direktur',
    short: 'Approval Direktur',
    tone: 'violet',
    aktor: 'Direktur',
    slaJam: 72,
  },
  rsm_approval_final: {
    label: 'Menunggu persetujuan akhir RSM',
    short: 'Approval akhir RSM',
    tone: 'violet',
    aktor: 'RSM',
    slaJam: 48,
  },
  accepted: {
    label: 'Disetujui, menunggu proses resolusi',
    short: 'Disetujui',
    tone: 'teal',
    aktor: 'Admin HO / Finance / Warehouse',
    slaJam: 48,
  },
  in_process: {
    label: 'Sedang diproses (pengiriman / potong tagihan)',
    short: 'Diproses',
    tone: 'teal',
    aktor: 'Warehouse / Finance',
    slaJam: 168,
  },
  need_revision: {
    label: 'Perlu revisi',
    short: 'Perlu revisi',
    tone: 'amber',
    aktor: 'Pembuat FKP',
    slaJam: 72,
  },
  rejected: { label: 'Ditolak', short: 'Ditolak', tone: 'rose', aktor: '-', slaJam: null },
  closed: { label: 'Selesai / ditutup', short: 'Selesai', tone: 'emerald', aktor: '-', slaJam: null },
  pcs_ditangani_apsm: {
    label: 'Pcs, ditangani APSM',
    short: 'Pcs (APSM)',
    tone: 'amber',
    aktor: 'APSM',
    slaJam: 72,
  },
}

export const STATUS_ORDER: FkpStatusCode[] = [
  'draft',
  'need_revision',
  'submitted',
  'pcs_ditangani_apsm',
  'apsm_reviewed',
  'rsm_approval_investigasi',
  'in_investigation',
  'investigated',
  'rsm_approval_resolusi',
  'rsm_approval_final',
  'direktur_approval',
  'accepted',
  'in_process',
  'closed',
  'rejected',
]

export const TERMINAL_STATUS: FkpStatusCode[] = ['closed', 'rejected']

/** Pengelompokan status untuk ringkasan yang mudah dibaca peran non-HO. */
export const STATUS_GROUPS: {
  key: string
  label: string
  tone: Tone
  statuses: FkpStatusCode[]
}[] = [
  { key: 'draft', label: 'Draft', tone: 'slate', statuses: ['draft'] },
  { key: 'revisi', label: 'Perlu revisi', tone: 'amber', statuses: ['need_revision'] },
  {
    key: 'review',
    label: 'Menunggu review',
    tone: 'indigo',
    statuses: ['submitted', 'apsm_reviewed'],
  },
  { key: 'pcs', label: 'Ditangani APSM (pcs)', tone: 'amber', statuses: ['pcs_ditangani_apsm'] },
  {
    key: 'approval',
    label: 'Menunggu approval',
    tone: 'violet',
    statuses: [
      'rsm_approval_investigasi',
      'rsm_approval_final',
      'rsm_approval_resolusi',
      'direktur_approval',
    ],
  },
  {
    key: 'investigasi',
    label: 'Investigasi QC',
    tone: 'sky',
    statuses: ['in_investigation', 'investigated'],
  },
  { key: 'resolusi', label: 'Resolusi berjalan', tone: 'teal', statuses: ['accepted', 'in_process'] },
  { key: 'selesai', label: 'Selesai', tone: 'emerald', statuses: ['closed'] },
  { key: 'ditolak', label: 'Ditolak', tone: 'rose', statuses: ['rejected'] },
]

// ── Jalur ───────────────────────────────────────────────────────────────────
export const JALUR_META: Record<JalurCode | 'belum', { label: string; tone: Tone }> = {
  pcs: { label: 'Pcs (APSM)', tone: 'amber' },
  approval_rsm: { label: 'Approval RSM', tone: 'teal' },
  approval_direktur: { label: 'Approval Direktur', tone: 'violet' },
  belum: { label: 'Belum ditentukan', tone: 'slate' },
}

/** Batas total qty (zak/ball/karton) di backend: di atas ini wajib lewat Direktur. */
export const BATAS_QTY_DIREKTUR = 10

// ── Role ────────────────────────────────────────────────────────────────────
export const ROLE_META: Record<
  DashboardRole,
  { label: string; tagline: string; tone: Tone }
> = {
  outlet: { label: 'Outlet', tagline: 'Keluhan dari toko Anda', tone: 'teal' },
  distributor: { label: 'Distributor', tagline: 'Keluhan dan outlet di bawah distributor Anda', tone: 'indigo' },
  sc_spv: { label: 'SC/SPV', tagline: 'Distributor binaan Anda', tone: 'sky' },
  apsm: { label: 'APSM', tagline: 'Review awal dan penanganan pcs di area Anda', tone: 'amber' },
  admin_ho: { label: 'Admin HO', tagline: 'Penentuan jalur, resolusi, dan penutupan', tone: 'violet' },
  rsm: { label: 'RSM', tagline: 'Approval investigasi, final, dan resolusi', tone: 'indigo' },
  qc: { label: 'QC', tagline: 'Investigasi dan pemeriksaan sample', tone: 'sky' },
  warehouse: { label: 'Warehouse', tagline: 'Penerimaan sample dan surat jalan', tone: 'teal' },
  direktur: { label: 'Direktur', tagline: 'Keputusan FKP qty besar dan ikhtisar', tone: 'violet' },
  finance: { label: 'Finance', tagline: 'Invoice dan transfer potong tagihan', tone: 'emerald' },
}

/** Kode role backend -> role dashboard. superadmin memakai tampilan Admin HO. */
export function resolveDashboardRole(kodeRole: string | null | undefined): DashboardRole | null {
  if (!kodeRole) return null
  const k = kodeRole.toLowerCase()
  if (k === 'superadmin' || k === 'super_admin') return 'admin_ho'
  return k in ROLE_META ? (k as DashboardRole) : null
}

// ── Ukuran widget ───────────────────────────────────────────────────────────
// Grid 12 kolom. Kelas ditulis literal agar terdeteksi Tailwind v4.
// base = ponsel (1 kolom), sm/md = tablet, xl = desktop lebar.
export const SIZE_CLASS: Record<WidgetSize, string> = {
  xs: 'col-span-12 min-[520px]:col-span-6 xl:col-span-3',
  sm: 'col-span-12 md:col-span-6 xl:col-span-4',
  md: 'col-span-12 xl:col-span-6',
  lg: 'col-span-12 xl:col-span-8',
  full: 'col-span-12',
}
export const SIZE_LABEL: Record<WidgetSize, string> = {
  xs: 'Kecil (1/4)',
  sm: 'Sedang (1/3)',
  md: 'Lebar (1/2)',
  lg: 'Besar (2/3)',
  full: 'Penuh',
}
export const SIZE_ORDER: WidgetSize[] = ['xs', 'sm', 'md', 'lg', 'full']

export const DEFAULT_SIZES: Record<WidgetType, WidgetSize[]> = {
  welcome: ['md', 'lg', 'full'],
  stat: ['xs', 'sm'],
  donut: ['xs', 'sm', 'md'],
  bar: ['sm', 'md', 'lg', 'full'],
  trend: ['md', 'lg', 'full'],
  stages: ['md', 'lg', 'full'],
  queue: ['md', 'lg', 'full'],
  ranking: ['sm', 'md', 'lg'],
  aging: ['sm', 'md'],
  recent: ['md', 'lg', 'full'],
  rating: ['sm', 'md'],
  clock: ['xs', 'sm', 'md'],
  calendar: ['sm', 'md', 'lg'],
}
