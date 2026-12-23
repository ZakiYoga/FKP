import { Clock, CheckCircle2, XCircle, type LucideIcon } from 'lucide-react'
import { STATUS_OUTLET_OPTIONS } from '@/types/outlet'

// nama string di STATUS_OUTLET_OPTIONS -> komponen ikon
const STATUS_ICONS: Record<string, LucideIcon> = {
    'clock': Clock,
    'check-circle': CheckCircle2,
    'x-circle': XCircle,
}

export function OutletStatusBadge({ status }: { status: string }) {
    const opt = STATUS_OUTLET_OPTIONS.find((s) => s.value === status)
    const label = opt?.label ?? status
    const Icon = opt ? STATUS_ICONS[opt.icon] : undefined

    return (
        <span
            role="img"
            aria-label={label}
            title={label}
            className={`inline-flex items-center justify-center rounded-full min-w-6 h-6 px-1.5 text-xs font-medium ring-1 ring-inset ${
                opt?.className ?? 'bg-gray-100 text-gray-600 ring-gray-200'
            }`}
        >
            {Icon ? <Icon className="w-3.5 h-3.5" aria-hidden="true" /> : label}
        </span>
    )
}