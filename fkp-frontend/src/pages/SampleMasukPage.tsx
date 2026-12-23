import { useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import {
  ActionIcon, Anchor, Badge, Button, Center, Group, Loader, Menu, Pagination,
  Stack, Table, Text,
} from '@mantine/core'
import { MoreHorizontal, RefreshCw } from 'lucide-react'
// PageHeader adalah default export (sama seperti di FkpListPage dan SuratJalanPage).
import { FilterBar } from '@/components/ui/FilterBar'
import { sampleInboxKeys, useSampleInbox, useSampleInboxSummary } from '@/hooks/useSampleInbox'
import { useKodeRole } from '@/store/authStore'
import { SAMPLE_STATUS_LABEL } from '@/types'
import type { SampleInboxItem, SampleStatusKey } from '@/types'
import { LAB_QC_VIEW_ROLES } from '@/constants/labQc'
import PageHeader from '@/components/ui/PageHeader'
import { Modal } from '@/components/ui/Modal'

// ─── Konstanta ───────────────────────────────────────────────────────────────

const PAGE_SIZE = 20

type TabKey = 'all' | 'shipped' | 'delivered' | 'received_by_warehouse' | 'in_qc' | 'examined' | 'cancelled'

// Nilai `status` yang dikirim ke backend per tab (kosong = semua).
const TAB_STATUS: Record<TabKey, string | undefined> = {
  all: undefined,
  shipped: 'shipped',
  delivered: 'delivered',
  received_by_warehouse: 'received_by_warehouse',
  in_qc: 'forwarded_to_qc,under_qc_review',
  examined: 'examined',
  cancelled: 'cancelled',
}

// ─── Helper ──────────────────────────────────────────────────────────────────

// 'YYYY-MM-DD' dipecah manual (new Date() menganggapnya UTC → bisa geser hari di zona WIB).
function fmtTanggal(value: string | null | undefined): string {
  if (!value) return '-'
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [y, m, d] = value.split('-')
    return `${d}/${m}/${y}`
  }
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString('id-ID')
}

function fmtWaktu(value: string | null | undefined): string {
  if (!value) return '-'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('id-ID')
}

function statusBadge(status: SampleStatusKey) {
  return (
    <Badge variant="light" radius="sm" color={status === 'examined' ? 'green' : 'gray'}>
      {SAMPLE_STATUS_LABEL[status]}
    </Badge>
  )
}

function orDash(value: ReactNode): ReactNode {
  return value === null || value === undefined || value === '' ? '-' : value
}

function asalText(s: SampleInboxItem): string {
  return [s.distributor_nama, s.outlet_nama].filter(Boolean).join(' / ') || '-'
}

// ─── Halaman ─────────────────────────────────────────────────────────────────

