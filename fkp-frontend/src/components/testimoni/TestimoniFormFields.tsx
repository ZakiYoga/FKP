import { useState } from 'react'
import { Controller } from 'react-hook-form'
import type { UseFormReturn } from 'react-hook-form'
import { Checkbox, Textarea } from '@mantine/core'
import type { TestimoniFormValues } from '@/schemas/testimoniSchema'

interface Props {
  form: UseFormReturn<TestimoniFormValues>
  nomorFkp: string
  isEditing: boolean
  isPending: boolean
  onCancel: () => void
  onSubmit: (values: TestimoniFormValues) => Promise<void>
}

const RATING_LABELS: Record<number, string> = {
  1: 'Sangat Tidak Puas',
  2: 'Tidak Puas',
  3: 'Cukup Puas',
  4: 'Puas',
  5: 'Sangat Puas',
}

export function TestimoniFormFields({
  form,
  nomorFkp,
  isEditing,
  isPending,
  onCancel,
  onSubmit,
}: Props) {
  const { control, register, handleSubmit, watch, formState: { errors } } = form

  return (
    <div className="card">
      <div className="card-header">
        <h3 className="font-semibold">
          {isEditing ? 'Ubah Testimoni' : 'Formulir Testimoni'}
        </h3>
        <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
          Penilaian Anda sangat berarti bagi kami dalam meningkatkan kualitas layanan.
        </p>
      </div>

      <form onSubmit={handleSubmit(onSubmit)}>
        <div className="card-body space-y-8">

          {/* Bagian 1: Penilaian Penanganan Keluhan */}
          <section>
            <SectionTitle>Penilaian Penanganan Keluhan</SectionTitle>
            <div className="divide-y divide-gray-100 dark:divide-gray-700/50">
              <Controller
                name="rating_keseluruhan"
                control={control}
                render={({ field }) => (
                  <StarRatingField
                    label="Kepuasan Keseluruhan"
                    question={`Bagaimana tingkat kepuasan Anda terhadap penanganan FKP ${nomorFkp}?`}
                    value={field.value}
                    onChange={field.onChange}
                    error={errors.rating_keseluruhan?.message}
                  />
                )}
              />
              <Controller
                name="rating_kecepatan"
                control={control}
                render={({ field }) => (
                  <StarRatingField
                    label="Kecepatan Penanganan"
                    question="Bagaimana penilaian Anda terhadap kecepatan penanganan keluhan?"
                    value={field.value}
                    onChange={field.onChange}
                    error={errors.rating_kecepatan?.message}
                  />
                )}
              />
              <Controller
                name="rating_komunikasi"
                control={control}
                render={({ field }) => (
                  <StarRatingField
                    label="Kualitas Komunikasi"
                    question="Apakah tim bersikap responsif dan memberikan informasi yang jelas?"
                    value={field.value}
                    onChange={field.onChange}
                    error={errors.rating_komunikasi?.message}
                  />
                )}
              />
              <Controller
                name="rating_solusi"
                control={control}
                render={({ field }) => (
                  <StarRatingField
                    label="Kepuasan terhadap Solusi"
                    question="Apakah solusi yang diberikan telah memenuhi harapan Anda?"
                    value={field.value}
                    onChange={field.onChange}
                    error={errors.rating_solusi?.message}
                  />
                )}
              />
            </div>
          </section>

          {/* Bagian 2: Penilaian Aplikasi */}
          <section>
            <SectionTitle>Penilaian Aplikasi</SectionTitle>
            <Controller
              name="rating_aplikasi"
              control={control}
              render={({ field }) => (
                <StarRatingField
                  label="Kepuasan Penggunaan Aplikasi"
                  question="Bagaimana tingkat kepuasan Anda dalam menggunakan aplikasi FKP?"
                  value={field.value}
                  onChange={field.onChange}
                  error={errors.rating_aplikasi?.message}
                />
              )}
            />
          </section>

          {/* Bagian 3: Ulasan dan Masukan */}
          <section>
            <SectionTitle>Ulasan dan Masukan</SectionTitle>
            <div className="space-y-4">
              <TextareaField
                label="Ulasan"
                placeholder="Silakan sampaikan pengalaman Anda secara keseluruhan."
                registration={register('komentar')}
                error={errors.komentar?.message}
                charCount={(watch('komentar') ?? '').length}
              />
              <TextareaField
                label="Kritik dan Saran untuk Tim"
                placeholder="Silakan sampaikan masukan bagi tim APSM, Admin HO, QC, atau RSM."
                registration={register('kritik_saran_tim')}
                error={errors.kritik_saran_tim?.message}
                charCount={(watch('kritik_saran_tim') ?? '').length}
              />
              <TextareaField
                label="Kritik dan Saran untuk Aplikasi FKP"
                placeholder="Silakan sampaikan fitur yang perlu diperbaiki atau ditambahkan."
                registration={register('kritik_saran_app')}
                error={errors.kritik_saran_app?.message}
                charCount={(watch('kritik_saran_app') ?? '').length}
              />
            </div>
          </section>

          {/* Persetujuan Publikasi */}
          <div className="rounded-lg border border-gray-200 bg-gray-50/70 p-3 dark:border-gray-700/50 dark:bg-gray-800/50">
            <Checkbox
              {...register('is_public')}
              color="brand"
              size="sm"
              label="Saya menyetujui testimoni ini ditampilkan secara publik"
              description="Testimoni Anda dapat ditampilkan sebagai ulasan untuk memberikan gambaran mengenai layanan kami kepada calon pelanggan."
              classNames={{
                root: 'items-start',
                body: 'gap-1',
                label: 'cursor-pointer text-sm font-medium text-gray-700 dark:text-gray-200',
                description: 'mt-1 text-xs leading-relaxed text-gray-500 dark:text-gray-400',
                input: 'cursor-pointer',
              }}
            />
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-3 border-t border-gray-100 bg-gray-50 px-6 py-4 dark:border-gray-700/50 dark:bg-gray-800">
          {isEditing && (
            <button
              type="button"
              onClick={onCancel}
              className="btn-outline"
              disabled={isPending}
            >
              Batal
            </button>
          )}
          <button type="submit" disabled={isPending} className="btn-primary">
            {isPending
              ? 'Menyimpan...'
              : isEditing
                ? 'Simpan Perubahan'
                : 'Kirim Testimoni'}
          </button>
        </div>
      </form>
    </div>
  )
}

