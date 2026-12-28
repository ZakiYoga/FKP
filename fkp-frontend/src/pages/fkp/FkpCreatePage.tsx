import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Controller, useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import {
    AlertCircle, ArrowLeft, Info, Loader2, MapPin, Package, Pencil, Plus, Send, Trash2,
} from 'lucide-react'
import api from '@/lib/axios'
import { fkpApi } from '@/api/fkp'
import { useCreateFkp, useDistributors, useOutlets, useProducts } from '@/hooks/useFkp'
import { useItemDrafts } from '@/hooks/useItemDrafts'
import { useKodeRole } from '@/store/authStore'
import { toast } from '@/lib/toast'
import { cekCampurKemasan } from '@/lib/kemasan'
import { Input } from '@/components/ui/Input'
import { SearchableSelect } from '@/components/ui/SearchableSelect'
import { Textarea } from '@/components/ui/Textarea'
import PageHeader from '@/components/ui/PageHeader'
import { UnsavedChangesGuard } from '@/components/ui/UnsavedChangesGuard'
import { FkpItemFormModal, type FileWithMeta } from '@/components/fkp/FkpItemFormModal'
import type { ItemFormData } from '@/schemas/itemFKPSchema'
import { JENIS_KELUHAN_LABEL, type FkpItemCreatePayload } from '@/types'

