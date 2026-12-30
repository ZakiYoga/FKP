import { useState } from 'react'
import { Modal } from '@/components/ui/Modal'
import { Textarea } from '@/components/ui/Textarea'
import { SignaturePicker } from '@/components/signature/SignaturePicker'
import { FkpItemReviewForm, type ApsmReviewState, APSM_REVIEW_BLANK } from '@/components/fkp/FkpItemReviewForm'
import {
  PenangananFisikFields, dariResolusi, kePayload, penangananValid,
} from '@/components/fkp/PenangananFisikFields'
import { useSignatureSigner } from '@/hooks/useSignatureSigner'
import { useDiscardConfirm } from '@/hooks/useDiscardConfirm'
import { useSuratJalanList } from '@/hooks/useWarehouse'
import { useAuthStore, useKodeRole } from '@/store/authStore'
import { fkpApi } from '@/api/fkp'
import { toast } from '@/lib/toast'
import type { FkpDetail, RekomendasiPenanganan, RekomendasiKompensasi } from '@/types'
import { useFkpRunner } from '../useFkpRunner'
import { RsmQtyFields } from './RsmQtyFields'
import {
  hitungCloseInfo, qtyAwalRsm, validasiQtyRsm, buildQtyRsm,
  type DialogGroupProps, type FkpFlags, type ModalTipe, type Product,
} from '../fkpDetailRules'
import { MODAL_TTD, MODAL_TITLES, ROLE_APPROVER_TTD, ModalFooter } from '../dialogs/dialogShared'

type Base = { fkp: FkpDetail; onClose: () => void }
const noop = () => { }

// APSM yang me-review FKP yang ia ajukan sendiri sudah punya ttd pengaju (hanya satu slot):
// coba tanpa ttd lebih dulu; picker baru muncul bila server menjawab "wajib" (mis. FKP lama).
function useFkpSigner(fkp: FkpDetail, tipe: ModalTipe) {
  const kodeRole = useKodeRole()
  const currentUser = useAuthStore((s) => s.user)
  const apsmPengajuSendiri = kodeRole === 'apsm' && fkp.submitted_by === currentUser?.id
  return useSignatureSigner(MODAL_TTD.includes(tipe), {
    opsional: tipe === 'apsm_review' && apsmPengajuSendiri,
    // Prefill nama HANYA untuk role approver; akun bersama (outlet/distributor/sc_spv) wajib isi manual.
    namaDefault: ROLE_APPROVER_TTD.includes(kodeRole) ? currentUser?.full_name?.trim() : undefined,
  })
}

// ── Submit FKP (zak/ball/karton): wajib tanda tangan pengaju + password ──────
function SubmitDialog({ fkp, onClose }: Base) {
  const signer = useFkpSigner(fkp, 'submit')
  const { runSigned, isConfirming } = useFkpRunner({ id: fkp.id, onClose, signer })

  const confirm = () => runSigned(
    (ttd) => fkpApi.submit(fkp.id, ttd),
    (hasil) => hasil.status === 'pcs_ditangani_apsm'
      ? 'FKP dikirim. FKP kemasan pcs ditangani langsung oleh APSM, tanpa approval Admin HO/RSM.'
      : 'FKP berhasil disubmit. Menunggu review APSM.',
  )

  return (
    <Modal isOpen onClose={isConfirming ? noop : onClose} title="Submit FKP" size="md">
      <div className="space-y-4">
        <p className="text-sm text-gray-600">
          Setelah disubmit, data pengajuan dikunci dan menunggu review APSM. Tanda tangan Anda
          akan tercetak di formulir sebagai pengaju.
        </p>
        <SignaturePicker signer={signer} disabled={isConfirming} />
        <ModalFooter onCancel={onClose} onConfirm={confirm}
          isLoading={isConfirming} disabled={!signer.siap} confirmLabel="Tanda tangani & Submit" />
      </div>
    </Modal>
  )
}

