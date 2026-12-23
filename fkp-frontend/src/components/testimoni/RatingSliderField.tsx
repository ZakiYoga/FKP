import { RatingSlider } from './RatingSlider'

interface RatingSliderFieldProps {
  label: string
  question: string
  value: number | undefined
  onChange: (v: number) => void
  error?: string
}

export function RatingSliderField({
  label,
  question,
  value,
  onChange,
  error,
}: RatingSliderFieldProps) {
  return (
    <div className="rounded-xl border border-gray-100 bg-gray-50 p-4 dark:border-gray-700/50 dark:bg-gray-800">
      <RatingSlider
        label={label}
        question={question}
        defaultValue={value ?? null}
        onChange={onChange}
      />

      {error && (
        <p className="mt-2 text-xs text-red-500 dark:text-red-400">
          {error}
        </p>
      )}
    </div>
  )
}