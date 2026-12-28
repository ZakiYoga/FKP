import { useEffect, type RefObject } from 'react'
import { useBlocker } from 'react-router-dom'
import { ConfirmDialog } from './ConfirmDialog'

interface Props {
    /** true = ada data yang belum disimpan */
    when: boolean
    /** set .current = true sebelum navigate() setelah berhasil simpan */
    bypassRef?: RefObject<boolean>
}

// Catatan: React Router hanya mendukung SATU blocker aktif, jadi pasang satu kali per halaman.
export function UnsavedChangesGuard({ when, bypassRef }: Props) {
    const blocker = useBlocker(
        ({ currentLocation, nextLocation }) =>
            when && !bypassRef?.current && currentLocation.pathname !== nextLocation.pathname,
    )

    // Refresh / tutup tab: browser hanya mengizinkan dialog bawaannya sendiri
    useEffect(() => {
        if (!when) return
        const handler = (e: BeforeUnloadEvent) => {
            if (bypassRef?.current) return
            e.preventDefault()
            e.returnValue = ''
        }
        window.addEventListener('beforeunload', handler)
        return () => window.removeEventListener('beforeunload', handler)
    }, [when, bypassRef])

    return (
        <ConfirmDialog
            isOpen={blocker.state === 'blocked'}
            onClose={() => blocker.reset?.()}
            onConfirm={() => blocker.proceed?.()}
            title="Tinggalkan halaman?"
            message="Perubahan yang belum disimpan akan hilang jika Anda pindah halaman."
            cancelLabel="Tetap di sini"
            confirmLabel="Ya, tinggalkan"
            className="z-10000"
        />
    )
}
