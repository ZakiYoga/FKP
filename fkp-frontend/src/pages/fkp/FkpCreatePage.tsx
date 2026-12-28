import api from '@/lib/axios'
import { useNavigate } from 'react-router-dom'
import { Controller, useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { ArrowLeft, Plus, Trash2, Package, Loader2, Info, AlertCircle, MapPin, Send, Pencil, FileText, CirclePlus } from 'lucide-react'
import { useState, useEffect, useRef } from 'react'
import { useCreateFkp, useDistributors, useOutlets, useProducts } from '@/hooks/useFkp'
import { Input } from '@/components/ui/Input'
import { SearchableSelect } from '@/components/ui/SearchableSelect'
import { Textarea } from '@/components/ui/Textarea'
import { FkpItemFormModal, type FileWithMeta } from '@/components/fkp/FkpItemFormModal'
import { useKodeRole } from '@/store/authStore'
import type { FkpItemCreatePayload } from '@/types'
import { JENIS_KELUHAN_LABEL } from '@/types'
import { toast } from '@/lib/toast'
import { fkpApi } from '@/api/fkp'
import type { ItemFormData } from '@/schemas/itemFKPSchema'
import { cekCampurKemasan } from '@/lib/kemasan'
import PageHeader from '@/components/ui/PageHeader'
import { useItemDrafts } from '@/hooks/useItemDrafts'
import { UnsavedChangesGuard } from '@/components/ui/UnsavedChangesGuard'


// ─── Schema header FKP ────────────────────────────────────────────────────────
// outlet_id WAJIB diisi untuk role outlet (divalidasi via superRefine, karena
// wajib/tidaknya bergantung pada role — schema di-build ulang per render
// dengan isOutlet sebagai closure variable).
function buildHeaderSchema(isOutlet: boolean) {
    return z.object({
        distributor_id: z.string().min(1, 'Distributor wajib dipilih'),
        outlet_id: z.string().optional(),
        lokasi_pembelian: z.string().min(3, 'Lokasi pembelian wajib diisi'),
        // prioritas:           z.enum(['top_urgent', 'urgent', 'reguler', 'low']),
        catatan_distributor: z.string().optional(),
    }).superRefine((d, ctx) => {
        if (isOutlet && !d.outlet_id) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                message: 'Outlet wajib dipilih',
                path: ['outlet_id'],
            })
        }
    })
}
type HeaderForm = z.infer<ReturnType<typeof buildHeaderSchema>>

// ─── Item lokal (belum di-POST ke BE) ────────────────────────────────────────
interface LocalItem {
    _key: string
    formData: ItemFormData
    payload: FkpItemCreatePayload
    files: FileWithMeta[]
    namaLabel: string
}

