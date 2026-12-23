import { Loader2 } from 'lucide-react'
import type { ModalTipe } from '../../../pages/fkp/detail/fkpDetailRules'

// Modal yang menandatangani FKP (butuh ttd + password). `rsm_investigasi_ok`, semua aksi
// tolak, dan aksi lain sengaja TIDAK ada di sini: backend tidak membuat ttd untuk itu.
export const MODAL_TTD: ModalTipe[] = [
    'submit', 'apsm_review', 'admin_ho_review', 'rsm_final_ok', 'rsm_resolusi_ok', 'direktur_ok',
]

// Role approver: nama terang boleh di-prefill dari nama akun (akun bersama tidak).
export const ROLE_APPROVER_TTD = ['apsm', 'admin_ho', 'rsm', 'direktur']

// ─── Modal Titles ─────────────────────────────────────────────────────────────
export const MODAL_TITLES: Partial<Record<ModalTipe, string>> = {
    rsm_investigasi_ok: 'Setujui Investigasi',
    rsm_investigasi_tolak: 'Tolak FKP',
    rsm_resolusi_ok: 'Setujui Resolusi → Ke Direktur',
    rsm_resolusi_tolak: 'Tolak FKP',
    rsm_final_ok: 'Setujui Penggantian Barang',
    rsm_final_tolak: 'Tolak FKP',
    direktur_ok: 'Setujui FKP',
    direktur_tolak: 'Tolak FKP',
    revision: 'Minta Revisi / Kembalikan',
    reject: 'Tolak FKP',
    close: 'Tutup FKP',
}

// ─── ModalFooter ──────────────────────────────────────────────────────────────
export function ModalFooter({
    onCancel, onConfirm, isLoading, disabled = false,
    confirmLabel = 'Konfirmasi',
    confirmClassName = 'btn-primary',
}: {
    onCancel: () => void
    onConfirm: () => void
    isLoading: boolean
    disabled?: boolean
    confirmLabel?: string
    confirmClassName?: string
}) {
    return (
        <div className="flex gap-2 justify-end pt-2">
            <button onClick={onCancel} className="btn-outline" disabled={isLoading}>Batal</button>
            <button onClick={onConfirm} className={confirmClassName} disabled={isLoading || disabled}>
                {isLoading
                    ? <><Loader2 className="w-4 h-4 animate-spin" /> Memproses...</>
                    : confirmLabel
                }
            </button>
        </div>
    )
}