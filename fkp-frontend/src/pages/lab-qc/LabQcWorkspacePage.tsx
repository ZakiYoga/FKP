import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useBlocker, useNavigate, useParams } from 'react-router-dom'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import {
  Alert, Badge, Button, Divider, Group, Loader, Paper, SimpleGrid, Stack, Tabs, Text, TextInput, Textarea,
  Title, Tooltip,
} from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { ArrowLeft, Download, Save } from 'lucide-react'
import { LAB_QC_EDIT_ROLES, LAB_QC_STATUSES } from '@/constants/labQc'
import { useFkpDetail } from '@/hooks/useFkp'
import {
  useDownloadInvestigasiPdf, useInvestigasiQc, useSaveInvestigasiQc,
} from '@/hooks/useInvestigasiQc'
import { useDistributors } from '@/hooks/useMasterData'
import { useSampleList } from '@/hooks/useSample'
import { getErrorMessage } from '@/lib/utils'
import { useKodeRole } from '@/store/authStore'
import { FKP_STATUS_LABEL } from '@/types'
import type { SearchableSelectOption } from '@/components/ui/SearchableSelect'
import { LabQcBapkpTab } from './LabQcBapkpTab'
import { LabQcItemPanel } from './LabQcItemPanel'
import type { SampleRow } from './LabQcItemPanel'
import {
  addBaris, buildPayload, patchBaris, patchHasil, patchKiriman, patchProduksi, removeBaris,
  toFormState,
} from './investigasiForm'
import type { InvestigasiFormState } from './investigasiForm'
import { formatHariTanggal, formatTanggal, toDateInputWib } from './format'
import PageHeader from '@/components/ui/PageHeader'
import BackButton from '@/components/ui/BackButton'
import { format } from 'date-fns'
import { toZonedTime } from 'date-fns-tz'

const LEAVE_MESSAGE = 'Ada perubahan yang belum disimpan. Tinggalkan halaman ini?'
const TIMEZONE = 'Asia/Jakarta'
const today = format(toZonedTime(new Date(), TIMEZONE), 'yyyy-MM-dd')

function ReadOnly({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <Text size="xs" c="dimmed">{label}</Text>
      <Text size="sm">{value || '-'}</Text>
    </div>
  )
}

function Unsaved({ hint }: { hint: string }) {
  return (
    <Tooltip label={hint} multiline w={240} withArrow>
      <Badge size="xs" variant="light" color="yellow">Belum disimpan</Badge>
    </Tooltip>
  )
}

function denganDefault(s: InvestigasiFormState): InvestigasiFormState {
  return {
    ...s,
    tanggal_investigasi: s.tanggal_investigasi || today,
    items: s.items.map((it) => ({
      ...it,
      kiriman: { ...it.kiriman, satuan: it.kiriman.satuan || 'zak' },
      produksi: { ...it.produksi, satuan_produksi: it.produksi.satuan_produksi || 'zak' },
    })),
  }
}

