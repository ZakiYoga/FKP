import { MapPin, Truck, Pencil, Power, PowerOff, CheckCircle2, XCircle } from 'lucide-react'
import { EntityCard, EntityCardIconButton } from '@/components/ui/EntityCard'
import { getTipeTokoLabel } from '@/types/outlet'
import type { Outlet } from '@/types'
import { OutletStatusBadge } from './OutletStatusBadge'
import type { OutletActionType } from './outletActions'

type Props = {
    outlet: Outlet
    distributorName?: string
    canManage: boolean
    canApprove: boolean
    isAdmin: boolean
    onEdit: (outlet: Outlet) => void
    onAction: (type: OutletActionType, outlet: Outlet) => void
}

export function OutletCard({
    outlet: o, distributorName, canManage, canApprove, isAdmin, onEdit, onAction,
}: Props) {
    return (
        <EntityCard
            code={o.kode_outlet}
            // badge={<OutletStatusBadge status={o.status} />}
            title={<>{o.nama_toko}&nbsp; ({getTipeTokoLabel(o.tipe_toko)})</>}
            subtitle={o.pemilik_toko}
            meta={[
                { icon: MapPin, text: o.alamat_lengkap || '-', clamp: true },
                distributorName && { icon: Truck, text: distributorName, clamp: true },
            ]}
            actions={
                canManage && (
                    <>
                        {o.status === 'pending' && canApprove && (
                            <div className="flex gap-2">
                                <button
                                    onClick={() => onAction('approve', o)}
                                    className="btn-ghost border bg-green-600 hover:bg-green-700 text-white btn-sm flex-1"
                                >
                                    <CheckCircle2 className="w-3.5 h-3.5" /> Setujui
                                </button>
                                <button
                                    onClick={() => onAction('reject', o)}
                                    className="btn-outline btn-sm flex-1 text-red-600 border-red-300 dark:border-red-600 hover:text-red-400 hover:bg-red-100 dark:hover:bg-red-800"
                                >
                                    <XCircle className="w-3.5 h-3.5" /> Tolak
                                </button>
                            </div>
                        )}
                        <div className="flex gap-2">
                            <button onClick={() => onEdit(o)} className="btn-outline btn-sm flex-1">
                                <Pencil className="w-3.5 h-3.5" /> Edit
                            </button>
                            {isAdmin && o.status === 'aktif' && (
                                <EntityCardIconButton
                                    tone="danger" icon={Power} label="Nonaktifkan"
                                    onClick={() => onAction('deactivate', o)}
                                />
                            )}
                            {isAdmin && o.status === 'nonaktif' && (
                                <EntityCardIconButton
                                    tone="success" icon={PowerOff} label="Aktifkan"
                                    onClick={() => onAction('activate', o)}
                                />
                            )}
                        </div>
                    </>
                )
            }
        />
    )
}