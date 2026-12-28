import { useMemo } from 'react'
import { Controller, FieldErrors, useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Modal } from '@/components/ui/Modal'
import { Input } from '@/components/ui/Input'
import { SearchableSelect } from '@/components/ui/SearchableSelect'
import { WilayahPicker } from '@/components/ui/WilayahPicker'
import { LocationPicker, type LatLng } from '@/components/ui/LocationPicker'
import { WilayahPinHint } from '@/components/ui/WilayahPinHint'
import { useWilayahFromPin } from '@/hooks/useWilayahFromPin'
import { useDiscardConfirm } from '@/hooks/useDiscardConfirm'
import { useAssignablePicUsers } from '@/hooks/useMasterData'
import { userBriefLabel } from '@/types/outlet'
import { useCreateOutlet, useUpdateOutlet, useDistributors } from '@/hooks/useMasterData'
import type { Outlet } from '@/types'
import {
    outletSchema, toOutletFormValues, toOutletPayload, toCoord,
    OUTLET_DEFAULT_VALUES, type OutletFormValues,
} from '@/schemas/outletSchema'
import { TIPE_TOKO_SELECT_OPTIONS } from './outlet.constants'
import { notifications } from '@mantine/notifications'

type Props = {
    isOpen: boolean
    onClose: () => void
    outlet: Outlet | null
    defaultDistributorId?: string
    canAssignPic?: boolean
}

export function OutletFormModal({ isOpen, ...props }: Props) {
    return isOpen ? <OutletForm {...props} /> : null
}