// ─── Schema header FKP ────────────────────────────────────────────────────────
// outlet_id hanya wajib untuk role outlet.
function buildHeaderSchema(isOutlet: boolean) {
    return z.object({
        distributor_id: z.string().min(1, 'Distributor wajib dipilih'),
        outlet_id: z.string().optional(),
        lokasi_pembelian: z.string().min(3, 'Lokasi pembelian wajib diisi'),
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
type SubmitMode = 'draft' | 'submit'
type LokasiMode = 'hierarki' | 'lain'

// Item lokal (belum di-POST ke BE)
interface LocalItem {
    _key: string
    formData: ItemFormData
    payload: FkpItemCreatePayload
    files: FileWithMeta[]
    namaLabel: string
}

// ─── Style bersama ────────────────────────────────────────────────────────────
const CARD = 'card min-w-0 dark:bg-gray-900 dark:border dark:border-gray-700'
const HINT = 'text-xs text-gray-400 dark:text-gray-500 mt-1'

const segmentClass = (active: boolean) =>
    `sm:flex-1 px-3 py-2 text-sm transition-colors ${active
        ? 'bg-brand-600 text-white font-medium'
        : 'bg-white text-gray-500 hover:bg-gray-50 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700'}`

// ─── Upload ───────────────────────────────────────────────────────────────────
function uploadFoto(fkpId: string, itemId: string, f: FileWithMeta) {
    const meta = {
        tipe_dokumen: f.tipe_dokumen,
        ...(f.keterangan ? { keterangan: f.keterangan } : {}),
    }
    const form = new FormData()
    form.append('file', f.file)
    Object.entries(meta).forEach(([key, value]) => form.append(key, value))

    return api.post(`/fkp/${fkpId}/attachments`, form, {
        headers: { 'Content-Type': 'multipart/form-data' },
        params: { fkp_item_id: itemId, ...meta },
    })
}

// ─── Sub-komponen ─────────────────────────────────────────────────────────────
function StepTitle({ step, children }: { step: number; children: React.ReactNode }) {
    return (
        <h2 className="font-semibold flex items-center gap-2">
            <span className="w-6 h-6 rounded-full bg-brand-600 text-white text-xs flex items-center justify-center font-bold shrink-0">
                {step}
            </span>
            {children}
        </h2>
    )
}

interface ItemCardProps {
    item: LocalItem
    nomor: number
    onEdit: () => void
    onRemove: () => void
}

function ItemCard({ item, nomor, onEdit, onRemove }: ItemCardProps) {
    const { jenis_keluhan, qty, jenis_kemasan } = item.payload

    return (
        <div className="flex items-start gap-2 sm:gap-3 p-3 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800">
            <div className="w-7 h-7 rounded-full dark:text-secondary-100 text-secondary-900 dark:bg-secondary-700 bg-secondary-300 text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                {nomor}
            </div>
            <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-gray-800 dark:text-gray-100 break-words">{item.namaLabel}</p>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5 break-words">
                    {JENIS_KELUHAN_LABEL[jenis_keluhan] ?? jenis_keluhan}
                    {qty > 0 && (
                        <> · <span className="font-medium text-gray-700 dark:text-gray-300">{qty} {jenis_kemasan ?? 'unit'}</span></>
                    )}
                </p>
                {item.files.length > 0 && (
                    <p className="text-xs text-brand-600 dark:text-brand-400 mt-1">📎 {item.files.length} foto terlampir</p>
                )}
            </div>
            <div className="flex items-center shrink-0">
                <button type="button" onClick={onEdit} aria-label="Edit item"
                    className="p-2 sm:p-1.5 text-gray-400 hover:text-brand-600 hover:bg-brand-50 dark:hover:text-brand-400 dark:hover:bg-brand-900/30 rounded-lg transition-colors">
                    <Pencil className="w-4 h-4" />
                </button>
                <button type="button" onClick={onRemove} aria-label="Hapus item"
                    className="p-2 sm:p-1.5 text-gray-400 hover:text-red-500 hover:bg-red-50 dark:hover:text-red-400 dark:hover:bg-red-900/30 rounded-lg transition-colors">
                    <Trash2 className="w-4 h-4" />
                </button>
            </div>
        </div>
    )
}

// ─── Halaman ──────────────────────────────────────────────────────────────────
export function FkpCreatePage() {
    const navigate = useNavigate()
    const kodeRole = useKodeRole()
    const isOutlet = kodeRole === 'outlet'
    const isDistributor = kodeRole === 'distributor'

    const [items, setItems] = useState<LocalItem[]>([])
    const [modalOpen, setModalOpen] = useState(false)
    const [modalDirty, setModalDirty] = useState(false)
    const [resetKey, setResetKey] = useState(0)
    const [editingKey, setEditingKey] = useState<string | null>(null)
    const [lokasiMode, setLokasiMode] = useState<LokasiMode>('hierarki')
    const [submitMode, setSubmitMode] = useState<SubmitMode>('draft')
    const submitModeRef = useRef<SubmitMode>('draft')
    const savedRef = useRef(false)
    const autoSelectedOutletFor = useRef<string | null>(null)
    const drafts = useItemDrafts()

    const {
        register, control, handleSubmit, watch, setValue,
        formState: { errors, dirtyFields, isSubmitting },
    } = useForm<HeaderForm>({
        resolver: zodResolver(buildHeaderSchema(isOutlet)),
    })

    const watchDistributor = watch('distributor_id')
    const watchOutlet = watch('outlet_id')
    const watchLokasi = watch('lokasi_pembelian')

    // ── Data ──────────────────────────────────────────────────────────────
    const { mutateAsync: createFkp } = useCreateFkp()
    const { data: distributors = [], isLoading: loadingDist } = useDistributors()
    const { data: products = [], isLoading: loadingProd } = useProducts()
    // Untuk role outlet, backend hanya mengembalikan outlet milik user (PIC)
    const { data: outlets = [], isLoading: loadingOutlets } = useOutlets(watchDistributor)

    // ── Turunan ───────────────────────────────────────────────────────────
    const editingItem = items.find((i) => i._key === editingKey) ?? null
    const selectedDistributor = distributors.find((d) => d.id === watchDistributor)
    const lokasiDistributor = selectedDistributor
        ? `[${selectedDistributor.kode_distributor}] ${selectedDistributor.nama_perusahaan}`
        : ''
    const distributorTerkunci = (isOutlet || isDistributor) && distributors.length === 1
    const outletBelumTerdaftar = isOutlet && !loadingDist && distributors.length === 0

    const distributorOptions = distributors.map((d) => ({
        value: d.id,
        label: `[${d.kode_distributor}] ${d.nama_perusahaan}`,
    }))
    const outletOptions = outlets.map((o) => ({
        value: o.id,
        label: `[${o.kode_outlet}] ${o.nama_toko}`,
    }))
    const campurKemasan = cekCampurKemasan(
        items.map((i) => i.payload),
        Object.fromEntries(products.map((p) => [p.id, p.nama_produk])),
    )

    const hasUnsaved =
        Object.keys(dirtyFields).length > 0 || items.length > 0 || drafts.hasDraft || modalDirty
    const tombolSimpanMati =
        isSubmitting || outletBelumTerdaftar || !watchLokasi || items.length === 0 || !!campurKemasan

    // ── Effects ───────────────────────────────────────────────────────────
    useEffect(() => {
        if (distributors.length === 1 && !watchDistributor)
            setValue('distributor_id', distributors[0].id, { shouldValidate: true })
    }, [distributors, watchDistributor, setValue])

    // Outlet dari distributor lama tidak valid lagi setelah distributor berganti
    useEffect(() => {
        autoSelectedOutletFor.current = null
        setValue('outlet_id', '')
    }, [watchDistributor, setValue])

    // Auto-select hanya jika ada tepat 1 outlet, sekali per distributor
    useEffect(() => {
        if (loadingOutlets || !watchDistributor) return
        if (outlets.length !== 1 || watchOutlet) return
        if (autoSelectedOutletFor.current === watchDistributor) return
        autoSelectedOutletFor.current = watchDistributor
        setValue('outlet_id', outlets[0].id, { shouldValidate: true })
    }, [loadingOutlets, outlets, watchOutlet, watchDistributor, setValue])

    // Mode hierarki: lokasi mengikuti distributor terpilih
    useEffect(() => {
        if (lokasiMode !== 'hierarki') return
        setValue('lokasi_pembelian', lokasiDistributor, { shouldValidate: !!lokasiDistributor })
    }, [lokasiMode, lokasiDistributor, setValue])

    // ── Handlers ──────────────────────────────────────────────────────────
    const pilihLokasiLain = () => {
        if (lokasiMode === 'lain') return
        setValue('lokasi_pembelian', '')
        setLokasiMode('lain')
    }

    const pilihMode = (mode: SubmitMode) => {
        submitModeRef.current = mode
        setSubmitMode(mode)
    }

    const openItemModal = (key: string | null) => {
        setEditingKey(key)
        setResetKey((k) => k + 1)
        setModalOpen(true)
    }

    const closeItemModal = () => {
        setModalOpen(false)
        setEditingKey(null)
    }

    const handleItemSave = async (
        payload: FkpItemCreatePayload,
        files: FileWithMeta[],
        formData: ItemFormData,
    ) => {
        const prod = products.find((p) => p.id === payload.product_id)
        const namaLabel = prod ? `[${prod.kode_produk}] ${prod.nama_produk}` : 'Produk'
        const data = { formData, payload, files, namaLabel }

        setItems((prev) => editingKey
            ? prev.map((i) => (i._key === editingKey ? { ...i, ...data } : i))
            : [...prev, { _key: crypto.randomUUID(), ...data }])
        closeItemModal()
    }

    const removeItem = (key: string) => {
        drafts.remove(key)
        setItems((prev) => prev.filter((i) => i._key !== key))
    }

    const onSubmit = async (header: HeaderForm) => {
        if (items.length === 0) { toast.error('Tambahkan minimal 1 item produk.'); return }
        if (campurKemasan) { toast.error('Pisahkan item pcs dan zak/ball/karton ke FKP berbeda.'); return }

        let fkp: Awaited<ReturnType<typeof createFkp>>
        try {
            fkp = await createFkp({
                distributor_id: header.distributor_id,
                outlet_id: header.outlet_id || null,
                lokasi_pembelian: header.lokasi_pembelian || null,
                catatan_distributor: header.catatan_distributor || null,
                items: items.map((i) => i.payload),
            })
        } catch {
            return // ditangani onError mutation
        }

        // FKP sudah tersimpan, jangan sampai dibuat ulang
        savedRef.current = true

        let gagalUpload = 0
        // Urutan item dari server belum tentu sama dengan urutan kirim
        const sisa = [...fkp.items]
        for (const localItem of items) {
            const p = localItem.payload
            const pos = sisa.findIndex((c) =>
                c.product_id === p.product_id &&
                Number(c.qty) === Number(p.qty) &&
                c.jenis_keluhan === p.jenis_keluhan &&
                (!p.jenis_kemasan || c.jenis_kemasan === p.jenis_kemasan))
            const createdItem = pos >= 0 ? sisa.splice(pos, 1)[0] : undefined
            for (const file of localItem.files) {
                if (!createdItem) { gagalUpload++; continue }
                try {
                    await uploadFoto(fkp.id, createdItem.id, file)
                } catch {
                    gagalUpload++
                }
            }
        }

        if (gagalUpload > 0) {
            toast.error(`FKP tersimpan sebagai draft, tetapi ${gagalUpload} foto gagal diunggah.`)
        } else if (submitModeRef.current === 'submit') {
            // Hanya jalur pcs yang bisa diajukan tanpa tanda tangan
            if (fkp.items.every((i) => i.jenis_kemasan === 'pcs')) {
                try {
                    await fkpApi.submit(fkp.id)
                } catch {
                    toast.error('FKP tersimpan sebagai draft, tetapi gagal diajukan.')
                }
            } else {
                toast.success('Draft tersimpan. Ajukan dari halaman ini untuk tanda tangan.')
            }
        }

        navigate(`/fkp/${fkp.id}`)
    }

    // ── Render ────────────────────────────────────────────────────────────
    return (
        <div className="mx-auto w-full min-w-0 animate-fade-in">
            <PageHeader
                className="mb-4 sm:mb-6"
                title="Buat FKP Baru"
                description="Isi identitas keluhan lalu tambahkan item produk"
                backButton={
                    <button type="button" onClick={() => navigate(-1)} disabled={isSubmitting}
                        className="btn-ghost btn-sm p-2 shrink-0" aria-label="Kembali">
                        <ArrowLeft className="w-4 h-4" />
                    </button>
                }
            />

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
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    {/* ── 1. Identitas FKP ── */}
                    <div className={CARD}>
                        <div className="card-header dark:border-gray-700">
                            <StepTitle step={1}>Identitas FKP</StepTitle>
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
                                                disabled={distributorTerkunci}
                                                error={errors.distributor_id?.message}
                                            />
                                        )}
                                    />
                                    {distributorTerkunci && (
                                        <p className={HINT}>
                                            {isOutlet ? 'Outlet Anda terdaftar di distributor ini.' : 'Distributor Anda.'}
                                        </p>
                                    )}
                                </div>
                            )}

                            {watchDistributor && outlets.length > 0 && (
                                <div>
                                    <Controller
                                        name="outlet_id"
                                        control={control}
                                        render={({ field }) => (
                                            <SearchableSelect
                                                label={isOutlet ? 'Outlet' : 'Outlet (opsional)'}
                                                required={isOutlet}
                                                placeholder={
                                                    loadingOutlets ? 'Memuat...'
                                                        : isOutlet ? 'Pilih outlet Anda' : 'Cari atau pilih outlet'
                                                }
                                                options={outletOptions}
                                                value={field.value || null}
                                                onChange={(v) => field.onChange(v ?? '')}
                                                onBlur={field.onBlur}
                                                ref={field.ref}
                                                loading={loadingOutlets}
                                                error={errors.outlet_id?.message}
                                                {...(isOutlet && { searchable: outlets.length > 5, clearable: false })}
                                            />
                                        )}
                                    />
                                    {isOutlet ? (
                                        <p className={HINT}>
                                            {outlets.length === 1
                                                ? 'Keluhan tercatat atas nama outlet Anda.'
                                                : 'Anda terdaftar sebagai PIC di lebih dari satu outlet, pilih salah satu.'}
                                        </p>
                                    ) : outlets.length === 1 && watchOutlet === outlets[0].id && (
                                        <p className={HINT}>Hanya ada satu outlet di distributor ini, otomatis dipilih.</p>
                                    )}
                                </div>
                            )}

                            <div>
                                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                                    Lokasi Pembelian <span className="text-red-500 dark:text-red-400">*</span>
                                </label>

                                <div className="flex flex-col sm:flex-row rounded-lg border border-gray-200 dark:border-gray-700 overflow-hidden mb-3">
                                    <button type="button" onClick={() => setLokasiMode('hierarki')}
                                        className={segmentClass(lokasiMode === 'hierarki')}>
                                        Dari distributor outlet
                                    </button>
                                    <button type="button" onClick={pilihLokasiLain}
                                        className={`${segmentClass(lokasiMode === 'lain')} border-t sm:border-t-0 sm:border-l border-gray-200 dark:border-gray-700`}>
                                        Lokasi lain / Subdist
                                    </button>
                                </div>

                                {lokasiMode === 'lain' ? (
                                    <Input
                                        placeholder="Contoh: Toko Barokah, Jl. Slamet Riyadi No. 12"
                                        icon={<MapPin className="w-4 h-4" />}
                                        error={errors.lokasi_pembelian?.message}
                                        {...register('lokasi_pembelian')}
                                    />
                                ) : selectedDistributor ? (
                                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 p-3 rounded-xl border border-brand-400 bg-brand-50 dark:bg-brand-900/20">
                                        <p className="min-w-0 wrap-break-words text-sm font-medium text-gray-800 dark:text-gray-100">
                                            {selectedDistributor.nama_perusahaan}
                                        </p>
                                        <p className="text-xs text-gray-400 dark:text-gray-500 ml-auto">
                                            {selectedDistributor.kode_distributor}
                                        </p>
                                    </div>
                                ) : (
                                    <p className="p-3 rounded-xl border border-dashed border-gray-200 dark:border-gray-700 text-sm text-gray-400 dark:text-gray-500">
                                        Pilih distributor di atas, lokasi akan terisi otomatis.
                                    </p>
                                )}

                                <p className={HINT}>Semua produk dalam 1 FKP diasumsikan dari lokasi yang sama.</p>
                            </div>
                        </div>
                    </div>

                    {/* ── 2. Item Produk ── */}
                    <div className={CARD}>
                        <div className="card-header dark:border-gray-700">
                            <div className="flex items-center justify-between gap-2">
                                <StepTitle step={2}>Item Produk</StepTitle>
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

                            {items.map((item, idx) => (
                                <ItemCard
                                    key={item._key}
                                    item={item}
                                    nomor={idx + 1}
                                    onEdit={() => openItemModal(item._key)}
                                    onRemove={() => removeItem(item._key)}
                                />
                            ))}

                            {campurKemasan && (
                                <div className="p-3 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 rounded-lg text-xs text-red-700 dark:text-red-300 space-y-1 wrap-break-words">
                                    <p>{campurKemasan.pesan}</p>
                                    <p><b>Item pcs:</b> {campurKemasan.itemPcs.join(', ')}</p>
                                    <p><b>Item zak/ball/karton:</b> {campurKemasan.itemNon.join(', ')}</p>
                                </div>
                            )}

                            <button type="button" onClick={() => openItemModal(null)} disabled={loadingProd}
                                className="w-full border-2 border-dashed border-gray-200 dark:border-gray-700 rounded-xl py-4 flex items-center justify-center gap-2 text-gray-400 dark:text-gray-500 text-sm hover:border-brand-400 hover:text-brand-500 hover:bg-brand-50 dark:hover:bg-brand-900/20 transition-all">
                                <Plus className="w-4 h-4" /> Tambah Item Produk
                            </button>
                        </div>
                    </div>
                </div>

                {/* ── 3. Catatan ── */}
                <div className={CARD}>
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

                {/* ── Actions ── */}
                <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-3 pb-8">
                    <button type="button" onClick={() => navigate('/fkp')}
                        className="w-full sm:w-auto btn-outline" disabled={isSubmitting}>
                        Batal
                    </button>
                    <div className="flex flex-col-reverse sm:flex-row sm:items-center gap-2 w-full sm:w-auto">
                        <button type="submit" onClick={() => pilihMode('draft')}
                            disabled={tombolSimpanMati} className="btn-outline w-full sm:w-auto">
                            {isSubmitting && submitMode === 'draft'
                                ? <><Loader2 className="w-4 h-4 animate-spin" /> Menyimpan...</>
                                : <><Package className="w-4 h-4" /> Simpan Draft</>}
                        </button>
                        <button type="submit" onClick={() => pilihMode('submit')}
                            disabled={tombolSimpanMati} className="btn-primary w-full sm:w-auto">
                            {isSubmitting && submitMode === 'submit'
                                ? <><Loader2 className="w-4 h-4 animate-spin" /> Mengajukan...</>
                                : <><Send className="w-4 h-4" /> Submit</>}
                        </button>
                    </div>
                </div>
            </form>

            <FkpItemFormModal
                isOpen={modalOpen}
                onClose={closeItemModal}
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
                isSaving={false}
            />

            <UnsavedChangesGuard when={hasUnsaved} bypassRef={savedRef} />
        </div>
    )
}