// ── Helper internal ────────────────────────────────────────────────────────────

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h4 className="mb-3 border-b border-gray-200 pb-2 text-xs font-semibold uppercase tracking-wider text-gray-500 dark:border-gray-700/50 dark:text-gray-400">
      {children}
    </h4>
  )
}

/**
 * Rating berbasis bintang (1–5) menggunakan karakter teks, tanpa ikon maupun gambar.
 */
function StarRatingField({
  label,
  question,
  value,
  onChange,
  error,
}: {
  label: string
  question: string
  value?: number
  onChange: (value: number) => void
  error?: string
}) {
  const [hovered, setHovered] = useState(0)
  const current = value ?? 0
  const display = hovered || current

  return (
    <div className="py-4 first:pt-0 last:pb-0">
      <p className="text-sm font-medium text-gray-800 dark:text-gray-100">{label}</p>
      <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">{question}</p>

      <div className="mt-2 flex items-center gap-3">
        <div
          role="radiogroup"
          aria-label={label}
          className="flex items-center"
          onMouseLeave={() => setHovered(0)}
        >
          {[1, 2, 3, 4, 5].map((star) => (
            <button
              key={star}
              type="button"
              role="radio"
              aria-checked={current === star}
              aria-label={`${star} dari 5 - ${RATING_LABELS[star]}`}
              onClick={() => onChange(star)}
              onMouseEnter={() => setHovered(star)}
              className={`px-0.5 text-3xl leading-none transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 rounded ${
                star <= display
                  ? 'text-amber-500'
                  : 'text-gray-300 dark:text-gray-600'
              }`}
            >
              ★
            </button>
          ))}
        </div>

        <span className="hidden min-w-32 text-sm text-gray-600 dark:text-gray-300 sm:inline">
          {display ? `${display}/5 — ${RATING_LABELS[display]}` : 'Belum dinilai'}
        </span>
      </div>

      {error && <p className="mt-1 text-xs text-red-500">{error}</p>}
    </div>
  )
}

function TextareaField({
  label,
  placeholder,
  registration,
  error,
  charCount,
}: {
  label: string
  placeholder: string
  registration: ReturnType<UseFormReturn<TestimoniFormValues>['register']>
  error?: string
  charCount: number
}) {
  return (
    <div>
      <Textarea
        label={label}
        placeholder={placeholder}
        rows={3}
        maxLength={1000}
        error={error}
        {...registration}
        classNames={{
          label: 'text-sm font-medium',
          input: 'text-sm rounded-lg',
          error: 'text-xs',
        }}
      />
      <div className="mt-1 flex justify-end">
        <p className="text-xs text-gray-400 dark:text-gray-500">{charCount}/1000</p>
      </div>
    </div>
  )
}