import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Info,
  Loader2,
  type LucideIcon,
} from 'lucide-react'
import { Modal } from './Modal'

type Variant = 'danger' | 'warning' | 'success' | 'info'

interface ConfirmDialogProps {
  isOpen: boolean
  onClose: () => void
  onConfirm: () => void
  isPending?: boolean
  title?: string
  message: string
  confirmLabel?: string
  variant?: Variant
  icon?: boolean
  cancelLabel?: string
  className?: string
}

const VARIANTS: Record<
  Variant,
  {
    icon: LucideIcon
    iconBg: string
    iconColor: string
    button: string
  }
> = {
  danger: {
    icon: AlertTriangle,
    iconBg: 'bg-red-50 dark:bg-red-500/10',
    iconColor: 'text-red-600 dark:text-red-400',
    button: 'btn-danger',
  },
  warning: {
    icon: AlertTriangle,
    iconBg: 'bg-amber-50 dark:bg-amber-500/10',
    iconColor: 'text-amber-600 dark:text-amber-400',
    button: `
      btn btn-md
      bg-amber-500 text-white
      hover:bg-amber-600
      dark:bg-amber-500 dark:hover:bg-amber-400
      disabled:opacity-50 disabled:cursor-not-allowed
    `,
  },
  success: {
    icon: CheckCircle2,
    iconBg: 'bg-emerald-50 dark:bg-emerald-500/10',
    iconColor: 'text-emerald-600 dark:text-emerald-400',
    button: 'btn-primary',
  },
  info: {
    icon: Info,
    iconBg: 'bg-blue-50 dark:bg-blue-500/10',
    iconColor: 'text-blue-600 dark:text-blue-400',
    button: 'btn-primary',
  },
}

export function ConfirmDialog({
  isOpen,
  onClose,
  onConfirm,
  isPending,
  title,
  message,
  confirmLabel = 'Ya, Lanjutkan',
  variant = 'danger',
  icon = true,
  cancelLabel = 'Batal',
  className,
}: ConfirmDialogProps) {
  const v = VARIANTS[variant]
  const Icon = icon ? v.icon : null

  return (
    <Modal isOpen={isOpen} onClose={onClose} size="sm" title={title} hideHeader>
      {/* Icon dan informasi */}
      <div className="flex flex-col items-center justify-center gap-y-2 my-4">
        {Icon && (
          <div
            className={`
                flex h-16 w-16 shrink-0 items-center justify-center
                rounded-full
                ${v.iconBg}
              `}
          >
            <Icon className={`h-8 w-8 ${v.iconColor}`} />
            {/* <Check className='h-8 w-8' /> */}
          </div>
        )}

        {title && (
          <h3 className="text-base font-semibold text-gray-900 dark:text-gray-50 text-center">
            {title}
          </h3>
        )}

        <p className="text-sm leading-relaxed text-center text-gray-600 dark:text-gray-400">
          {message}
        </p>
      </div>

      {/* Action buttons */}
      <div className="flex items-center justify-center gap-2 pt-2">
        <button
          type="button"
          onClick={onClose}
          disabled={isPending}
          className="
              btn-outline
              disabled:cursor-not-allowed disabled:opacity-50
            "
        >
          Batal
        </button>

        <button
          type="button"
          onClick={onConfirm}
          disabled={isPending}
          className={v.button}
        >
          {isPending ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            confirmLabel
          )}
        </button>
      </div>
    </Modal>
  )
}