// ── APSM review ──────────────────────────────────────────────────────────────
function ApsmReviewDialog({ fkp, products, onClose }: Base & { products: Product[] }) {
  const signer = useFkpSigner(fkp, 'apsm_review')
  const { runSigned, isConfirming } = useFkpRunner({ id: fkp.id, onClose, signer })
  const [apsmReviews, setApsmReviews] = useState<Record<string, ApsmReviewState>>({})
  const [catatan, setCatatan] = useState('')
  const dirty = !!catatan.trim() || Object.keys(apsmReviews).length > 0
  const { requestClose, discardDialog } = useDiscardConfirm(dirty, onClose, isConfirming)

  const confirm = () => runSigned((ttd) => fkpApi.apsmReview(fkp.id, {
    catatan_apsm: catatan || null,
    item_reviews: fkp.items.map((item) => {
      const r: ApsmReviewState = apsmReviews[item.id] ?? APSM_REVIEW_BLANK
      return {
        item_id: item.id,
        rekomendasi_penanganan_apsm: r.rekomendasi_penanganan_apsm ? r.rekomendasi_penanganan_apsm as RekomendasiPenanganan : null,
        rekomendasi_kompensasi_apsm: r.rekomendasi_kompensasi_apsm ? r.rekomendasi_kompensasi_apsm as RekomendasiKompensasi : null,
        catatan_apsm: r.catatan_apsm || null,
        persentase_disetujui_apsm: r.persentase_disetujui_apsm ? Number(r.persentase_disetujui_apsm) : null,
      }
    }),
  }, ttd))

  return (
    <>
      <Modal isOpen onClose={requestClose} title="Review APSM" size="lg">
        <div className="space-y-4 max-h-[70vh] overflow-y-auto pr-1">
          <p className="text-sm text-gray-600">Isi rekomendasi per item (opsional), lalu teruskan ke Admin HO.</p>
          {fkp.items.map((item) => (
            <FkpItemReviewForm
              key={item.id} prefix="apsm" item={item} products={products}
              value={apsmReviews[item.id] ?? APSM_REVIEW_BLANK}
              onChange={(v) => setApsmReviews((p) => ({ ...p, [item.id]: v }))}
            />
          ))}
          <Textarea label="Catatan Tambahan APSM (opsional)" value={catatan}
            onChange={(e) => setCatatan(e.target.value)} rows={3} />
          <SignaturePicker signer={signer} disabled={isConfirming} />
          <ModalFooter onCancel={requestClose} onConfirm={confirm}
            isLoading={isConfirming} disabled={!signer.siap} confirmLabel="Teruskan ke Admin HO" />
        </div>
      </Modal>
      {discardDialog}
    </>
  )
}

// ── Admin HO: teruskan ke RSM ────────────────────────────────────────────────
function AdminHoReviewDialog({ fkp, flags, onClose }: Base & { flags: FkpFlags }) {
  const signer = useFkpSigner(fkp, 'admin_ho_review')
  const { runSigned, isConfirming } = useFkpRunner({ id: fkp.id, onClose, signer })
  const [catatan, setCatatan] = useState('')
  const { requestClose, discardDialog } = useDiscardConfirm(!!catatan.trim(), onClose, isConfirming)
  const { jalurRsm, hasResolusi, totalQtyKlaim } = flags

  const confirm = () => {
    if (jalurRsm && !hasResolusi) { toast.error('Buat resolusi terlebih dahulu.'); return }
    return runSigned((ttd) => fkpApi.adminHoReview(fkp.id, { catatan_admin: catatan || null }, ttd))
  }

  return (
    <>
      <Modal isOpen onClose={requestClose} title="Teruskan ke MSM" size="md">
        <div className="space-y-4">
          <div className="text-sm text-gray-600">
            <p>FKP ini akan diteruskan ke MSM untuk persetujuan {jalurRsm ? 'akhir' : 'investigasi'}.</p>
            <p className="font-medium">(total klaim {totalQtyKlaim})</p>
          </div>
          <Textarea label="Catatan Tambahan Admin HO ke MSM (opsional)" value={catatan}
            onChange={(e) => setCatatan(e.target.value)} rows={3} />
          <SignaturePicker signer={signer} disabled={isConfirming} />
          <ModalFooter onCancel={requestClose} onConfirm={confirm}
            isLoading={isConfirming} disabled={!signer.siap || (jalurRsm && !hasResolusi)} confirmLabel="Teruskan ke MSM" />
        </div>
      </Modal>
      {discardDialog}
    </>
  )
}

// ── Dialog catatan opsional: setujui (RSM/Direktur) dan tutup FKP ────────────
type OkTipe = 'rsm_investigasi_ok' | 'rsm_resolusi_ok' | 'rsm_final_ok' | 'direktur_ok' | 'close'

