import { forwardRef, useId } from 'react'
import { Input } from '@/components/ui/Input'
import { cn } from '@/lib/utils'

type InputProps = React.ComponentProps<typeof Input>

/**
 * Input dengan label yang TERHUBUNG ke kolomnya (htmlFor/id). Input bersama
 * (components/ui/Input) merender <label> tanpa htmlFor, sehingga pembaca layar dan pengelola
 * password tidak mengenali kolom; untuk form konfirmasi password hal itu perlu benar.
 * Dipakai hanya oleh komponen tanda tangan agar tidak mengubah ±48 pemakaian Input lain.
 */
export const LabeledInput = forwardRef<HTMLInputElement, Omit<InputProps, 'label'> & { label: string }>(
  ({ label, required, error, id, ...props }, ref) => {
    const autoId = useId()
    const inputId = id ?? autoId
    return (
      <div className="w-full">
        <label htmlFor={inputId} className={cn('label', required && 'label-required')}>
          {label}
        </label>
        <Input
          ref={ref}
          id={inputId}
          required={required}
          error={error}
          aria-invalid={error ? true : undefined}
          {...props}
        />
      </div>
    )
  },
)
LabeledInput.displayName = 'LabeledInput'
