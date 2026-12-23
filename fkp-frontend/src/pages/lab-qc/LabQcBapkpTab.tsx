// src/pages/lab-qc/LabQcBapkpTab.tsx
//
// Tab "BA pemeriksaan (BAPKP)" di ruang kerja Lab QC. Membuat BAPKP (bila belum ada), mengubah,
// dan mengunduh PDF-nya. Item produk BAPKP tidak diisi di sini: data per produk ada di tab
// Data investigasi, dan sisanya diturunkan backend dari data FKP.

import { useEffect, useRef, useState } from 'react'
import { isAxiosError } from 'axios'
import {
  Alert, Button, Group, Loader, Paper, Select, SimpleGrid, Stack, Table, Text, TextInput,
  Textarea, Title,
} from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { Download, Save } from 'lucide-react'
import {
  useBapkpDetail, useBapkpDraft, useCreateBapkp, useDownloadBapkpPdf, useUpdateBapkp,
} from '@/hooks/useBapkp'
import { getErrorMessage } from '@/lib/utils'
import { SUMBER_KETIDAKSESUAIAN_OPTIONS } from '@/types/bapkp'
import {
  buildCreatePayload, buildUpdatePayload, formAwal, fromBapkp, isBapkpDirty,
} from './bapkpForm'
import type { BapkpFormState } from './bapkpForm'
import { formatHariTanggal } from './format'

interface Props {
  fkpId: string
  canEdit: boolean
  /** Alasan baca saja untuk ditampilkan; null bila boleh edit. */
  readOnlyReason: string | null
  /** Saran isian saat membuat BAPKP baru, format YYYY-MM-DD (kosong bila tidak ada). */
  saranTanggalDiterimaQc: string
  saranTanggalPemeriksaan: string
  onDirtyChange: (dirty: boolean) => void
}

function ReadOnly({ label, value }: { label: string; value?: string | null }) {
  return (
    <div>
      <Text size="xs" c="dimmed">{label}</Text>
      <Text size="sm">{value || '-'}</Text>
    </div>
  )
}