function NoteDialog({ fkp, flags, products, tipe, onClose }: Base & { flags: FkpFlags; products: Product[]; tipe: OkTipe }) {
  const perluTtd = MODAL_TTD.includes(tipe)
  const signer = useFkpSigner(fkp, tipe)
  const { runAction, runSigned, isConfirming } = useFkpRunner({ id: fkp.id, onClose, signer })
  const [catatan, setCatatan] = useState('')

  // Approval RSM (final & resolusi): penanganan fisik wajib, prefill dari resolusi.
  const isiFisik = tipe === 'rsm_final_ok' || tipe === 'rsm_resolusi_ok'
  const [fisikAwal] = useState(() => dariResolusi(fkp.resolution))
  const [fisik, setFisik] = useState(fisikAwal)
  const fisikBerubah = JSON.stringify(fisik) !== JSON.stringify(fisikAwal)
  const fisikBelumValid = isiFisik && (!fisik.metode || !penangananValid(fisik))
  const isiQty = isiFisik && flags.tipeResolusiAktif === 'tukar_barang'
  const [qtyAwal] = useState(() => qtyAwalRsm(fkp))
  const [qty, setQty] = useState(qtyAwal)
  const qtyBerubah = JSON.stringify(qty) !== JSON.stringify(qtyAwal)

  const { requestClose, discardDialog } = useDiscardConfirm(
    !!catatan.trim() || fisikBerubah || qtyBerubah, onClose, isConfirming,
  )

  // Daftar SJ hanya relevan untuk peringatan Tutup FKP
  const { data: suratJalanList = [] } = useSuratJalanList(tipe === 'close' ? fkp.id : undefined)
  const { closeWarnings, closeBlockers } = hitungCloseInfo(fkp, flags, suratJalanList)
  const id = fkp.id

  const confirm = () => {
    if (isiQty) {
      const salah = validasiQtyRsm(fkp, qty, products)
      if (salah) { toast.error(salah); return }
    }
    const item_qty_disetujui = isiQty ? buildQtyRsm(fkp, qty) : undefined

    switch (tipe) {
      case 'rsm_investigasi_ok':
        return runAction(() => fkpApi.rsmApproveInvestigasi(id, { disetujui: true, catatan: catatan || null }))
      case 'rsm_final_ok':
        if (!flags.hasResolusi) { toast.error('Resolusi belum dibuat Admin HO.'); return }
        return runSigned((ttd) => fkpApi.rsmApproveFinal(id, {
          disetujui: true,
          catatan: catatan || null,
          penanganan_fisik: kePayload(fisik),
          item_qty_disetujui,
        }, ttd))
      case 'rsm_resolusi_ok':
        return runSigned((ttd) => fkpApi.rsmApproveResolusi(id, {
          disetujui: true,
          catatan: catatan || null,
          penanganan_fisik: kePayload(fisik),
          item_qty_disetujui,
        }, ttd))
      case 'direktur_ok':
        return runSigned((ttd) => fkpApi.direkturApprove(id, { disetujui: true, catatan: catatan || null }, ttd))
      case 'close':
        return runAction(() => fkpApi.close(id, catatan || null))
    }
  }

  return (
    <>
      <Modal
        isOpen
        onClose={requestClose}
        title={MODAL_TITLES[tipe]!}
        size={perluTtd ? 'md' : 'sm'}
      >
        <div className="space-y-4 max-h-[70vh] overflow-y-auto pr-1">
          {tipe === 'close' && closeBlockers.length > 0 && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 space-y-1">
              <p className="font-semibold">🚫 FKP belum bisa ditutup:</p>
              <ul className="list-disc list-inside">
                {closeBlockers.map((w) => <li key={w}>{w}</li>)}
              </ul>
            </div>
          )}
          {tipe === 'close' && closeWarnings.length > 0 && (
            <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-700 space-y-1">
              <p className="font-semibold">⚠️ Perhatian sebelum menutup FKP:</p>
              <ul className="list-disc list-inside">
                {closeWarnings.map((w) => <li key={w}>{w}</li>)}
              </ul>
              <p>FKP tetap bisa ditutup — ini hanya pengingat, bukan larangan.</p>
            </div>
          )}
          {isiQty && (
            <RsmQtyFields fkp={fkp} products={products} value={qty}
              onChange={setQty} disabled={isConfirming} />
          )}
          {isiFisik && (
            <PenangananFisikFields value={fisik} onChange={setFisik} disabled={isConfirming} required />
          )}
          <Textarea label="Catatan (opsional)" value={catatan}
            onChange={(e) => setCatatan(e.target.value)} rows={4} />
          {perluTtd && <SignaturePicker signer={signer} disabled={isConfirming} />}
          <ModalFooter onCancel={requestClose} onConfirm={confirm}
            isLoading={isConfirming}
            disabled={
              (tipe === 'close' && closeBlockers.length > 0)
              || (perluTtd && !signer.siap)
              || fisikBelumValid
            }
            confirmLabel={perluTtd ? 'Tanda tangani & Konfirmasi' : 'Konfirmasi'} />
        </div>
      </Modal>
      {discardDialog}
    </>
  )
}