function OutletForm({ outlet, defaultDistributorId, canAssignPic = false, onClose }: Omit<Props, 'isOpen'>) {
    const { data: distributors = [] } = useDistributors()

    // Label memuat nama dan kode, jadi pencarian cocok untuk keduanya
    const distributorOptions = useMemo(
        () =>
            distributors.map((d) => ({
                value: d.id,
                label: `${d.nama_perusahaan}${d.kode_distributor ? ` (${d.kode_distributor})` : ''}`,
            })),
        [distributors],
    )

    const { mutate: create, isPending: isCreating } = useCreateOutlet()
    const { mutate: update, isPending: isUpdating } = useUpdateOutlet(outlet?.id ?? '')
    const isSaving = isCreating || isUpdating

    const { register, handleSubmit, control, watch, setValue, setFocus, formState: { errors, isDirty } } =
        useForm<OutletFormValues>({
            resolver: zodResolver(outletSchema),
            defaultValues: outlet
                ? toOutletFormValues(outlet)
                : { ...OUTLET_DEFAULT_VALUES, distributor_id: defaultDistributorId ?? '' },
        })

    const { requestClose, discardDialog } = useDiscardConfirm(isDirty, onClose, isSaving)

    // Dropdown PIC: daftar user yang bisa ditugaskan pada distributor terpilih.
    const distributorId = watch('distributor_id')
    const { data: picUsers = [] } = useAssignablePicUsers(distributorId, canAssignPic)

    const picOptions = useMemo(() => {
        const opts = picUsers.map((u) => ({ value: u.id, label: userBriefLabel(u) }))
        // PIC saat ini bisa saja tidak ada di daftar (mis. akunnya nonaktif): tetap tampilkan agar tidak kosong.
        const current = outlet?.pic_user_id
        if (current && !opts.some((o) => o.value === current)) {
            opts.unshift({ value: current, label: 'PIC saat ini (tidak ada di daftar)' })
        }
        return opts
    }, [picUsers, outlet?.pic_user_id])

    const onInvalid = (errs: FieldErrors<OutletFormValues>) => {
        const firstField = Object.keys(errs)[0] as keyof OutletFormValues | undefined
        const firstMessage = firstField ? errs[firstField]?.message : undefined

        notifications.show({
            title: 'Data belum valid',
            message: typeof firstMessage === 'string' ? firstMessage : 'Periksa kembali isian form.',
            color: 'red',
        })

        // fokus ke field pertama yang bermasalah
        if (firstField) setFocus(firstField)
    }

    // Deteksi wilayah dari pin peta: hasilnya mengisi kelurahan_id & kode pos di form.
    const wilayahPin = useWilayahFromPin((w) => {
        setValue('kelurahan_id', w.kelurahan.id, { shouldDirty: true, shouldValidate: true })
        if (w.kelurahan.kode_pos) setValue('kode_pos', w.kelurahan.kode_pos, { shouldDirty: true })
    })

    // Posisi pin untuk peta, diturunkan dari nilai form (latitude/longitude berupa string).
    const lat = toCoord(watch('latitude'))
    const lng = toCoord(watch('longitude'))
    const position: LatLng | null =
        lat != null && lng != null && Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null

    const handleLocationChange = (pos: LatLng) => {
        setValue('latitude', String(pos.lat), { shouldDirty: true, shouldValidate: true })
        setValue('longitude', String(pos.lng), { shouldDirty: true, shouldValidate: true })
        wilayahPin.resolve(pos)
    }

    const onSubmit = (data: OutletFormValues) => {
        const { distributor_id, common } = toOutletPayload(data, { includePic: canAssignPic })
        if (outlet) {
            update(common, { onSuccess: onClose })
        } else {
            create({ distributor_id, ...common }, { onSuccess: onClose })
        }
    }

    return (
        <>
            <Modal
                isOpen
                onClose={requestClose}
                title={outlet ? 'Edit Outlet' : 'Tambah Outlet Baru'}
                size="xl"
            >
                <form onSubmit={handleSubmit(onSubmit, onInvalid)} className="space-y-4">
                    <div>
                        <label htmlFor="distributor_id" className="label label-required">Distributor</label>
                        <Controller
                            name="distributor_id"
                            control={control}
                            render={({ field }) => (
                                <SearchableSelect
                                    id="distributor_id"
                                    placeholder="Cari atau pilih distributor"
                                    options={distributorOptions}
                                    value={field.value || null}
                                    onChange={(v) => {
                                        field.onChange(v ?? '')
                                        // PIC milik distributor lama tidak berlaku lagi
                                        setValue('pic_user_id', '')
                                    }}
                                    onBlur={field.onBlur}
                                    ref={field.ref}
                                    disabled={!!outlet}
                                    error={errors.distributor_id?.message}
                                />
                            )}
                        />
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                        <Input
                            label="Nama Toko"
                            required
                            error={errors.nama_toko?.message}
                            {...register('nama_toko')}
                        />
                        <Input
                            label="Pemilik Toko"
                            required
                            error={errors.pemilik_toko?.message}
                            {...register('pemilik_toko')}
                        />
                    </div>

                    <div>
                        <label htmlFor="tipe_toko" className="label label-required">Tipe Toko</label>
                        <Controller
                            name="tipe_toko"
                            control={control}
                            render={({ field }) => (
                                <SearchableSelect
                                    id="tipe_toko"
                                    placeholder="Cari atau pilih tipe toko"
                                    options={TIPE_TOKO_SELECT_OPTIONS}
                                    value={field.value || null}
                                    onChange={(v) => field.onChange(v ?? '')}
                                    onBlur={field.onBlur}
                                    ref={field.ref}
                                    error={errors.tipe_toko?.message}
                                />
                            )}
                        />
                    </div>

                    {canAssignPic && (
                        <div>
                            <label htmlFor="pic_user_id" className="label">PIC (akun outlet)</label>
                            <Controller
                                name="pic_user_id"
                                control={control}
                                render={({ field }) => (
                                    <SearchableSelect
                                        id="pic_user_id"
                                        placeholder={distributorId ? 'Cari atau pilih user' : 'Pilih distributor dulu'}
                                        options={picOptions}
                                        value={field.value || null}
                                        onChange={(v) => field.onChange(v ?? '')}
                                        onBlur={field.onBlur}
                                        ref={field.ref}
                                        disabled={!distributorId || isSaving}
                                        error={errors.pic_user_id?.message}
                                    />
                                )}
                            />
                        </div>
                    )}

                    <Input
                        label="Email"
                        type="email"
                        error={errors.email?.message}
                        {...register('email')}
                    />

                    <Input
                        label="Alamat (Jl./Blok/No.)"
                        required
                        placeholder="mis. Jl. Pandanaran No. 12 / Pasar Senen Blok A / Ruko 3"
                        error={errors.alamat_lengkap?.message}
                        {...register('alamat_lengkap')}
                    />

                    {/* WilayahPicker me-return item grid (termasuk "Cari cepat" selebar penuh), jadi harus dibungkus grid. */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <WilayahPicker
                            key={wilayahPin.suggest?.key ?? 0}
                            initial={wilayahPin.suggest?.initial ?? outlet?.wilayah}
                            readOnly={isSaving}
                            error={errors.kelurahan_id?.message}
                            onChange={(id, kodePos) => {
                                setValue('kelurahan_id', id, { shouldDirty: true, shouldValidate: true })
                                if (kodePos) setValue('kode_pos', kodePos, { shouldDirty: true, shouldValidate: true })
                            }}
                        />
                        <Input
                            label="Kode Pos"
                            inputMode="numeric"
                            maxLength={10}
                            error={errors.kode_pos?.message}
                            {...register('kode_pos')}
                        />
                    </div>
                    <WilayahPinHint
                        state={wilayahPin.state}
                        candidates={wilayahPin.candidates}
                        onPick={wilayahPin.apply}
                    />

                    {/* Latitude/longitude read-only; nilainya diisi dari pin di peta di bawahnya. */}
                    <div className="grid grid-cols-2 gap-4">
                        <Input label="Latitude" readOnly error={errors.latitude?.message} {...register('latitude')} />
                        <Input label="Longitude" readOnly error={errors.longitude?.message} {...register('longitude')} />
                    </div>
                    {/* autoLocate=false: di halaman admin, lokasi perangkat adalah lokasi admin, bukan lokasi outlet. */}
                    <LocationPicker
                        value={position}
                        onChange={handleLocationChange}
                        disabled={isSaving}
                        autoLocate={false}
                    />

                    <div className="flex justify-end gap-2 pt-2">
                        <button type="button" onClick={requestClose} disabled={isSaving} className="btn-outline">
                            Batal
                        </button>
                        <button type="submit" disabled={isSaving} className="btn-primary">
                            {isSaving ? 'Menyimpan...' : outlet ? 'Simpan' : 'Tambah'}
                        </button>
                    </div>
                </form>
            </Modal>
            {discardDialog}
        </>
    )
}