export function LabQcBapkpTab({
  fkpId, canEdit, readOnlyReason, saranTanggalDiterimaQc, saranTanggalPemeriksaan, onDirtyChange,
}: Props) {
  const detailQuery = useBapkpDetail(fkpId, true)
  const create = useCreateBapkp(fkpId)
  const update = useUpdateBapkp(fkpId)
  const pdf = useDownloadBapkpPdf(fkpId)

  const detail = detailQuery.data
  // 404 dari GET detail artinya BAPKP belum dibuat (bukan galat).
  const belumDibuat = isAxiosError(detailQuery.error) && detailQuery.error.response?.status === 404
  // Draft hanya dibutuhkan selama BAPKP belum dibuat.
  const draftQuery = useBapkpDraft(fkpId, belumDibuat)
  const draft = draftQuery.data
  // Galat hanya ditampilkan bila belum ada data; refetch latar belakang yang gagal tidak boleh
  // menggantikan form yang sedang dipakai.
  const galatDetail = detailQuery.isError && !detail && !belumDibuat ? detailQuery.error : null
  const exists = !!detail

  const [baseline, setBaseline] = useState<BapkpFormState | null>(null)
  const [form, setForm] = useState<BapkpFormState | null>(null)

  const dirty = form && baseline ? isBapkpDirty(form, baseline) : false

  // Kabari induk (peringatan meninggalkan halaman) setiap status dirty berubah.
  useEffect(() => {
    onDirtyChange(dirty)
  }, [dirty, onDirtyChange])

  // Data server/saran hanya mengisi form bila user belum mengetik apa pun.
  const dirtyRef = useRef(false)
  useEffect(() => {
    dirtyRef.current = dirty
  }, [dirty])
  useEffect(() => {
    if (dirtyRef.current) return
    let next: BapkpFormState | null = null
    if (detail) {
      next = fromBapkp(detail)
    } else if (belumDibuat && draft) {
      next = formAwal({
        tanggal_pemeriksaan: saranTanggalPemeriksaan,
        tanggal_diterima_qc: saranTanggalDiterimaQc,
      })
    }
    if (next) {
      setBaseline(next)
      setForm(next)
    }
  }, [detail, belumDibuat, draft, saranTanggalPemeriksaan, saranTanggalDiterimaQc])

  const reset = (next: BapkpFormState) => {
    setBaseline(next)
    setForm(next)
  }

  const handleSave = () => {
    if (!form || !baseline) return
    if (exists) {
      const r = buildUpdatePayload(form, baseline)
      if (r.errors.length > 0) {
        notifications.show({ title: 'Data belum sesuai', message: r.errors[0], color: 'red' })
        return
      }
      if (!r.hasChanges) return
      update.mutate(r.payload, {
        onSuccess: (resp) => {
          reset(fromBapkp(resp))
          notifications.show({ message: 'BAPKP disimpan.', color: 'green' })
        },
      })
      return
    }
    const r = buildCreatePayload(form)
    if (r.errors.length > 0) {
      notifications.show({ title: 'Data belum lengkap', message: r.errors[0], color: 'red' })
      return
    }
    create.mutate(r.payload, {
      onSuccess: (resp) => {
        reset(fromBapkp(resp))
        notifications.show({ message: 'BAPKP dibuat.', color: 'green' })
      },
    })
  }

  // ── Loading / galat ──────────────────────────────────────────────────────
  if (galatDetail) {
    return (
      <Alert color="red" title="BAPKP tidak dapat dimuat">
        {getErrorMessage(galatDetail)}
      </Alert>
    )
  }
  if (belumDibuat && draftQuery.isError && !draft) {
    return (
      <Alert color="red" title="Data awal BAPKP tidak dapat dimuat">
        {getErrorMessage(draftQuery.error)}
      </Alert>
    )
  }
  if (!form || !baseline) {
    return (
      <Group justify="center" py="xl">
        <Loader size="sm" />
      </Group>
    )
  }

  const items = detail?.items ?? draft?.items ?? []
  const outlet = detail?.outlet_nama ?? draft?.outlet_nama
  const distributor = detail?.distributor_nama ?? draft?.distributor_nama
  const nomorBa = exists
    ? detail.nomor_ba
    : `${draft?.nomor_ba_disarankan ?? '-'} (diberikan otomatis saat disimpan)`
  const saving = create.isPending || update.isPending
  const canSubmit = canEdit && (exists ? dirty : true)
  const pdfBlockedReason = !exists
    ? 'BAPKP belum dibuat.'
    : dirty
      ? 'Simpan perubahan dulu supaya PDF memuat data terbaru.'
      : null

  const set = (patch: Partial<BapkpFormState>) =>
    setForm((prev) => (prev ? { ...prev, ...patch } : prev))

  return (
    <Stack gap="md">
      <Group justify="space-between" align="flex-start" wrap="wrap">
        <div>
          <Title order={5}>Berita acara pemeriksaan keluhan pelanggan</Title>
          <Text size="sm" c="dimmed">
            {exists ? 'BAPKP sudah dibuat untuk FKP ini.' : 'BAPKP belum dibuat untuk FKP ini.'}
          </Text>
        </div>
        <Group gap="xs">
          <Button
            variant="default"
            leftSection={<Download size={16} />}
            disabled={!!pdfBlockedReason}
            loading={pdf.isPending}
            title={pdfBlockedReason ?? undefined}
            onClick={() => detail && pdf.mutate(detail.nomor_ba)}
          >
            Unduh PDF
          </Button>
          {canEdit && (
            <Button
              leftSection={<Save size={16} />}
              disabled={!canSubmit}
              loading={saving}
              onClick={handleSave}
            >
              {exists ? 'Simpan BAPKP' : 'Buat BAPKP'}
            </Button>
          )}
        </Group>
      </Group>

      {readOnlyReason && !canEdit && (
        <Alert color="gray" title="Mode baca saja">{readOnlyReason}</Alert>
      )}

      <Paper withBorder p="md">
        <Title order={5} mb="sm">Informasi BAPKP</Title>
        <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="sm">
          <ReadOnly label="Nomor BA" value={nomorBa} />
          <ReadOnly label="Outlet" value={outlet} />
          <ReadOnly label="Distributor" value={distributor} />
        </SimpleGrid>
      </Paper>

      <Paper withBorder p="md">
        <Title order={5} mb="sm">Hasil pemeriksaan</Title>
        <Stack gap="sm">
          <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="sm">
            <TextInput
              label="Tanggal pemeriksaan"
              description={
                form.tanggal_pemeriksaan ? formatHariTanggal(form.tanggal_pemeriksaan) : undefined
              }
              type="date"
              withAsterisk
              disabled={!canEdit}
              value={form.tanggal_pemeriksaan}
              onChange={(e) => set({ tanggal_pemeriksaan: e.currentTarget.value })}
            />
            <TextInput
              label="Tanggal diterima QC"
              description={
                form.tanggal_diterima_qc ? formatHariTanggal(form.tanggal_diterima_qc) : undefined
              }
              type="date"
              withAsterisk
              disabled={!canEdit}
              value={form.tanggal_diterima_qc}
              onChange={(e) => set({ tanggal_diterima_qc: e.currentTarget.value })}
            />
          </SimpleGrid>
          {exists && detail.tenggat_terpenuhi != null && (
            <Text size="xs" c="dimmed">
              {detail.tenggat_terpenuhi
                ? 'FKP diterima QC kurang dari 1 minggu setelah tanggal keluhan.'
                : 'FKP diterima QC 1 minggu atau lebih setelah tanggal keluhan.'}
            </Text>
          )}
          <Select
            label="Sumber ketidaksesuaian"
            placeholder="Pilih sumber"
            data={SUMBER_KETIDAKSESUAIAN_OPTIONS}
            clearable={!exists}
            allowDeselect={!exists}
            disabled={!canEdit}
            value={form.sumber_ketidaksesuaian || null}
            onChange={(v) => set({ sumber_ketidaksesuaian: v ?? '' })}
          />
          <Textarea
            label="Catatan pemeriksaan"
            autosize
            minRows={3}
            disabled={!canEdit}
            value={form.catatan_pemeriksaan}
            onChange={(e) => set({ catatan_pemeriksaan: e.currentTarget.value })}
          />
          {exists && canEdit && (
            <Text size="xs" c="dimmed">
              Isian yang sudah tersimpan dapat diganti, tetapi tidak dapat dikosongkan.
            </Text>
          )}
        </Stack>
      </Paper>

      <Paper withBorder p="md">
        <Title order={5} mb="xs">Produk yang dikeluhkan</Title>
        <Text size="xs" c="dimmed" mb="sm">
          Data per produk (umur produk, tanggal kiriman, lama di gudang) diambil dari tab Data
          investigasi.
        </Text>
        {items.length === 0 ? (
          <Text size="sm" c="dimmed">Tidak ada item.</Text>
        ) : (
          <Table.ScrollContainer minWidth={520}>
            <Table verticalSpacing="xs" fz="sm">
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Produk</Table.Th>
                  <Table.Th>Jumlah</Table.Th>
                  <Table.Th>Kode produksi</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {items.map((it) => (
                  <Table.Tr key={it.fkp_item_id}>
                    <Table.Td>{it.nama_produk}</Table.Td>
                    <Table.Td>
                      {it.qty ?? '-'}
                      {it.jenis_kemasan ? ` ${it.jenis_kemasan}` : ''}
                    </Table.Td>
                    <Table.Td>{it.batch_number || '-'}</Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
        )}
      </Paper>
    </Stack>
  )
}