// ── Dialog catatan wajib: revisi dan semua penolakan ─────────────────────────
type TolakTipe =
  | 'revision' | 'reject' | 'rsm_investigasi_tolak' | 'rsm_resolusi_tolak'
  | 'rsm_final_tolak' | 'direktur_tolak'

function RequiredNoteDialog({ fkp, tipe, onClose }: Base & { tipe: TolakTipe }) {
  const { runAction, isConfirming } = useFkpRunner({ id: fkp.id, onClose })
  const [catatan, setCatatan] = useState('')
  const { requestClose, discardDialog } = useDiscardConfirm(!!catatan.trim(), onClose, isConfirming)
  const id = fkp.id

  const confirm = () => {
    if (!catatan.trim()) {
      toast.error(
        tipe === 'revision' ? 'Alasan revisi wajib diisi.'
          : tipe === 'reject' ? 'Alasan penolakan wajib diisi.'
            : 'Alasan wajib diisi.',
      )
      return
    }

    switch (tipe) {
      case 'revision': return runAction(() => fkpApi.requestRevision(id, { catatan }))
      case 'reject': return runAction(() => fkpApi.reject(id, { catatan }))
      case 'rsm_investigasi_tolak': return runAction(() => fkpApi.rsmApproveInvestigasi(id, { disetujui: false, catatan }))
      case 'rsm_final_tolak': return runAction(() => fkpApi.rsmApproveFinal(id, { disetujui: false, catatan }))
      case 'rsm_resolusi_tolak': return runAction(() => fkpApi.rsmApproveResolusi(id, { disetujui: false, catatan }))
      case 'direktur_tolak': return runAction(() => fkpApi.direkturApprove(id, { disetujui: false, catatan }))
    }
  }

  return (
    <>
      <Modal isOpen onClose={requestClose} title={MODAL_TITLES[tipe]!} size="sm">
        <div className="space-y-4">
          <Textarea label="Alasan (wajib)" required placeholder="Jelaskan alasan..."
            value={catatan} onChange={(e) => setCatatan(e.target.value)} rows={4} />
          <ModalFooter onCancel={requestClose} onConfirm={confirm}
            isLoading={isConfirming} confirmLabel="Konfirmasi" confirmClassName="btn-danger" />
        </div>
      </Modal>
      {discardDialog}
    </>
  )
}

// ── Router kelompok ──────────────────────────────────────────────────────────
export function ApprovalDialogs({ fkp, modal, onClose, flags, products }: DialogGroupProps) {
  switch (modal) {
    case 'submit':
      return <SubmitDialog fkp={fkp} onClose={onClose} />
    case 'apsm_review':
      return <ApsmReviewDialog fkp={fkp} products={products} onClose={onClose} />
    case 'admin_ho_review':
      return <AdminHoReviewDialog fkp={fkp} flags={flags} onClose={onClose} />
    case 'rsm_investigasi_ok':
    case 'rsm_resolusi_ok':
    case 'rsm_final_ok':
    case 'direktur_ok':
    case 'close':
      return <NoteDialog key={modal} fkp={fkp} flags={flags} products={products} tipe={modal} onClose={onClose} />
    case 'revision':
    case 'reject':
    case 'rsm_investigasi_tolak':
    case 'rsm_resolusi_tolak':
    case 'rsm_final_tolak':
    case 'direktur_tolak':
      return <RequiredNoteDialog key={modal} fkp={fkp} tipe={modal} onClose={onClose} />
    default:
      return null
  }
}