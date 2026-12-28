import { useState } from 'react'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'

export function useDiscardConfirm(dirty: boolean, onClose: () => void, busy = false) {
    const [asking, setAsking] = useState(false)

    const requestClose = () => {
        if (busy) return
        if (dirty) setAsking(true)
        else onClose()
    }

    const discardDialog = (
        <ConfirmDialog
            isOpen={asking}
            onClose={() => setAsking(false)}
            onConfirm={() => {
                setAsking(false)
                onClose()
            }}
            variant="warning"
            title="Buang Perubahan?"
            message="Isian yang belum disimpan akan hilang."
            confirmLabel="Ya, Buang"
        />
    )

    return { requestClose, discardDialog }
}

export function useHasChanged(value: unknown) {
    const [initial] = useState(() => JSON.stringify(value))
    return JSON.stringify(value) !== initial
}