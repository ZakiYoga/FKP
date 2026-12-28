// Isian penanganan fisik: dipakai approval final RSM, form resolusi, dan dialog terpisah.
// Nilai harus sama dengan MetodePenangananFisik di backend.
import { Input } from '@/components/ui/Input' // sesuaikan dengan import Input di form "Nomor Produksi"

export const METODE_PENANGANAN_OPTIONS = [
  { value: 'dimusnahkan', label: 'Dimusnahkan (dibakar/dikubur)' },
  { value: 'dijual_pakan_ternak', label: 'Dijual sebagai pakan ternak' },
  { value: 'dijual_limbah', label: 'Dijual ke limbah' },
  { value: 'dikirim_ke_ho', label: 'Dikirim kembali ke Head Office' },
  { value: 'lainnya', label: 'Lainnya' },
] as const

export type MetodePenanganan = (typeof METODE_PENANGANAN_OPTIONS)[number]['value']

export type PenangananFisikState = {
  metode: MetodePenanganan | ''
  lokasi: string
  tanggal: string
  detail: string
}

export type PenangananFisikPayload = {
  metode_penanganan_fisik: MetodePenanganan
  detail_penanganan: string | null
  lokasi_pemusnahan: string | null
  tanggal_pemusnahan: string | null
}

type Sumber = {
  metode_penanganan_fisik?: string | null
  detail_penanganan?: string | null
  lokasi_pemusnahan?: string | null
  tanggal_pemusnahan?: string | null
} | null | undefined

export const dariResolusi = (r: Sumber): PenangananFisikState => ({
  metode: (r?.metode_penanganan_fisik ?? '') as MetodePenanganan | '',
  lokasi: r?.lokasi_pemusnahan ?? '',
  tanggal: r?.tanggal_pemusnahan ?? '',
  detail: r?.detail_penanganan ?? '',
})

// Metode kosong = tidak diisi, sehingga tidak dikirim ke backend.
export const kePayload = (s: PenangananFisikState): PenangananFisikPayload | undefined => {
  if (!s.metode) return undefined
  const musnah = s.metode === 'dimusnahkan'
  return {
    metode_penanganan_fisik: s.metode,
    detail_penanganan: s.detail.trim() || null,
    lokasi_pemusnahan: musnah ? s.lokasi.trim() || null : null,
    tanggal_pemusnahan: musnah ? s.tanggal || null : null,
  }
}

export const penangananValid = (s: PenangananFisikState) =>
  s.metode !== 'dimusnahkan' || !!s.lokasi.trim()

const inputClass =
  'mt-1 w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm dark:border-gray-700 dark:bg-gray-800'

type Props = {
  value: PenangananFisikState
  onChange: (v: PenangananFisikState) => void
  disabled?: boolean
  required?: boolean
}

export function PenangananFisikFields({ value, onChange, disabled, required }: Props) {
  const set = (patch: Partial<PenangananFisikState>) => onChange({ ...value, ...patch })

  return (
    <fieldset disabled={disabled} className="space-y-3">
      <label className="block text-sm font-medium">
        Penanganan Fisik {required && <span className="text-red-500">*</span>}
        <select
          className={inputClass}
          value={value.metode}
          required={required}
          onChange={(e) => set({ metode: e.target.value as MetodePenanganan | '' })}
        >
          <option value="">Belum ditentukan</option>
          {METODE_PENANGANAN_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </select>
      </label>

      {value.metode === 'dimusnahkan' && (
        <>
          <Input
            label="Lokasi Pemusnahan"
            required
            maxLength={255}
            value={value.lokasi}
            onChange={(e) => set({ lokasi: e.target.value })}
          />
          <Input
            label="Tanggal Pemusnahan"
            type="date"
            value={value.tanggal}
            onChange={(e) => set({ tanggal: e.target.value })}
          />
        </>
      )}

      {value.metode && (
        <Input
          label="Detail Penanganan"
          maxLength={255}
          value={value.detail}
          onChange={(e) => set({ detail: e.target.value })}
        />
      )}
    </fieldset>
  )
}