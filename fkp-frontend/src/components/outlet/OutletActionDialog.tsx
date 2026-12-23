import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { ACTION_CONFIG, type PendingOutletAction } from './outletActions'

type Props = {
    action: PendingOutletAction | null
    isPending: boolean
    onClose: () => void
    onConfirm: () => void
}

export function OutletActionDialog({ action, isPending, onClose, onConfirm }: Props) {
    const cfg = action ? ACTION_CONFIG[action.type] : null

    return (
        <ConfirmDialog
            isOpen={!!action}
            onClose={onClose}
            onConfirm={onConfirm}
            icon={false}
            isPending={isPending}
            variant={cfg?.variant ?? 'success'}
            title={cfg?.title ?? ''}
            message={cfg && action ? cfg.message(action.outlet.nama_toko) : ''}
            confirmLabel={cfg?.confirmLabel ?? ''}
        />
    )
}