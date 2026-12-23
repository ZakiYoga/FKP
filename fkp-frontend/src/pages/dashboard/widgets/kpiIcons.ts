import {
  AlertTriangle, BadgeCheck, Banknote, CheckCircle2, ClipboardCheck, Clock, FileEdit, FileText, FlaskConical,
  Gavel, Hourglass, Package, PackageCheck, Percent, Receipt, Send, Star, Store, Truck, Wallet,
  type LucideIcon,
} from 'lucide-react'

/** Ikon per kunci KPI. Kunci yang tidak terdaftar memakai FileText. */
export const KPI_ICON: Record<string, LucideIcon> = {
  fkp_aktif: FileText,
  perlu_revisi: FileEdit,
  draft: FileText,
  selesai_bulan_ini: CheckCircle2,
  outlet_pending: Store,
  cashback_dibayar_bulan_ini: Banknote,
  perlu_tindakan: ClipboardCheck,
  sla_terlambat: AlertTriangle,
  pcs_aktif: Package,
  avg_durasi_pcs: Clock,
  avg_durasi: Hourglass,
  qty_menunggu: Package,
  reject_rate: Percent,
  sample_menunggu_periksa: FlaskConical,
  catatan_paralel_menunggu: FlaskConical,
  bapkp_belum: FileText,
  sample_menunggu_terima: PackageCheck,
  sj_siap_dibuat: Send,
  sj_perjalanan: Truck,
  sj_selesai_bulan_ini: BadgeCheck,
  menunggu_direktur: Gavel,
  rating_rata: Star,
  invoice_menunggu: Receipt,
  transfer_menunggu: Wallet,
  cashback_outstanding: Banknote,
}