export function LabQcWorkspacePage() {
  const { fkpId } = useParams<{ fkpId: string }>()
  const navigate = useNavigate()
  const kodeRole = useKodeRole()

  const fkpQuery = useFkpDetail(fkpId)
  const investigasiQuery = useInvestigasiQc(fkpId)
  const distributorQuery = useDistributors()
  const { data: samples = [], isError: sampleError } = useSampleList(fkpId)
  const save = useSaveInvestigasiQc(fkpId ?? '')
  const pdf = useDownloadInvestigasiPdf(fkpId ?? '', fkpQuery.data?.nomor_fkp)

  const fkp = fkpQuery.data
  const data = investigasiQuery.data

  // baseline = keadaan terakhir dari server; form = yang sedang diedit.
  const [baseline, setBaseline] = useState<InvestigasiFormState | null>(null)
  const [form, setForm] = useState<InvestigasiFormState | null>(null)
  const [mainTab, setMainTab] = useState<string | null>('investigasi')
  const [produkTab, setProdukTab] = useState<string | null>(null)
  const [bapkpDirty, setBapkpDirty] = useState(false)

  const result = useMemo(
    () => (form && baseline ? buildPayload(form, baseline) : null),
    [form, baseline],
  )
  const dirty = result?.hasChanges ?? false
  const anyDirty = dirty || bapkpDirty

  // Data server baru hanya menimpa form bila user belum mengetik apa pun, supaya refetch
  // di latar belakang tidak menghapus isian. Setelah simpan, form di-reset eksplisit (handleSave).
  const dirtyRef = useRef(false)
  useEffect(() => {
    dirtyRef.current = dirty
  }, [dirty])

  const bolehEdit =
    !!fkp && LAB_QC_EDIT_ROLES.includes(kodeRole) && LAB_QC_STATUSES.includes(fkp.status)

  useEffect(() => {
    if (!data || dirtyRef.current) return
    const next = toFormState(data)
    setBaseline(next)
    setForm(bolehEdit ? denganDefault(next) : next)
  }, [data, bolehEdit])

  // Peringatan saat menutup/memuat ulang tab dengan perubahan belum tersimpan (kedua tab).
  useEffect(() => {
    if (!anyDirty) return
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = '' // sebagian browser masih membutuhkan ini
    }
    window.addEventListener('beforeunload', handler)
    return () => window.removeEventListener('beforeunload', handler)
  }, [anyDirty])

  // Peringatan saat berpindah halaman DI DALAM aplikasi (sidebar, tautan, tombol kembali browser).
  // Mengandalkan data router (createBrowserRouter). Harus berada di atas early return.
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      anyDirty && currentLocation.pathname !== nextLocation.pathname,
  )

  // Distributor nonaktif tetap ada di opsi supaya data lama tidak tampil kosong.
  const distributorOptions = useMemo<SearchableSelectOption[]>(
    () =>
      (distributorQuery.data ?? []).map((d) => ({
        value: d.id,
        label: `${d.nama_perusahaan} (${d.kode_distributor})${d.status === 'aktif' ? '' : ' - nonaktif'}`,
      })),
    [distributorQuery.data],
  )

  const sampleByItem = useMemo(() => {
    const map = new Map<string, SampleRow[]>()
    for (const s of samples as SampleRow[]) {
      map.set(s.fkp_item_id, [...(map.get(s.fkp_item_id) ?? []), s])
    }
    return map
  }, [samples])

  // ── Loading / error ──────────────────────────────────────────────────────
  if (investigasiQuery.isError || fkpQuery.isError) {
    const err = investigasiQuery.error ?? fkpQuery.error
    return (
      <Stack gap="md">
        <Alert color="red" title="Data investigasi tidak dapat dimuat">
          {getErrorMessage(err)}
        </Alert>
        <Group>
          <Button variant="default" onClick={() => navigate('/investigasi-qc')}>
            Kembali ke daftar
          </Button>
        </Group>
      </Stack>
    )
  }
  if (!data || !fkp || !form || !baseline) {
    return (
      <Group justify="center" py="xl">
        <Loader size="sm" />
      </Group>
    )
  }

  // ── Hak edit (backend tetap otoritas) ────────────────────────────────────
  const roleBolehEdit = LAB_QC_EDIT_ROLES.includes(kodeRole)
  const statusBolehEdit = LAB_QC_STATUSES.includes(fkp.status)
  const canEdit = roleBolehEdit && statusBolehEdit
  const readOnlyReason = !roleBolehEdit
    ? 'Role Anda hanya dapat melihat data investigasi dan BAPKP.'
    : !statusBolehEdit
      ? `Status FKP "${FKP_STATUS_LABEL[fkp.status]}" tidak mengizinkan perubahan data investigasi dan BAPKP.`
      : null

  const pdfBlockedReason = dirty
    ? 'Simpan perubahan dulu supaya PDF memuat data terbaru.'
    : !data.fkp.sudah_ada
      ? 'Belum ada data investigasi yang disimpan.'
      : null

  const activeProdukTab = produkTab ?? form.items[0]?.fkp_item_id ?? null

  // Saran isian BAPKP baru: tanggal diterima QC dari riwayat status, tanggal pemeriksaan dari
  // hari/tanggal investigasi yang sudah tersimpan.
  const saranTanggalDiterimaQc = toDateInputWib(data.fkp.tanggal_diterima_qc)
  const saranTanggalPemeriksaan = baseline.tanggal_investigasi

  // ── Aksi ─────────────────────────────────────────────────────────────────
  const handleSave = () => {
    if (!result || !fkpId || !result.hasChanges) return
    if (result.errors.length > 0) {
      const lebih = result.errors.length > 1 ? ` (dan ${result.errors.length - 1} masalah lain)` : ''
      notifications.show({
        title: 'Data belum lengkap',
        message: `${result.errors[0]}${lebih}`,
        color: 'red',
      })
      return
    }
    save.mutate(result.payload, {
      onSuccess: (resp) => {
        const next = toFormState(resp)
        setBaseline(next)
        setForm(next)
      },
    })
  }

  const update = (fn: (s: InvestigasiFormState) => InvestigasiFormState) =>
    setForm((prev) => (prev ? fn(prev) : prev))

  return (
    <Stack gap="md">
      {/* ── Header ────────────────────────────────────────────────────── */}
      <PageHeader
        title="Lab pemeriksaan QC"
        description={
          <>
            <span className="font-mono text-xs">{fkp.nomor_fkp}</span>
            <span> · Status FKP: {FKP_STATUS_LABEL[fkp.status]}</span>
          </>
        }
        backButton={
          <BackButton fallback="/investigasi-qc" label="Kembali ke daftar investigasi" />
        }
        actions={
          <Button component={Link} to={`/fkp/${fkp.id}`} variant="default">
            Lihat FKP
          </Button>
        }
      />

      {readOnlyReason && (
        <Alert color="gray" title="Mode baca saja">
          {readOnlyReason}
        </Alert>
      )}

      <Tabs value={mainTab} onChange={setMainTab}>
        <Tabs.List>
          <Tabs.Tab
            value="investigasi"
            rightSection={
              dirty ? <Unsaved hint="Klik Simpan di tab ini untuk menyimpan perubahan." /> : undefined
            }
          >
            Data investigasi
          </Tabs.Tab>
          <Tabs.Tab
            value="bapkp"
            rightSection={
              bapkpDirty ? <Unsaved hint="Simpan perubahan BAPKP di dalam tab ini." /> : undefined
            }
          >
            BA pemeriksaan (BAPKP)
          </Tabs.Tab>
        </Tabs.List>

        {/* ═══ Tab: Data investigasi ═══════════════════════════════════ */}
        <Tabs.Panel value="investigasi" pt="md">
          <Stack gap="md">
            <Group justify="flex-end" gap="xs">
              <Tooltip label={pdfBlockedReason} disabled={!pdfBlockedReason}>
                <div>
                  <Button
                    variant="default"
                    leftSection={<Download size={16} />}
                    disabled={!!pdfBlockedReason}
                    loading={pdf.isPending}
                    onClick={() => pdf.mutate()}
                  >
                    Unduh PDF
                  </Button>
                </div>
              </Tooltip>
              {canEdit && (
                <Button
                  leftSection={<Save size={16} />}
                  disabled={!dirty}
                  loading={save.isPending}
                  onClick={handleSave}
                >
                  Simpan
                </Button>
              )}
            </Group>

            {sampleError && (
              <Alert color="yellow" title="Data sampel tidak dapat dimuat">
                Daftar sampel per produk mungkin tidak lengkap. Muat ulang halaman untuk mencoba lagi.
              </Alert>
            )}

            {/* ── Informasi umum ─────────────────────────────────────── */}
            <Paper withBorder p="md">
              <Title order={5} mb="sm">Informasi umum</Title>

              <Stack gap="md">
                {/* Info baca-saja, urut kronologis */}
                <SimpleGrid cols={{ base: 1, sm: 3 }} spacing="md">
                  <ReadOnly label="Asal FKP" value={data.fkp.asal_fkp ?? ''} />
                  <ReadOnly label="Tanggal FKP" value={formatTanggal(data.fkp.tanggal_fkp)} />
                  <ReadOnly
                    label="Tanggal diterima QC"
                    value={formatHariTanggal(data.fkp.tanggal_diterima_qc)}
                  />
                </SimpleGrid>

                <Divider />

                {/* Isian */}
                <TextInput
                  w={{ base: '100%', sm: 280 }}
                  label="Hari / tanggal investigasi"
                  description={
                    form.tanggal_investigasi ? formatHariTanggal(form.tanggal_investigasi) : undefined
                  }
                  type="date"
                  disabled={!canEdit}
                  value={form.tanggal_investigasi}
                  onChange={(e) => {
                    const v = e.currentTarget.value
                    update((s) => ({ ...s, tanggal_investigasi: v }))
                  }}
                />
                <Textarea
                  label="Catatan umum"
                  autosize
                  minRows={2}
                  disabled={!canEdit}
                  value={form.catatan_umum}
                  onChange={(e) => {
                    const v = e.currentTarget.value
                    update((s) => ({ ...s, catatan_umum: v }))
                  }}
                />
              </Stack>
            </Paper>

            {/* ── Per produk ─────────────────────────────────────────── */}
            {form.items.length === 0 ? (
              <Text size="sm" c="dimmed">FKP ini belum memiliki item produk.</Text>
            ) : (
              <Tabs value={activeProdukTab} onChange={setProdukTab}>
                <Tabs.List>
                  {form.items.map((it, i) => (
                    <Tabs.Tab key={it.fkp_item_id} value={it.fkp_item_id}>
                      Produk {i + 1}: {it.nama_produk}
                    </Tabs.Tab>
                  ))}
                </Tabs.List>
                {form.items.map((it, i) => {
                  const server = data.items.find((x) => x.fkp_item_id === it.fkp_item_id)
                  if (!server) return null
                  return (
                    <Tabs.Panel key={it.fkp_item_id} value={it.fkp_item_id}>
                      <LabQcItemPanel
                        server={server}
                        value={it}
                        disabled={!canEdit}
                        distributorOptions={distributorOptions}
                        samples={sampleByItem.get(it.fkp_item_id) ?? []}
                        onHasil={(patch) => update((s) => patchHasil(s, i, patch))}
                        onKiriman={(patch) => update((s) => patchKiriman(s, i, patch))}
                        onProduksi={(patch) => update((s) => patchProduksi(s, i, patch))}
                        onBarisAdd={() => update((s) => addBaris(s, i))}
                        onBarisChange={(key, patch) => update((s) => patchBaris(s, i, key, patch))}
                        onBarisRemove={(key) => update((s) => removeBaris(s, i, key))}
                      />
                    </Tabs.Panel>
                  )
                })}
              </Tabs>
            )}
          </Stack>
        </Tabs.Panel>

        {/* ═══ Tab: BAPKP ══════════════════════════════════════════════ */}
        <Tabs.Panel value="bapkp" pt="md">
          <LabQcBapkpTab
            fkpId={fkp.id}
            canEdit={canEdit}
            readOnlyReason={readOnlyReason}
            saranTanggalDiterimaQc={saranTanggalDiterimaQc}
            saranTanggalPemeriksaan={saranTanggalPemeriksaan}
            onDirtyChange={setBapkpDirty}
          />
        </Tabs.Panel>
      </Tabs>

      <ConfirmDialog
        isOpen={blocker.state === 'blocked'}
        onClose={() => blocker.reset?.()}
        onConfirm={() => blocker.proceed?.()}
        title="Perubahan belum disimpan"
        message={LEAVE_MESSAGE}
        confirmLabel="Ya, Tinggalkan"
        variant="warning"
      />
    </Stack>
  )
}

export default LabQcWorkspacePage