import { useState } from 'react'
import {
    useApproveOutlet, useRejectOutlet, useDeactivateOutlet, useActivateOutlet,
} from '@/hooks/useMasterData'
import type { Outlet } from '@/types'
import type { OutletActionType, PendingOutletAction } from '@/components/outlet/outletActions'

export function useOutletActions() {
    const [pending, setPending] = useState<PendingOutletAction | null>(null)

    const approve = useApproveOutlet()
    const reject = useRejectOutlet()
    const deactivate = useDeactivateOutlet()
    const activate = useActivateOutlet()

    const mutators: Record<OutletActionType, typeof approve> = { approve, reject, deactivate, activate }

    const request = (type: OutletActionType, outlet: Outlet) => setPending({ type, outlet })
    const cancel = () => setPending(null)

    const confirm = () => {
        if (!pending) return
        mutators[pending.type].mutate(pending.outlet.id, { onSuccess: cancel })
    }

    return {
        pending,
        request,
        cancel,
        confirm,
        isPending: pending ? mutators[pending.type].isPending : false,
    }
}