export function SampleMasukPage() {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const kodeRole = useKodeRole()

  // Status awal mengikuti pekerjaan utama tiap role.
  const defaultTab: TabKey =
    kodeRole === 'warehouse' ? 'delivered' : kodeRole === 'qc' ? 'in_qc' : 'all'
  const [tab, setTab] = useState<TabKey>(defaultTab)
  const [search, setSearch] = useState('')
  const [dari, setDari] = useState('')
  const [sampai, setSampai] = useState('')
  const [detail, setDetail] = useState<SampleInboxItem | null>(null)
  // Debounce sudah ditangani FilterBar (300 ms), jadi `search` langsung dipakai sebagai kata kunci.
  const keyword = search.trim()

  const rangeInvalid = !!dari && !!sampai && dari > sampai

  // Halaman kembali ke 1 otomatis saat status / pencarian / tanggal berubah:
  // nomor halaman disimpan bersama kunci filternya, tanpa useEffect.
  const filterKey = `${tab}|${keyword}|${dari}|${sampai}`
  const [pageState, setPageState] = useState({ key: filterKey, page: 1 })
  const page = pageState.key === filterKey ? pageState.page : 1
  const setPage = (p: number) => setPageState({ key: filterKey, page: p })

  const summaryQ = useSampleInboxSummary()
  const listQ = useSampleInbox(
    {
      page,
      page_size: PAGE_SIZE,
      status: TAB_STATUS[tab],
      search: keyword || undefined,
      tanggal_dari: dari || undefined,
      tanggal_sampai: sampai || undefined,
    },
    !rangeInvalid,
  )

  const data = listQ.data
  const isFetching = summaryQ.isFetching || listQ.isFetching

  // Dipanggil FilterBar setelah search dikosongkan. Karena memakai onReset, semua field
  // (status dan tanggal) dikembalikan di sini ke nilai bawaan.
  const resetFilter = () => {
    setTab(defaultTab)
    setDari('')
    setSampai('')
  }
  const refreshAll = () => {
    void qc.invalidateQueries({ queryKey: sampleInboxKeys.all })
  }

  const counts = summaryQ.data?.counts
  const sum = (...keys: SampleStatusKey[]) =>
    counts ? keys.reduce((total, key) => total + counts[key], 0) : undefined
  const withCount = (label: string, n: number | undefined) =>
    n === undefined ? label : `${label} (${n})`
  const tabData = [
    { value: 'all', label: withCount('Semua', summaryQ.data?.total) },
    { value: 'shipped', label: withCount('Dikirim', sum('shipped')) },
    { value: 'delivered', label: withCount('Perlu Diterima', sum('delivered')) },
    { value: 'received_by_warehouse', label: withCount('Di Warehouse', sum('received_by_warehouse')) },
    { value: 'in_qc', label: withCount('Di QC', sum('forwarded_to_qc', 'under_qc_review')) },
    { value: 'examined', label: withCount('Selesai', sum('examined')) },
    { value: 'cancelled', label: withCount('Dibatalkan', sum('cancelled')) },
  ]

  const renderTable = (rows: SampleInboxItem[]) => (
    <Table.ScrollContainer minWidth={1000}>
      <Table verticalSpacing="sm" highlightOnHover>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>FKP</Table.Th>
            <Table.Th>Produk</Table.Th>
            <Table.Th>Pengirim</Table.Th>
            <Table.Th>Pengiriman</Table.Th>
            <Table.Th>Status</Table.Th>
            <Table.Th>Dokumen</Table.Th>
            <Table.Th>Aksi</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {rows.map((s) => (
            <Table.Tr key={s.id}>
              <Table.Td>
                <Anchor component="button" type="button" size="sm" ff="monospace"
                  onClick={() => navigate(`/fkp/${s.fkp_id}`)}>
                  {s.nomor_fkp}
                </Anchor>
                <Text size="xs" c="dimmed">{asalText(s)}</Text>
              </Table.Td>
              <Table.Td>
                <Text size="sm">{s.nama_produk}</Text>
                <Text size="xs" c="dimmed">
                  {s.jenis_kemasan ? `${s.jenis_kemasan} · ` : ''}Sample {s.qty_sample} dari {s.qty_item_keluhan}
                </Text>
              </Table.Td>
              <Table.Td><Text size="sm">{orDash(s.pengirim_nama)}</Text></Table.Td>
              <Table.Td>
                <Text size="sm">{[s.ekspedisi, s.nomor_resi].filter(Boolean).join(' · ') || '-'}</Text>
                <Text size="xs" c="dimmed">Kirim {fmtTanggal(s.tanggal_kirim)}</Text>
              </Table.Td>
              <Table.Td>{statusBadge(s.status)}</Table.Td>
              <Table.Td><Text size="sm">{s.jumlah_dokumen}</Text></Table.Td>
              <Table.Td>
                <Group gap="xs" wrap="nowrap">
                  <Menu position="bottom-end" radius="sm" withinPortal>
                    <Menu.Target>
                      <ActionIcon variant="subtle" color="gray" aria-label="Menu lainnya">
                        <MoreHorizontal size={16} />
                      </ActionIcon>
                    </Menu.Target>
                    <Menu.Dropdown>
                      <Menu.Item onClick={() => setDetail(s)}>Lihat Detail</Menu.Item>
                      <Menu.Item onClick={() => navigate(`/fkp/${s.fkp_id}`)}>Buka FKP</Menu.Item>
                    </Menu.Dropdown>
                  </Menu>
                </Group>
              </Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
    </Table.ScrollContainer>
  )

  const renderBody = () => {
    if (rangeInvalid) {
      return <Text c="dimmed" ta="center" py="xl">Rentang tanggal tidak valid.</Text>
    }
    if (listQ.isLoading) {
      return <Center py="xl"><Loader size="sm" /></Center>
    }
    if (listQ.isError) {
      return (
        <Center py="xl">
          <Stack align="center" gap="xs">
            <Text c="red" size="sm">Gagal memuat data.</Text>
            <Button variant="default" radius="sm" size="compact-sm" onClick={() => void listQ.refetch()}>
              Coba Lagi
            </Button>
          </Stack>
        </Center>
      )
    }
    if (!data || data.items.length === 0) {
      return <Text c="dimmed" ta="center" py="xl">Tidak ada sample pada filter ini.</Text>
    }
    return (
      <div style={{ opacity: listQ.isPlaceholderData ? 0.6 : 1 }}>{renderTable(data.items)}</div>
    )
  }

  const showPagination = !rangeInvalid && !!data && data.total > 0
  const from = data ? (data.page - 1) * data.page_size + 1 : 0
  const to = data ? Math.min(data.page * data.page_size, data.total) : 0

  return (
    <Stack gap="md">
      <PageHeader
        title="Sample Masuk"
        description="Pantau sample keluhan dari seluruh FKP — dari pengiriman sampai selesai diperiksa QC"
        actions={
          <Button variant="default" radius="sm" leftSection={<RefreshCw size={14} />}
            loading={isFetching} onClick={refreshAll}>
            Muat Ulang
          </Button>
        }
      />

      <FilterBar
        search={search}
        onSearchChange={setSearch}
        searchPlaceholder="Cari no. FKP, produk, resi, tanda terima, distributor, toko..."
        fields={[
          {
            // Pengganti tab: nilai bawaan (sesuai role) tidak dihitung sebagai filter aktif
            key: 'status',
            type: 'select',
            label: 'Status',
            value: tab,
            defaultValue: defaultTab,
            onChange: (v) => setTab((v || defaultTab) as TabKey),
            options: tabData,
            placeholder: 'Pilih status',
          },
          {
            key: 'tanggal',
            type: 'date-range',
            from: dari,
            to: sampai,
            onFromChange: setDari,
            onToChange: setSampai,
            fromLabel: 'Tanggal kirim dari',
            toLabel: 'Tanggal kirim sampai',
          },
        ]}
        onReset={resetFilter}
      />

      {renderBody()}

      {showPagination && data && (
        <Group justify="space-between">
          <Text size="xs" c="dimmed">Menampilkan {from}–{to} dari {data.total}</Text>
          {data.total_pages > 1 && (
            <Pagination size="sm" radius="sm" total={data.total_pages} value={page} onChange={setPage} />
          )}
        </Group>
      )}

      {detail && (
        <DetailModal sample={detail} kodeRole={kodeRole} onClose={() => setDetail(null)}
          onOpenFkp={() => navigate(`/fkp/${detail.fkp_id}`)} />
      )}
    </Stack>
  )
}


// ─── Modal: Detail (read-only) ───────────────────────────────────────────────

function DetailRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-start gap-3">
      <span className="w-40 shrink-0 text-sm text-gray-500">{label}</span>
      <div className="flex-1 text-sm">{orDash(value)}</div>
    </div>
  )
}

function DetailModal({ sample: s, kodeRole, onClose, onOpenFkp }: {
  sample: SampleInboxItem
  kodeRole: string
  onClose: () => void
  onOpenFkp: () => void
}) {
  return (
    <Modal isOpen onClose={onClose} title={`Sample ${s.nomor_fkp}`} size="lg">
      <div className="space-y-4">
        <div className="space-y-2">
          <DetailRow label="Status" value={statusBadge(s.status)} />
          <DetailRow label="Asal" value={asalText(s)} />
          <DetailRow label="Produk" value={s.nama_produk} />
          <DetailRow label="Kemasan" value={s.jenis_kemasan} />
          <DetailRow label="Qty sample" value={`${s.qty_sample} dari ${s.qty_item_keluhan} (qty keluhan)`} />
          <DetailRow label="Pengirim" value={s.pengirim_nama} />
          <DetailRow label="Ekspedisi" value={s.ekspedisi} />
          <DetailRow label="No. Resi" value={s.nomor_resi} />
          <DetailRow label="Tanggal kirim" value={fmtTanggal(s.tanggal_kirim)} />
          <DetailRow label="Catatan pengirim" value={s.catatan_pengirim} />
          <DetailRow label="Terkirim ke tujuan" value={s.tanggal_delivered ? fmtWaktu(s.tanggal_delivered) : null} />
          <DetailRow label="No. tanda terima" value={s.nomor_tanda_terima} />
          <DetailRow label="Diterima warehouse" value={s.tanggal_diterima ? fmtWaktu(s.tanggal_diterima) : null} />
          <DetailRow label="Catatan warehouse" value={s.catatan_warehouse} />
          <DetailRow label="Mulai diperiksa QC" value={s.tanggal_mulai_periksa ? fmtWaktu(s.tanggal_mulai_periksa) : null} />
          <DetailRow label="Selesai diperiksa" value={s.tanggal_selesai_periksa ? fmtWaktu(s.tanggal_selesai_periksa) : null} />
          {LAB_QC_VIEW_ROLES.includes(kodeRole) && (
            <DetailRow
              label="Hasil uji"
              value={
                s.hasil_uji_id
                  ? <Badge variant="light" color="green" radius="sm">Tercatat di Lab QC</Badge>
                  : <Badge variant="light" color="gray" radius="sm">Belum ada hasil uji</Badge>
              }
            />
          )}
          {s.status === 'cancelled' && (
            <>
              <DetailRow label="Dibatalkan" value={s.tanggal_batal ? fmtWaktu(s.tanggal_batal) : null} />
              <DetailRow label="Alasan batal" value={s.alasan_batal} />
            </>
          )}
          <DetailRow label="Jumlah dokumen" value={s.jumlah_dokumen} />
        </div>

        <p className="text-xs text-gray-500">
          Aksi (terima, serahkan ke QC, periksa, batalkan, upload dokumen) dilakukan dari halaman detail FKP.
        </p>

        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="btn-outline">Tutup</button>
          <button type="button" onClick={onOpenFkp} className="btn-primary">Buka FKP</button>
        </div>
      </div>
    </Modal>
  )
}