// ─── Component ────────────────────────────────────────────────────────────────
export function FkpCreatePage() {
    const navigate = useNavigate()
    const kodeRole = useKodeRole()

    const [items, setItems] = useState<LocalItem[]>([])
    const [modalOpen, setModalOpen] = useState(false)
    const [isSavingItem, setIsSaving] = useState(false)
    const [resetKey, setResetKey] = useState(0)
    const [lokasiMode, setLokasiMode] = useState<'hierarki' | 'online' | 'lain' | null>(null)
    const [editingKey, setEditingKey] = useState<string | null>(null)
    const editingItem = items.find((i) => i._key === editingKey) ?? null
    const [submitMode, setSubmitMode] = useState<'draft' | 'submit'>('draft')
    const drafts = useItemDrafts()
    const [modalDirty, setModalDirty] = useState(false)
    const savedRef = useRef(false)

    const { mutateAsync: createFkp, isPending: isCreating } = useCreateFkp()
    const isOutlet = kodeRole === 'outlet'
    const isDistributor = kodeRole === 'distributor'

    const { data: distributors = [], isLoading: loadingDist } = useDistributors()
    const { data: products = [], isLoading: loadingProd } = useProducts()

    const {
        register, control, handleSubmit, watch, setValue,
        formState: { errors, dirtyFields },
    } = useForm<HeaderForm>({
        resolver: zodResolver(buildHeaderSchema(isOutlet)),
        // defaultValues: { prioritas: 'reguler' },
    })

    const hasUnsaved = Object.keys(dirtyFields).length > 0 ||
        items.length > 0 || drafts.hasDraft || modalDirty

    const watchDistributor = watch('distributor_id')
    const watchOutlet = watch('outlet_id')
    const watchLokasiPembelian = watch('lokasi_pembelian')

    useEffect(() => {
        if (distributors.length === 1 && !watchDistributor)
            setValue('distributor_id', distributors[0].id, { shouldValidate: true })
    }, [distributors, watchDistributor, setValue])

    // useOutlets sudah terfilter oleh backend: untuk role outlet, hanya
    // mengembalikan outlet yang pic_user_id-nya = user yang sedang login.
    // Bisa berjumlah lebih dari 1 — seorang user boleh jadi PIC di banyak
    // outlet pada distributor yang sama (ditambahkan admin saat create outlet).
    const { data: outlets = [], isLoading: loadingOutlets } = useOutlets(watchDistributor)

    // Saat distributor berganti, outlet terpilih dari distributor lama tidak valid lagi —
    // reset (semua role) supaya tidak terkirim outlet_id yang salah pasangan distributor.
    // Penanda auto-select ikut di-reset agar distributor baru bisa auto-select lagi.
    const autoSelectedOutletFor = useRef<string | null>(null)
    useEffect(() => {
        autoSelectedOutletFor.current = null
        setValue('outlet_id', '')
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [watchDistributor])

    // Auto-select HANYA saat persis 1 outlet (semua role). Jika >1, user memilih
    // sendiri — jangan menebak. Hanya sekali per distributor: untuk role selain outlet
    // (outlet opsional), user yang sengaja mengosongkan pilihan tidak dipilihkan lagi.
    useEffect(() => {
        if (loadingOutlets || !watchDistributor) return
        if (outlets.length !== 1 || watchOutlet) return
        if (autoSelectedOutletFor.current === watchDistributor) return
        autoSelectedOutletFor.current = watchDistributor
        setValue('outlet_id', outlets[0].id, { shouldValidate: true })
    }, [loadingOutlets, outlets, watchOutlet, watchDistributor, setValue])

    useEffect(() => {
        // Default tab begitu distributor termuat & user belum pilih mode apa pun
        if (lokasiMode === null) {
            if (distributors.length > 0) setLokasiMode('hierarki')
            return
        }

        if (lokasiMode === 'hierarki') {
            if (distributors.length === 1) {
                const d = distributors[0]
                setValue(
                    'lokasi_pembelian',
                    `[${d.kode_distributor}] ${d.nama_perusahaan}`,
                    { shouldValidate: true }
                )
            } else {
                // 0 atau >1 distributor → jangan menebak, user wajib pilih manual
                setValue('lokasi_pembelian', '')
            }
        } else if (lokasiMode === 'online') {
            setValue('lokasi_pembelian', 'Online / E-commerce', { shouldValidate: true })
        } else if (lokasiMode === 'lain') {
            setValue('lokasi_pembelian', '')
        }
    }, [lokasiMode, distributors, setValue])

    const outletBelumTerdaftar = isOutlet && !loadingDist && distributors.length === 0
    const distributorOptions = distributors.map((d) => ({
        value: d.id,
        label: `[${d.kode_distributor}] ${d.nama_perusahaan}`,
    }))
    const outletOptions = outlets.map((o) => ({
        value: o.id,
        label: `[${o.kode_outlet}] ${o.nama_toko}`,
    }))
    const lokasi_pembelian = watch('lokasi_pembelian')
    const campurKemasan = cekCampurKemasan(
        items.map((i) => i.payload),
        Object.fromEntries(products.map((p) => [p.id, p.nama_produk])),
    )
    const openAddItemModal = () => {
        setEditingKey(null)
        setResetKey((k) => k + 1)
        setModalOpen(true)
    }

    const openEditItemModal = (item: LocalItem) => {
        setEditingKey(item._key)
        setResetKey((k) => k + 1)
        setModalOpen(true)
    }

    // ── Tambah item ke daftar lokal ───────────────────────────────────────────
    const handleItemSave = async (
        payload: FkpItemCreatePayload,
        files: FileWithMeta[],
        formData: ItemFormData,
    ) => {
        setIsSaving(true)
        try {
            const prod = products.find((p) => p.id === payload.product_id)
            const namaLabel = prod
                ? `[${prod.kode_produk}] ${prod.nama_produk}`
                : 'Produk'

            if (editingKey) {
                setItems((prev) => prev.map((i) =>
                    i._key === editingKey ? { ...i, formData, payload, files, namaLabel } : i
                ))
                setEditingKey(null)
            } else {
                setItems((prev) => [
                    ...prev,
                    { _key: crypto.randomUUID(), formData, payload, files, namaLabel },
                ])
            }
            setModalOpen(false)
        } finally {
            setIsSaving(false)
        }
    }

    const removeItem = (key: string) => {
        drafts.remove(key)
        setItems((prev) => prev.filter((i) => i._key !== key))
    }

    // ── Submit FKP ───────────────────────────────────────────────────────────
    const onSubmit = async (header: HeaderForm) => {
        if (items.length === 0) { toast.error('Tambahkan minimal 1 item produk.'); return }
        if (campurKemasan) { toast.error('Pisahkan item pcs dan zak/ball/karton ke FKP berbeda.'); return }
        try {
            const fkp = await createFkp({
                distributor_id: header.distributor_id,
                // outlet_id selalu dikirim eksplisit (termasuk untuk role outlet) —
                // backend tidak lagi mengandalkan auto-fill untuk kasus multi-outlet.
                outlet_id: header.outlet_id || null,
                // prioritas:           header.prioritas,
                lokasi_pembelian: header.lokasi_pembelian || null,
                catatan_distributor: header.catatan_distributor || null,
                items: items.map((i) => i.payload),
            })

            // Upload foto per item — kirim tipe_dokumen & keterangan
            for (const [idx, localItem] of items.entries()) {
                if (!localItem.files.length) continue

                const createdItem = fkp.items[idx]
                if (!createdItem) continue

                for (const f of localItem.files) {
                    const form = new FormData()

                    form.append('file', f.file)
                    form.append('tipe_dokumen', f.tipe_dokumen)

                    if (f.keterangan) {
                        form.append('keterangan', f.keterangan)
                    }

                    await api.post(`/fkp/${fkp.id}/attachments`, form, {
                        headers: {
                            'Content-Type': 'multipart/form-data',
                        },
                        params: {
                            fkp_item_id: createdItem.id,
                            tipe_dokumen: f.tipe_dokumen,
                            ...(f.keterangan ? { keterangan: f.keterangan } : {}),
                        },
                    })
                }
            }

            savedRef.current = true
            navigate(`/fkp/${fkp.id}`)
        } catch { /* error di-handle oleh mutation onError */ }
    }

    return (
        <div className="mx-auto w-full min-w-0 animate-fade-in">

            {/* Page header */}
            <PageHeader
                className="mb-4 sm:mb-6"
                title="Buat FKP Baru"
                description="Isi identitas keluhan lalu tambahkan item produk"
                backButton={
                    <button
                        onClick={() => navigate(-1)}
                        className="btn-ghost btn-sm p-2 shrink-0"
                        aria-label="Kembali"
                    >
                        <ArrowLeft className="w-4 h-4" />
                    </button>
                }
            />

            {/* Banner outlet belum terdaftar */}
            {outletBelumTerdaftar && (
                <div className="flex items-start gap-3 p-3 sm:p-4 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-xl mb-4 sm:mb-6">
                    <Info className="w-5 h-5 text-amber-500 dark:text-amber-400 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                        <p className="text-sm font-semibold text-amber-800 dark:text-amber-200">Outlet belum terdaftar di distributor</p>
                        <p className="text-sm text-amber-700 dark:text-amber-300 mt-0.5">
                            Hubungi admin atau APSM untuk mendaftarkan outlet Anda.
                        </p>
                    </div>
                </div>
            )}


            <form onSubmit={handleSubmit(onSubmit)} className="space-y-4 sm:space-y-6">
                {/* 1 kolom di mobile/tablet, 2 kolom mulai lg (ruang sudah dikurangi sidebar) */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">

                    {/* ── Section 1: Identitas FKP ─────────────────────── */}
                    <div className="card min-w-0 dark:bg-gray-900 dark:border dark:border-gray-700">
                        <div className="card-header dark:border-gray-700">
                            <h2 className="font-semibold flex items-center gap-2">
                                <span className="w-6 h-6 rounded-full bg-brand-600 text-white text-xs
                                             flex items-center justify-center font-bold shrink-0">1</span>
                                Identitas FKP
                            </h2>
                        </div>
                        <div className="card-body space-y-4">
                            {!outletBelumTerdaftar && (
                                <div>
                                    <Controller
                                        name="distributor_id"
                                        control={control}
                                        render={({ field }) => (
                                            <SearchableSelect
                                                label="Distributor" required
                                                placeholder={loadingDist ? 'Memuat...' : 'Cari atau pilih distributor'}
                                                options={distributorOptions}
                                                value={field.value || null}
                                                onChange={(v) => field.onChange(v ?? '')}
                                                onBlur={field.onBlur}
                                                ref={field.ref}
                                                loading={loadingDist}
                                                disabled={(isOutlet || isDistributor) && distributors.length === 1}
                                                error={errors.distributor_id?.message}
                                            />
                                        )}
                                    />
                                    {(isOutlet || isDistributor) && distributors.length === 1 && (
                                        <p className="text-xs text-gray-400 dark:text-gray-500 mt-1">
                                            {isOutlet ? 'Outlet Anda terdaftar di distributor ini.' : 'Distributor Anda.'}
                                        </p>
                                    )}
                                </div>
                            )}

                            {watchDistributor && (
                                // Role outlet: dropdown berisi HANYA outlet milik user ini
                                // (sudah difilter backend by pic_user_id). Wajib dipilih —
                                // divalidasi lewat superRefine di schema, bukan disabled,
                                // karena bisa lebih dari 1 pilihan (multi-outlet PIC).
                                isOutlet ? (
                                    outlets.length > 0 && (
                                        <div>
                                            <Controller
                                                name="outlet_id"
                                                control={control}
                                                render={({ field }) => (
                                                    <SearchableSelect
                                                        label="Outlet" required
                                                        placeholder={loadingOutlets ? 'Memuat...' : 'Pilih outlet Anda'}
                                                        options={outletOptions}
                                                        value={field.value || null}
                                                        onChange={(v) => field.onChange(v ?? '')}
                                                        onBlur={field.onBlur}
                                                        ref={field.ref}
                                                        loading={loadingOutlets}
                                                        // Outlet milik PIC biasanya sedikit: cukup select biasa
                                                        searchable={outlets.length > 5}
                                                        clearable={false}
                                                        error={errors.outlet_id?.message}
                                                    />
                                                )}
                                            />
                                            <p className="text-xs text-gray-400 dark:text-gray-500 mt-1">
                                                {outlets.length === 1
                                                    ? 'Keluhan tercatat atas nama outlet Anda.'
                                                    : 'Anda terdaftar sebagai PIC di lebih dari satu outlet — pilih salah satu.'}
                                            </p>
                                        </div>
                                    )
                                ) : (
                                    outlets.length > 0 && (
                                        <div>
                                            <Controller
                                                name="outlet_id"
                                                control={control}
                                                render={({ field }) => (
                                                    <SearchableSelect
                                                        label="Outlet (opsional)"
                                                        placeholder="Cari atau pilih outlet"
                                                        options={outletOptions}
                                                        value={field.value || null}
                                                        onChange={(v) => field.onChange(v ?? '')}
                                                        onBlur={field.onBlur}
                                                        ref={field.ref}
                                                        loading={loadingOutlets}
                                                    />
                                                )}
                                            />
                                            {outlets.length === 1 && watchOutlet === outlets[0].id && (
                                                <p className="text-xs text-gray-400 dark:text-gray-500 mt-1">
                                                    Hanya ada satu outlet di distributor ini, otomatis dipilih.
                                                </p>
                                            )}
                                        </div>
                                    )
                                )
                            )}

                            {/* <Select label="Prioritas" required error={errors.prioritas?.message}
                            {...register('prioritas')}>
                            <option value="top_urgent">🔴 Top Urgent</option>
                            <option value="urgent">🟠 Urgent</option>
                            <option value="reguler">🟢 Reguler</option>
                            <option value="low">🔵 Low</option>
                        </Select> */}

                            <div>
                                {/* Lokasi Pembelian — Smart Selector */}
                                <div>
                                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                                        Lokasi Pembelian <span className="text-red-500 dark:text-red-400">*</span>
                                    </label>

                                    {/* Segmented control — bertumpuk di layar sangat kecil, berdampingan mulai sm */}
                                    <div className="flex flex-col sm:flex-row rounded-lg border border-gray-200 dark:border-gray-700 overflow-hidden mb-3">
                                        {/* onClick cuma ganti mode, value diurus effect di atas */}
                                        <button type="button" onClick={() => setLokasiMode('hierarki')}
                                            className={`sm:flex-1 px-3 py-2 text-sm transition-colors ${lokasiMode === 'hierarki'
                                                ? 'bg-brand-600 text-white font-medium' : 'bg-white text-gray-500 hover:bg-gray-50 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700'}`}>
                                            Dari distributor outlet
                                        </button>
                                        {/* <button type="button" onClick={() => setLokasiMode('online')}
                                            className={`sm:flex-1 px-3 py-2 text-sm border-t sm:border-t-0 sm:border-l border-gray-200 dark:border-gray-700 transition-colors ${lokasiMode === 'online'
                                                ? 'bg-brand-600 text-white font-medium' : 'bg-white text-gray-500 hover:bg-gray-50 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700'}`}>
                                            Online / E-commerce
                                        </button> */}
                                        <button type="button" onClick={() => setLokasiMode('lain')}
                                            className={`sm:flex-1 px-3 py-2 text-sm border-t sm:border-t-0 sm:border-l border-gray-200 dark:border-gray-700 transition-colors ${lokasiMode === 'lain'
                                                ? 'bg-brand-600 text-white font-medium' : 'bg-white text-gray-500 hover:bg-gray-50 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700'}`}>
                                            Lokasi lain / Subdist
                                        </button>
                                    </div>

                                    {/* Mode: dari hierarki */}
                                    {lokasiMode === 'hierarki' && (
                                        <div className="space-y-2">
                                            {distributors.length === 1 ? (
                                                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 p-3 rounded-xl border border-brand-400 bg-brand-50 dark:bg-brand-900/20">
                                                    <p className="min-w-0 break-words text-sm font-medium text-gray-800 dark:text-gray-100">{distributors[0].nama_perusahaan}</p>
                                                    <p className="text-xs text-gray-400 dark:text-gray-500 ml-auto">{distributors[0].kode_distributor}</p>
                                                </div>
                                            ) : (
                                                distributors.map((d) => {
                                                    const value = `[${d.kode_distributor}] ${d.nama_perusahaan}`
                                                    const isChecked = watch('lokasi_pembelian') === value   // fix: banding value lengkap
                                                    return (
                                                        <label key={d.id}
                                                            className={`flex items-center gap-3 p-3 rounded-xl border cursor-pointer transition-colors ${isChecked
                                                                ? 'border-brand-400 bg-brand-50 dark:bg-brand-900/20' : 'border-gray-200 dark:border-gray-700 hover:border-gray-300 dark:hover:border-gray-600'}`}>
                                                            <input
                                                                type="radio"
                                                                name="lokasi_radio"
                                                                className="accent-brand-600 shrink-0"
                                                                checked={isChecked}
                                                                onChange={() => setValue('lokasi_pembelian', value, { shouldValidate: true, shouldDirty: true })}
                                                            />
                                                            <div className="min-w-0 flex-1">
                                                                <p className="text-sm font-medium text-gray-800 dark:text-gray-100 break-words">{d.nama_perusahaan}</p>
                                                                <p className="text-xs text-gray-400 dark:text-gray-500">{d.kode_distributor}</p>
                                                            </div>
                                                            {isChecked && (
                                                                <span className="shrink-0 whitespace-nowrap text-xs bg-brand-100 dark:bg-brand-900/50 text-brand-700 dark:text-brand-300 px-2 py-0.5 rounded-full">
                                                                    ✓<span className="hidden sm:inline"> Terisi otomatis</span>
                                                                </span>
                                                            )}
                                                        </label>
                                                    )
                                                })
                                            )}
                                            <input type="hidden" {...register('lokasi_pembelian')} />
                                            {errors.lokasi_pembelian && (
                                                <p className="text-xs text-red-500 dark:text-red-400 mt-1">{errors.lokasi_pembelian.message}</p>
                                            )}
                                        </div>
                                    )}

                                    {/* {lokasiMode === 'online' && (
                                        <div className="space-y-2">
                                            <label className="flex items-center gap-3 p-3 rounded-xl border cursor-pointer transition-colors bg-brand-50 dark:bg-brand-900/20 border-brand-400">
                                                <input
                                                    type="radio"
                                                    name="lokasi_radio"
                                                    className="accent-brand-600"
                                                    checked
                                                    onChange={() => { }}
                                                />
                                                <div>
                                                    <p className="text-sm font-medium text-gray-800 dark:text-gray-100">Online / E-commerce</p>
                                                    <p className="text-xs text-gray-400 dark:text-gray-500">Shopee, Tokopedia, Lazada, dll.</p>
                                                </div>
                                            </label>
                                            <input type="hidden" {...register('lokasi_pembelian')} />
                                        </div>
                                    )} */}

                                    {/* Mode: lokasi lain → input manual */}
                                    {lokasiMode === 'lain' && (
                                        <div>
                                            <Input
                                                placeholder="Contoh: Toko Barokah, Jl. Slamet Riyadi No. 12"
                                                icon={<MapPin className="w-4 h-4" />}
                                                error={errors.lokasi_pembelian?.message}
                                                {...register('lokasi_pembelian')}
                                            />
                                        </div>
                                    )}

                                    {/* Belum pilih mode */}
                                    {lokasiMode === null && errors.lokasi_pembelian && (
                                        <p className="text-xs text-red-500 dark:text-red-400 mt-1">{errors.lokasi_pembelian.message}</p>
                                    )}

                                    <p className="text-xs text-gray-400 dark:text-gray-500 mt-1">
                                        Semua produk dalam 1 FKP diasumsikan dari lokasi yang sama.
                                    </p>
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* ── Section 2: Item Produk ───────────────────────── */}
                    <div className="card min-w-0 dark:bg-gray-900 dark:border dark:border-gray-700">
                        <div className="card-header dark:border-gray-700">
                            <div className="flex items-center justify-between gap-2">
                                <h2 className="font-semibold flex items-center gap-2">
                                    <span className="w-6 h-6 rounded-full bg-brand-600 text-white text-xs
                                                 flex items-center justify-center font-bold shrink-0">2</span>
                                    Item Produk
                                </h2>
                                <span className="text-xs text-gray-400 dark:text-gray-500 shrink-0">{items.length} item</span>
                            </div>
                        </div>
                        <div className="card-body space-y-3">
                            {items.length === 0 && (
                                <div className="flex items-start gap-3 p-3 bg-amber-50 dark:bg-amber-950/40 rounded-lg border border-amber-200 dark:border-amber-800">
                                    <AlertCircle className="w-4 h-4 text-amber-500 dark:text-amber-400 shrink-0 mt-0.5" />
                                    <p className="text-xs text-amber-700 dark:text-amber-300">
                                        Minimal 1 item produk wajib ditambahkan sebelum menyimpan FKP.
                                    </p>
                                </div>
                            )}

                            {items.map((item, idx) => {
                                const keluhan = JENIS_KELUHAN_LABEL[item.payload.jenis_keluhan] ?? item.payload.jenis_keluhan
                                const qtyLabel = item.payload.qty > 0
                                    ? `${item.payload.qty} ${item.payload.jenis_kemasan ?? 'unit'}`
                                    : ''

                                return (
                                    <div
                                        key={item._key}
                                        className="flex items-start gap-2 sm:gap-3 p-3 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800"
                                    >
                                        <div className="w-7 h-7 rounded-full dark:text-secondary-100 text-secondary-900 dark:bg-secondary-700 bg-secondary-300 text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">{idx + 1}</div>
                                        <div className="flex-1 min-w-0">
                                            {/* break-words (bukan truncate): nama produk panjang turun ke baris berikutnya */}
                                            <p className="text-sm font-semibold text-gray-800 dark:text-gray-100 break-words">{item.namaLabel}</p>
                                            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5 break-words">
                                                {keluhan}
                                                {qtyLabel && <> · <span className="font-medium text-gray-700 dark:text-gray-300">{qtyLabel}</span></>}
                                            </p>
                                            {item.files.length > 0 && (
                                                <p className="text-xs text-brand-600 dark:text-brand-400 mt-1">
                                                    📎 {item.files.length} foto terlampir
                                                </p>
                                            )}
                                        </div>
                                        <div className="flex items-center shrink-0">
                                            <button
                                                type="button"
                                                onClick={() => openEditItemModal(item)}
                                                aria-label="Edit item"
                                                className="p-2 sm:p-1.5 text-gray-400 hover:text-brand-600 hover:bg-brand-50 dark:hover:text-brand-400 dark:hover:bg-brand-900/30 rounded-lg transition-colors"
                                            >
                                                <Pencil className="w-4 h-4" />
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => removeItem(item._key)}
                                                aria-label="Hapus item"
                                                className="p-2 sm:p-1.5 text-gray-400 hover:text-red-500 hover:bg-red-50 dark:hover:text-red-400 dark:hover:bg-red-900/30 rounded-lg transition-colors"
                                            >
                                                <Trash2 className="w-4 h-4" />
                                            </button>
                                        </div>
                                    </div>
                                )
                            })}

                            {campurKemasan && (
                                <div className="p-3 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 rounded-lg text-xs text-red-700 dark:text-red-300 space-y-1 break-words">
                                    <p>{campurKemasan.pesan}</p>
                                    <p><b>Item pcs:</b> {campurKemasan.itemPcs.join(', ')}</p>
                                    <p><b>Item zak/ball/karton:</b> {campurKemasan.itemNon.join(', ')}</p>
                                </div>
                            )}

                            <button type="button" onClick={openAddItemModal} disabled={loadingProd}
                                className="w-full border-2 border-dashed border-gray-200 dark:border-gray-700 rounded-xl py-4 flex items-center justify-center gap-2 text-gray-400 dark:text-gray-500 text-sm hover:border-brand-400 hover:text-brand-500 hover:bg-brand-50 dark:hover:bg-brand-900/20 transition-all">
                                <Plus className="w-4 h-4" /> Tambah Item Produk
                            </button>
                        </div>
                    </div>

                </div>

                {/* ── Section 3: Catatan ───────────────────────────── */}
                <div className="card dark:bg-gray-900 dark:border dark:border-gray-700">
                    <div className="card-header dark:border-gray-700">
                        <h2 className="font-semibold text-gray-900 dark:text-gray-100">Catatan Tambahan</h2>
                    </div>
                    <div className="card-body">
                        <Textarea
                            placeholder="Catatan tambahan, kondisi penyimpanan, atau info lain yang relevan..."
                            rows={3}
                            {...register('catatan_distributor')}
                        />
                    </div>
                </div>

                {/* ── Actions ─────────────────────────────────────── */}
                {/* Mobile: tombol penuh lebar, aksi utama (Submit) di paling atas, Batal di paling bawah.
                    Desktop (sm+): Batal di kiri, Simpan Draft + Submit di kanan. */}
                <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-3 pb-8">
                    <button type="button" onClick={() => navigate('/fkp')}
                        className="w-full sm:w-auto btn-outline" disabled={isCreating}>
                        Batal
                    </button>
                    <div className="flex flex-col-reverse sm:flex-row sm:items-center gap-2 w-full sm:w-auto">
                        <button
                            type="submit"
                            onClick={() => setSubmitMode('draft')}
                            disabled={isCreating || outletBelumTerdaftar || !lokasi_pembelian || items.length === 0 || !!campurKemasan}
                            className="btn-outline w-full sm:w-auto">
                            {isCreating && submitMode === 'draft'
                                ? <><Loader2 className="w-4 h-4 animate-spin" /> Menyimpan...</>
                                : <><Package className="w-4 h-4" />Simpan Draft</>}
                        </button>
                        <button
                            type="submit"
                            onClick={() => setSubmitMode('submit')}
                            disabled={isCreating || outletBelumTerdaftar || !lokasi_pembelian || items.length === 0}
                            className="btn-primary w-full sm:w-auto">
                            {isCreating && submitMode === 'submit'
                                ? <><Loader2 className="w-4 h-4 animate-spin" /> Mengajukan...</>
                                : <><Send className="w-4 h-4" />Submit</>}
                        </button>
                    </div>
                </div>
            </form>

            <FkpItemFormModal
                isOpen={modalOpen}
                onClose={() => { setModalOpen(false); setEditingKey(null) }}
                products={products}
                resetKey={resetKey}
                initialData={editingItem?.formData ?? null}
                initialFiles={editingItem?.files}
                existingItems={items.filter((i) => i._key !== editingKey).map((i) => i.payload)}
                variant={editingItem ? 'edit-saved' : 'add'}
                draftKey={editingKey ?? 'add'}
                drafts={drafts}
                onDirtyChange={setModalDirty}
                onSave={handleItemSave}
                isSaving={isSavingItem}
            />

            <UnsavedChangesGuard when={hasUnsaved} bypassRef={savedRef} />
        </div>
    )
}