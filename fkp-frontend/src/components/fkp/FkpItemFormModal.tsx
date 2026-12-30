import { forwardRef, useEffect, useId, useMemo, useRef, useState } from 'react'
import { Controller, useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import {
    buildItemSchema, type ItemFormData, ITEM_FORM_BLANK, JENIS_KEMASAN_OPTIONS,
    ADA_SAMPLE_KELUHAN_OPTIONS, KONDISI_SAMPLE_OPTIONS,
} from '@/schemas/itemFKPSchema'
import { Upload, Plus, CheckCircle2, AlertCircle, Info, Trash } from 'lucide-react'
import { Modal } from '@/components/ui/Modal'
import { Input } from '@/components/ui/Input'
import { SearchableSelect } from '@/components/ui/SearchableSelect'
import { Textarea } from '@/components/ui/Textarea'
import type { FkpItem, FkpItemCreatePayload, Product, FkpAttachment } from '@/types'
import { JENIS_KELUHAN_LABEL } from '@/types'
import { toast } from '@/lib/toast'
import { format, toZonedTime } from 'date-fns-tz'
import { TIPE_FOTO_OPTIONS, getDefaultTipe } from '@/constants/fkpAttachment'
import { AuthenticatedImage } from '../AuthenticatedImage'
import { addDays } from 'date-fns'
import { kelompokFkp, kelompokKemasan, kemasanTersediaProduk } from '@/lib/kemasan'
import { ItemDrafts } from '@/hooks/useItemDrafts'

// ─── Tipe file dengan metadata ────────────────────────────────────────────────

export interface FileWithMeta {
    file: File
    preview: string
    tipe_dokumen: string
    keterangan: string
}

// ─── Props ────────────────────────────────────────────────────────────────────

interface Props {
    isOpen: boolean
    onClose: () => void
    products: Product[]
    initialData?: ItemFormData | null
    initialFiles?: FileWithMeta[]
    existingAttachments?: FkpAttachment[]
    onDeleteAttachment?: (attachmentId: string) => void
    variant?: 'add' | 'edit-saved'
    draftKey: string
    drafts: ItemDrafts
    onDirtyChange?: (dirty: boolean) => void
    resetKey?: number
    onSave: (
        payload: FkpItemCreatePayload,
        files: FileWithMeta[],
        formData: ItemFormData,
        photosToDelete: string[],
    ) => Promise<void>
    isSaving?: boolean
    existingItems?: { jenis_kemasan?: string | null }[]
}
// ─── Chip wajib ───────────────────────────────────────────────────────────────

function FotoWajibChip({ label, terpenuhi }: { label: string; terpenuhi: boolean }) {
    return (
        <div className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs border
            ${terpenuhi
                ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                : 'bg-red-50 border-red-200 text-red-600'
            }`}
        >
            {terpenuhi
                ? <CheckCircle2 className="w-3 h-3" />
                : <AlertCircle className="w-3 h-3" />
            }
            {label}
        </div>
    )
}

// ─── Komponen utama ───────────────────────────────────────────────────────────

// ─── Field tanggal ────────────────────────────────────────────────────────────
// Satu komponen untuk semua field tanggal supaya style-nya pasti sama (label, tinggi,
// border, error). Memakai class input-base / label / input-error bawaan project,
// sama seperti field non-Input lain di aplikasi.

type DateFieldProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> & {
    label: string
    error?: string
}

const DateField = forwardRef<HTMLInputElement, DateFieldProps>(function DateField(
    { label, error, required, className, ...rest },
    ref,
) {
    const id = useId()
    return (
        <div>
            <label htmlFor={id} className={`label${required ? ' label-required' : ''}`}>
                {label}
            </label>
            <input
                ref={ref}
                id={id}
                type="date"
                className={`input-base${error ? ' input-error' : ''}${className ? ` ${className}` : ''}`}
                {...rest}
            />
            {error && <p className="mt-1.5 text-xs text-red-600">{error}</p>}
        </div>
    )
})

export function FkpItemFormModal({
    isOpen, onClose, products, initialData, initialFiles,
    existingAttachments, variant = 'add',
    draftKey, drafts, onDirtyChange,
    resetKey = 0, onSave, isSaving = false,
    existingItems = []
}: Props) {
    const [filesWithMeta, setFilesWithMeta] = useState<FileWithMeta[]>([])
    const [deletedAttachmentIds, setDeletedAttachmentIds] = useState<string[]>([])

    const [fotoError, setFotoError] = useState(false)
    const fileRef = useRef<HTMLInputElement>(null)

    const isEdit = variant !== 'add'
    const isEditSaved = variant === 'edit-saved'

    const TIMEZONE = 'Asia/Jakarta'
    const today = format(toZonedTime(new Date(), TIMEZONE), 'yyyy-MM-dd')
    const originalExpired = initialData?.expired_date || null
    const schema = useMemo(() => buildItemSchema(originalExpired), [originalExpired])

    const { register, control, handleSubmit, watch, reset, setValue, getValues,
        formState: { errors, isDirty } } = useForm<ItemFormData>({
            resolver: zodResolver(schema),
            defaultValues: ITEM_FORM_BLANK,
        })

    useEffect(() => {
        if (!isOpen) return
        const draft = drafts.get(draftKey)
        setDeletedAttachmentIds(draft?.deletedIds ?? [])
        setFotoError(false)
        setFilesWithMeta((prev) => {
            prev.forEach((f) => URL.revokeObjectURL(f.preview))
            return (draft?.files ?? initialFiles ?? [])
                .map((f) => ({ ...f, preview: URL.createObjectURL(f.file) }))
        })
        reset(initialData ? { ...ITEM_FORM_BLANK, ...initialData } : ITEM_FORM_BLANK)
        // nilai awal tetap jadi pembanding isDirty
        if (draft) reset(draft.values, { keepDefaultValues: true })
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isOpen, resetKey])

    const localExisting = (existingAttachments ?? [])
        .filter((a) => !deletedAttachmentIds.includes(a.id))

    const filesChanged =
        filesWithMeta.length !== (initialFiles?.length ?? 0) ||
        filesWithMeta.some((f, i) =>
            f.file !== initialFiles?.[i]?.file ||
            f.tipe_dokumen !== initialFiles?.[i]?.tipe_dokumen ||
            f.keterangan !== initialFiles?.[i]?.keterangan)

    const dirty = isDirty || filesChanged || deletedAttachmentIds.length > 0

    useEffect(() => {
        onDirtyChange?.(isOpen && dirty)
    }, [isOpen, dirty, onDirtyChange])

    // Cleanup preview URL saat unmount
    useEffect(() => {
        return () => {
            filesWithMeta.forEach((f) => URL.revokeObjectURL(f.preview))
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    const watchKemasan = watch('jenis_kemasan')
    const watchProduk = watch('product_id')
    const watchTanggalBeli = watch('tanggal_pembelian')
    const watchJenisKeluhan = watch('jenis_keluhan')
    const watchAdaSampleKeluhan = watch('ada_sample_keluhan')
    const watchKondisiSample = watch('kondisi_sample')
    const kelompokAda = isEdit ? null : kelompokFkp(existingItems)
    const konflikKemasan =
        !!kelompokAda && !!watchKemasan && kelompokKemasan(watchKemasan) !== kelompokAda


    // ── Kemasan sesuai produk terpilih (sumber: kemasan_tersedia dari backend) ──
    const produkTerpilih = products.find((p) => p.id === watchProduk)
    const kemasanProduk = kemasanTersediaProduk(produkTerpilih) // null = belum pilih produk / tidak ada data
    const opsiKemasan = JENIS_KEMASAN_OPTIONS.filter(
        (o) => !kemasanProduk || kemasanProduk.includes(o.value),
    )
    // Item tersimpan (data lama) bisa memuat kemasan yang kini tidak dimiliki produknya.
    const kemasanTidakTersedia =
        !!kemasanProduk && !!watchKemasan && !kemasanProduk.includes(watchKemasan)

    // Dipanggil HANYA saat user mengganti produk (bukan saat form dimuat), supaya
    // kemasan item yang tersimpan tidak tertimpa. Satu pilihan -> otomatis terisi;
    // lebih dari satu -> dikosongkan, user memilih sendiri (jangan menebak).
    const handleProdukChange = (productId: string) => {
        const list = kemasanTersediaProduk(products.find((p) => p.id === productId))
        const nilai = list && list.length === 1 ? list[0] : ''
        setValue('jenis_kemasan', nilai as unknown as ItemFormData['jenis_kemasan'])
    }

    const produkKatalog = useMemo(
        () => products.filter((p) => p.is_active || p.id === watchProduk),
        [products, watchProduk],
    )

    // ── Opsi untuk select ─────────────────────────────────────────────────────
    const produkOptions = produkKatalog.map((p) => ({
        value: p.id,
        label: `${p.nama_produk}`, // kode ikut dicari, sama dengan label item di daftar FKP
        // label: `[${p.kode_produk}] ${p.nama_produk}`, // kode ikut dicari, sama dengan label item di daftar FKP
    }))

    const kemasanOptions = [
        ...(kemasanTidakTersedia
            ? [{ value: watchKemasan as string, label: `${watchKemasan} (tidak tersedia untuk produk ini)` }]
            : []),
        ...opsiKemasan.map((opt) => {
            const beda = !!kelompokAda && kelompokKemasan(opt.value) !== kelompokAda
            return {
                value: opt.value as string,
                label: `${opt.label}${beda ? ' (tidak bisa dicampur dengan item lain)' : ''}`,
                disabled: beda,
            }
        }),
    ]

    const keluhanOptions = Object.entries(JENIS_KELUHAN_LABEL).map(([value, label]) => ({ value, label }))
    const adaSampleOptions = ADA_SAMPLE_KELUHAN_OPTIONS.map((o) => ({ value: o.value as string, label: o.label }))
    const kondisiSampleOptions = KONDISI_SAMPLE_OPTIONS.map((o) => ({ value: o.value as string, label: o.label }))

    const tipeTerpenuhi = new Set([
        ...localExisting.map((a) => a.tipe_dokumen).filter((t): t is string => !!t),
        ...filesWithMeta.map((f) => f.tipe_dokumen),
    ])

    const cekFotoWajib = {
        exp: tipeTerpenuhi.has('foto_expired'),
        keluhan: tipeTerpenuhi.has('foto_keluhan')
    }

    const semuaFotoWajibAda = cekFotoWajib.exp && cekFotoWajib.keluhan

    useEffect(() => {
        if (semuaFotoWajibAda) setFotoError(false)
    }, [semuaFotoWajibAda])

    // ── File handling ─────────────────────────────────────────────────────────

    const handleDeleteExisting = (att: FkpAttachment) => {
        setDeletedAttachmentIds((prev) => [...prev, att.id])
    }

    // klik luar / X / Esc: simpan draft
    const handleDismiss = () => {
        if (dirty) drafts.save(draftKey, {
            values: getValues(), files: filesWithMeta, deletedIds: deletedAttachmentIds,
        })
        else drafts.remove(draftKey)
        onClose()
    }

    // tombol Batal: buang draft
    const handleCancel = () => {
        drafts.remove(draftKey)
        onClose()
    }

    const handleFileAdd = (e: React.ChangeEvent<HTMLInputElement>) => {
        const added = Array.from(e.target.files ?? [])
        if (filesWithMeta.length + added.length > 8) {
            toast.error('Maksimal 8 foto per item.')
            return
        }
        const newEntries: FileWithMeta[] = added.map((file, i) => ({
            file,
            preview: URL.createObjectURL(file),
            tipe_dokumen: getDefaultTipe(filesWithMeta.length + i),
            keterangan: '',
        }))
        setFilesWithMeta((prev) => [...prev, ...newEntries])
        if (fileRef.current) fileRef.current.value = ''
    }

    const removeFile = (idx: number) => {
        setFilesWithMeta((prev) => {
            URL.revokeObjectURL(prev[idx].preview)
            return prev.filter((_, i) => i !== idx)
        })
    }

    const updateMeta = (idx: number, field: 'tipe_dokumen' | 'keterangan', value: string) => {
        setFilesWithMeta((prev) =>
            prev.map((f, i) => i === idx ? { ...f, [field]: value } : f)
        )
    }

    // ── Submit ────────────────────────────────────────────────────────────────

    const onSubmit = async (data: ItemFormData) => {
        if (konflikKemasan || kemasanTidakTersedia) return
        if (!semuaFotoWajibAda) {
            setFotoError(true)
            return
        }
        setFotoError(false)

        const payload: FkpItemCreatePayload = {
            product_id: data.product_id,
            jenis_kemasan: data.jenis_kemasan || null,
            qty: data.qty,
            batch_number: data.batch_number || null,
            expired_date: data.expired_date || null,
            ada_sample_keluhan: data.ada_sample_keluhan,
            ada_foto_sample: data.ada_foto_sample,
            kondisi_sample: data.ada_sample_keluhan === 'ada' ? (data.kondisi_sample || null) : null,
            kondisi_sample_lainnya:
                data.ada_sample_keluhan === 'ada' && data.kondisi_sample === 'lainnya'
                    ? (data.kondisi_sample_lainnya?.trim() || null)
                    : null,
            tanggal_pembelian: data.tanggal_pembelian || null,
            tanggal_dikonsumsi: data.tanggal_dikonsumsi || null,
            jenis_keluhan: data.jenis_keluhan === 'lainnya'
                ? (data.jenis_keluhan_custom?.trim() || 'lainnya')
                : data.jenis_keluhan,
            deskripsi_keluhan: data.deskripsi_keluhan || null,
        }
        await onSave(payload, filesWithMeta, data, deletedAttachmentIds)
        drafts.remove(draftKey)
    }

    // Label qty dinamis sesuai kemasan
    const qtyLabel = watchKemasan
        ? `Jumlah ${JENIS_KEMASAN_OPTIONS.find((o) => o.value === watchKemasan)?.label ?? 'pcs'}`
        : 'Quantity'

    return (
        <Modal isOpen={isOpen} onClose={handleDismiss}
            title={isEdit ? 'Edit Item Produk' : 'Tambah Item Produk'} size="lg">
            <form onSubmit={handleSubmit(onSubmit)} className="space-y-5 pr-1">

                {/* ── Identifikasi Produk ─────────────────────────────── */}
                <div className="space-y-3">
                    <p className="text-xs font-semibold uppercase tracking-wide">
                        Identifikasi Produk
                    </p>
                    <Controller
                        name="product_id"
                        control={control}
                        render={({ field }) => (
                            <SearchableSelect
                                label="Produk dari Katalog"
                                placeholder="Cari kode atau nama produk"
                                options={produkOptions}
                                value={field.value || null}
                                onChange={(v) => {
                                    field.onChange(v ?? '')
                                    handleProdukChange(v ?? '')
                                }}
                                onBlur={field.onBlur}
                                ref={field.ref}
                                error={errors.product_id?.message}
                            />
                        )}
                    />
                </div>

                {/* ── Kemasan & Qty ───────────────────────────────────── */}
                <div className="grid sm:grid-cols-2 gap-3">
                    <Controller
                        name="jenis_kemasan"
                        control={control}
                        render={({ field }) => (
                            <SearchableSelect
                                label="Jenis Kemasan"
                                required
                                searchable={false}
                                clearable={false}
                                placeholder={watchProduk ? 'Pilih kemasan' : 'Pilih produk dulu'}
                                options={kemasanOptions}
                                value={field.value || null}
                                onChange={(v) => field.onChange(v ?? '')}
                                onBlur={field.onBlur}
                                ref={field.ref}
                                disabled={!watchProduk}
                                error={errors.jenis_kemasan?.message}
                                className='leading-5'
                            />
                        )}
                    />
                    <Input
                        label={qtyLabel}
                        type="number"
                        min={1}
                        placeholder="1"
                        error={errors.qty?.message}
                        disabled={!watchKemasan}
                        className='leading-5'
                        {...register('qty')}
                    />
                </div>

                <div className="space-y-2">
                    {kemasanProduk && opsiKemasan.length > 0 && (
                        <p className="text-xs text-gray-500">
                            Kemasan tersedia untuk produk ini:{' '}
                            <span className="font-medium">{opsiKemasan.map((o) => o.label).join(', ')}</span>
                        </p>
                    )}
                    {kelompokAda && (
                        <span className="inline-flex rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-600">
                            {kelompokAda === 'pcs' ? 'FKP kemasan pcs' : 'FKP kemasan zak/ball/karton'}
                        </span>
                    )}
                    {/* <div className="flex items-start gap-2 px-3 py-2.5 rounded-lg border bg-blue-50 border-blue-200">
                        <Info className="w-3.5 h-3.5 text-blue-500 shrink-0 mt-0.5" />
                        <p className="text-xs text-blue-700">
                            Satu FKP hanya boleh berisi kemasan pcs saja atau zak/ball/karton saja.
                            Jika ada keduanya, buat FKP terpisah.
                        </p>
                    </div> */}
                    {kemasanTidakTersedia && (
                        <div className="flex items-start gap-2 px-3 py-2.5 rounded-lg border bg-red-50 border-red-200">
                            <AlertCircle className="w-3.5 h-3.5 text-red-500 shrink-0 mt-0.5" />
                            <p className="text-xs text-red-700">
                                Kemasan <b>{watchKemasan}</b> tidak dimiliki produk ini. Pilih salah satu kemasan yang tersedia.
                            </p>
                        </div>
                    )}
                    {konflikKemasan && (
                        <div className="flex items-start gap-2 px-3 py-2.5 rounded-lg border bg-red-50 border-red-200">
                            <AlertCircle className="w-3.5 h-3.5 text-red-500 shrink-0 mt-0.5" />
                            <p className="text-xs text-red-700">
                                Kemasan ini tidak bisa dicampur dengan item lain di FKP ini
                                ({kelompokAda === 'pcs' ? 'pcs' : 'zak/ball/karton'}). Pilih kemasan yang
                                sesuai, atau buat FKP terpisah.
                            </p>
                        </div>
                    )}
                </div>

                <div className="grid sm:grid-cols-2 gap-3">
                    <Input
                        label="Nomor Produksi"
                        placeholder="1-11503401"
                        required
                        {...register('batch_number')} />
                    <DateField
                        label="Tanggal Kadaluarsa"
                        min={format(
                            addDays(toZonedTime(new Date(), TIMEZONE), 1),
                            'yyyy-MM-dd'
                        )}
                        required
                        error={errors.expired_date?.message}
                        {...register('expired_date')}
                    />
                </div>

                {/* ── Detail Keluhan ──────────────────────────────────── */}
                <div className="space-y-3">
                    <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">
                        Detail Keluhan
                    </p>
                    <Controller
                        name="jenis_keluhan"
                        control={control}
                        render={({ field }) => (
                            <SearchableSelect
                                label="Jenis Keluhan"
                                required
                                searchable={false}
                                clearable={false}
                                placeholder="Pilih jenis keluhan"
                                options={keluhanOptions}
                                value={field.value || null}
                                onChange={(v) => {
                                    field.onChange(v ?? '')
                                    setValue('jenis_keluhan_custom', '')
                                }}
                                onBlur={field.onBlur}
                                ref={field.ref}
                                error={errors.jenis_keluhan?.message}
                            />
                        )}
                    />
                    {/* Muncul hanya saat pilih "Lainnya" */}
                    {watchJenisKeluhan === 'lainnya' && (
                        <Input
                            label="Jelaskan Jenis Keluhan"
                            placeholder="Contoh: Produk menggumpal, warna tidak sesuai..."
                            required
                            error={errors.jenis_keluhan_custom?.message}
                            {...register('jenis_keluhan_custom')}
                        />
                    )}

                    <Textarea
                        label="Deskripsi Keluhan"
                        placeholder="Jelaskan kondisi produk, kapan ditemukan, kondisi gudang distributor dan dampak yang ditimbulkan..."
                        rows={3}
                        className='min-h-36'
                        required
                        error={errors.deskripsi_keluhan?.message}
                        {...register('deskripsi_keluhan')}
                    />

                    {/* ── Sample Keluhan — dropdown bertingkat (BARU) ──────
                        1. Ada Sample Keluhan? Ada / Tidak Ada
                        2. Kalau "Ada" -> Kondisi Sample: Utuh / Terbuka /
                           Kemasan Plastik / Lainnya
                        3. Kalau "Lainnya" -> field teks bebas wajib diisi */}
                    <Controller
                        name="ada_sample_keluhan"
                        control={control}
                        render={({ field }) => (
                            <SearchableSelect
                                label="Ada Sample Keluhan?"
                                searchable={false}
                                clearable={false}
                                options={adaSampleOptions}
                                value={field.value ?? null}
                                onChange={(v) => {
                                    field.onChange(v)
                                    // Reset kondisi_sample & teks bebas kalau balik
                                    // ke "Tidak Ada" — supaya tidak ada data basi
                                    // tersimpan dari pilihan sebelumnya.
                                    if (v !== 'ada') {
                                        setValue('kondisi_sample', undefined)
                                        setValue('kondisi_sample_lainnya', '')
                                    }
                                }}
                                onBlur={field.onBlur}
                                ref={field.ref}
                                error={errors.ada_sample_keluhan?.message}
                            />
                        )}
                    />

                    {watchAdaSampleKeluhan === 'ada' && (
                        <Controller
                            name="kondisi_sample"
                            control={control}
                            render={({ field }) => (
                                <SearchableSelect
                                    label="Kondisi Sample"
                                    required
                                    searchable={false}
                                    clearable={false}
                                    placeholder="Pilih kondisi sample"
                                    options={kondisiSampleOptions}
                                    value={field.value ?? null}
                                    onChange={(v) => {
                                        field.onChange(v)
                                        // Reset teks bebas kalau pindah dari "Lainnya"
                                        // ke opsi lain.
                                        if (v !== 'lainnya') {
                                            setValue('kondisi_sample_lainnya', '')
                                        }
                                    }}
                                    onBlur={field.onBlur}
                                    ref={field.ref}
                                    error={errors.kondisi_sample?.message}
                                />
                            )}
                        />
                    )}

                    {watchAdaSampleKeluhan === 'ada' && watchKondisiSample === 'lainnya' && (
                        <Input
                            label="Jelaskan Kondisi Sample"
                            placeholder="Contoh: sample plastik"
                            required
                            error={errors.kondisi_sample_lainnya?.message}
                            {...register('kondisi_sample_lainnya')}
                        />
                    )}

                    <div className="grid sm:grid-cols-2 gap-3">
                        <DateField
                            label="Tgl. Invoice (Opsional)"
                            min="2025-01-01"
                            max={today}
                            error={errors.tanggal_pembelian?.message}
                            {...register('tanggal_pembelian')}
                        />
                        <DateField
                            label="Tgl. Dikonsumsi (opsional)"
                            min={watchTanggalBeli || '2025-01-01'}
                            max={today}
                            error={errors.tanggal_dikonsumsi?.message}
                            {...register('tanggal_dikonsumsi')}
                        />
                    </div>
                </div>

                {/* ── Foto bukti item ─────────────────────────────────── */}
                <div className="space-y-3">

                    {/* Header */}
                    <div className="flex items-center justify-between">
                        <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">
                            Foto Bukti Produk <span className="text-red-500">*</span>
                        </p>
                        <span className="text-xs text-gray-400">{filesWithMeta.length}/8</span>
                    </div>

                    {/* Chip status foto wajib — hanya muncul jika sudah ada foto */}
                    <div className="flex flex-wrap gap-1.5">
                        <FotoWajibChip label="Foto exp" terpenuhi={cekFotoWajib.exp} />
                        <FotoWajibChip label="Kondisi keluhan" terpenuhi={cekFotoWajib.keluhan} />
                    </div>

                    {isEditSaved && (
                        <div className="space-y-2">
                            <p className="text-[11px] font-medium text-gray-500">Foto tersimpan</p>
                            {localExisting.length === 0 ? (
                                <p className="text-xs text-gray-400">Belum ada foto tersimpan untuk item ini.</p>
                            ) : (
                                <div className="grid grid-cols-3 gap-2">
                                    {localExisting.map((att) => (
                                        <div key={att.id} className="relative group rounded-lg overflow-hidden border border-gray-200">
                                            <AuthenticatedImage
                                                src={att.url}
                                                alt={att.nama_file}
                                                className="w-full h-20 object-cover"
                                            />
                                            <button
                                                type="button"
                                                onClick={() => handleDeleteExisting(att)}
                                                className="absolute top-1 right-1 bg-red-500 text-white rounded-md p-1
                       opacity-0 group-hover:opacity-100 transition-opacity"
                                            >
                                                <Trash className="w-3 h-3" />
                                            </button>
                                            {att.tipe_dokumen && (
                                                <span className="absolute bottom-0 inset-x-0 bg-black/50 text-white
                              text-[9px] text-center py-0.5">
                                                    {att.tipe_dokumen}
                                                </span>
                                            )}
                                        </div>
                                    ))}
                                </div>
                            )}
                            <p className="text-[11px] font-medium text-gray-500 pt-1">Tambah foto baru (opsional)</p>
                        </div>
                    )}

                    {/* Grid foto dengan metadata per item */}
                    <div className="columns-2 gap-2 space-y-2">
                        {filesWithMeta.map((f, idx) => (
                            <div key={idx}
                                className="break-inside-avoid rounded-xl overflow-hiddenflex flex-col"
                            >
                                {/* Thumbnail — tinggi mengikuti rasio asli gambar */}
                                <div className="relative group overflow-hidden">
                                    <img
                                        src={f.preview}
                                        alt={`Foto ${idx + 1}`}
                                        className="w-full h-auto object-cover group-hover:scale-105 transition-all duration-300"
                                    />
                                    <button
                                        type="button"
                                        onClick={() => removeFile(idx)}
                                        className="absolute top-2 right-2 bg-red-500 text-white aspect-square p-2 rounded-lg flex items-center justify-center gap-1 transition-all duration-200"
                                    >
                                        <Trash className="w-4 h-4" />
                                    </button>
                                </div>

                                {/* Metadata */}
                                <div className="p-1.5 space-y-1">
                                    <SearchableSelect
                                        aria-label={`Tipe foto ${idx + 1}`}
                                        options={TIPE_FOTO_OPTIONS}
                                        value={f.tipe_dokumen}
                                        onChange={(v) => {
                                            if (v) updateMeta(idx, 'tipe_dokumen', v)
                                        }}
                                        searchable={false}
                                        clearable={false}
                                        size="xs"
                                    />
                                    <Textarea
                                        value={f.keterangan}
                                        onChange={(e) => updateMeta(idx, 'keterangan', e.target.value)}
                                        placeholder="Tambahkan keterangan foto (opsional)"
                                        // placeholder={{
                                        //     foto_keluhan: "Jelaskan kondisi kerusakan atau keluhan produk...",
                                        //     foto_sample: "Jelaskan kondisi atau karakteristik sample...",
                                        //     foto_expired: "Tuliskan tanggal expired yang tertera...",
                                        //     dokumen_lainnya: "Jelaskan informasi atau tujuan dokumen ini...",
                                        // }[f.tipe_dokumen] ?? "Tambahkan keterangan foto (opsional)"}
                                        rows={2}
                                        className="w-full h-12 text-[10px] px-1.5 py-1 border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 placeholder:text-gray-400 dark:placeholder:text-gray-500 focus:border-brand-400"
                                    />
                                </div>
                            </div>
                        ))}
                    </div>

                    {/* Upload button — tetap tampil selama < 8 */}
                    {filesWithMeta.length < 8 && (
                        <>
                            <input
                                ref={fileRef}
                                type="file"
                                accept="image/jpeg,image/png,image/webp,video/mp4"
                                multiple
                                onChange={handleFileAdd}
                                className="hidden"
                            />
                            <button
                                type="button"
                                onClick={() => fileRef.current?.click()}
                                className="w-full border-2 border-dashed border-gray-200 dark:border-gray-600 rounded-xl py-5
                                               flex items-center justify-center gap-2 text-gray-400 text-sm
                                               hover:border-brand-400 hover:text-brand-500 hover:bg-brand-50 transition-all"
                            >
                                <Upload className="w-4 h-4" />
                                Pilih foto bukti
                            </button>
                        </>
                    )}
                </div>

                {fotoError && (
                    <div className="flex items-start gap-2 px-3 py-2.5 rounded-lg border bg-red-50 border-red-200">
                        <AlertCircle className="w-3.5 h-3.5 text-red-500 shrink-0 mt-0.5" />
                        <p className="text-xs text-red-700">
                            {(() => {
                                const fotoKurang = [
                                    !cekFotoWajib.exp && 'foto exp',
                                    !cekFotoWajib.keluhan && 'foto kondisi keluhan',
                                ].filter(Boolean) as string[]
                                return (
                                    <>
                                        Foto wajib belum lengkap.{' '}
                                        <span className="font-semibold">Tambahkan {fotoKurang.join(' dan ')}.</span>
                                    </>
                                )
                            })()}
                        </p>
                    </div>
                )}

                {/* ── Footer ──────────────────────────────────────────── */}
                <div className="flex gap-2 justify-end pt-4 border-t border-gray-100 dark:border-gray-400">
                    <button type="button" onClick={handleCancel} className="btn-outline" disabled={isSaving}>
                        Batal
                    </button>
                    <button
                        type="submit"
                        className="btn-primary"
                        // disabled={isSaving || (!isEdit && !semuaFotoWajibAda)}
                        disabled={konflikKemasan || kemasanTidakTersedia}
                        title={
                            kemasanTidakTersedia
                                ? 'Pilih kemasan yang dimiliki produk ini'
                                : konflikKemasan
                                    ? 'Kemasan tidak boleh dicampur dengan item lain di FKP ini'
                                    : !isEdit && !semuaFotoWajibAda
                                        ? 'Lengkapi foto wajib terlebih dahulu'
                                        : undefined
                        }
                    >
                        {isSaving
                            ? <span className="flex items-center gap-2">
                                <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                                Menyimpan...
                            </span>
                            : <span className="flex items-center gap-2">
                                <Plus className="w-4 h-4" />
                                {isEdit ? 'Update Item' : 'Tambah Item'}
                            </span>
                        }
                    </button>
                </div>
            </form>
        </Modal>
    )
}