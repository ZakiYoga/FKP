// src/components/ui/BackButton.tsx
import { ActionIcon, Tooltip } from '@mantine/core'
import { ArrowLeft } from 'lucide-react'
import { useNavigate } from 'react-router-dom'

interface BackButtonProps {
  /** Tujuan jika tidak ada riwayat di aplikasi (halaman dibuka lewat URL langsung), mis. '/fkp'. */
  fallback: string
  /** Teks tooltip dan aria-label. */
  label?: string
  /** Timpa perilaku bawaan (mis. logika batal khusus). */
  onClick?: () => void
}

/**
 * React Router menyimpan `idx` di window.history.state.
 * idx > 0 berarti ada entri sebelumnya yang dibuat oleh aplikasi ini (bukan situs lain).
 */
function hasAppHistory(): boolean {
  return (window.history.state?.idx ?? 0) > 0
}

export function BackButton({ fallback, label = 'Kembali', onClick }: BackButtonProps) {
  const navigate = useNavigate()

  const handleClick = () => {
    if (onClick) return onClick()
    if (hasAppHistory()) navigate(-1)
    else navigate(fallback, { replace: true })
  }

  return (
    <Tooltip label={label} withArrow>
      <ActionIcon
        variant="subtle"
        color="gray"
        size={32}
        aria-label={label}
        onClick={handleClick}
      >
        <ArrowLeft size={18} />
      </ActionIcon>
    </Tooltip>
  )
}

export default BackButton