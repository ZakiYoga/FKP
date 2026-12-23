import { ImageOff, Loader2 } from 'lucide-react'
import { useSignaturePreviewUrl } from '@/hooks/useSignatureAssets'
import { cn } from '@/lib/utils'

interface SignatureThumbProps {
  id: string
  alt: string
  className?: string
}

/**
 * Pratinjau ttd. Selalu di atas ubin PUTIH (bukan mengikuti tema): PNG-nya transparan
 * bertinta gelap sehingga tidak terlihat di latar gelap.
 */
export function SignatureThumb({ id, alt, className }: SignatureThumbProps) {
  const { url, isLoading, isError } = useSignaturePreviewUrl(id)
  return (
    <div
      className={cn(
        'flex h-16 w-32 shrink-0 items-center justify-center overflow-hidden rounded-md border border-gray-200 bg-white p-1 dark:border-gray-600',
        className,
      )}
    >
      {url ? (
        <img src={url} alt={alt} className="max-h-full max-w-full object-contain" />
      ) : isLoading ? (
        <Loader2 size={16} className="animate-spin text-gray-400" aria-label="Memuat pratinjau" />
      ) : isError ? (
        <ImageOff size={16} className="text-gray-400" aria-label="Pratinjau tidak tersedia" />
      ) : null}
    </div>
  )
}
