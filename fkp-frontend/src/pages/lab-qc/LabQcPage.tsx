import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Alert, Badge, Button, Group, Loader, Paper, Select, Table, Text, TextInput,
} from '@mantine/core'
import PageHeader from '@/components/ui/PageHeader'
import { LAB_QC_STATUSES } from '@/constants/labQc'
import { useFkpList } from '@/hooks/useFkp'
import { getErrorMessage } from '@/lib/utils'
import { FKP_STATUS_LABEL } from '@/types'
import type { FkpStatusKey } from '@/types'
import { formatTanggal } from './format'

export default function LabQcPage() {
  const { data = [], isLoading, isError, error } = useFkpList()
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<string | null>(null)

  // FKP di tahap Lab QC, tanpa jalur pcs. Filter status backend hanya menerima satu nilai,
  // jadi disaring di sini. Urut dari yang paling lama diajukan (antrean kerja).
  const inLab = useMemo(
    () =>
      data
        .filter((f) => LAB_QC_STATUSES.includes(f.status) && f.jalur !== 'pcs')
        .sort((a, b) =>
          (a.tanggal_pengajuan ?? a.created_at).localeCompare(b.tanggal_pengajuan ?? b.created_at),
        ),
    [data],
  )

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase()
    return inLab.filter((f) => {
      if (status && f.status !== status) return false
      if (!q) return true
      return [f.nomor_fkp, f.distributor_info?.nama_perusahaan, f.outlet_info?.nama_toko]
        .filter(Boolean)
        .some((v) => (v as string).toLowerCase().includes(q))
    })
  }, [inLab, search, status])

  const sudah = inLab.filter((f) => f.status === 'investigated').length
  const perlu = inLab.length - sudah

  return (
    <div className="space-y-6 animate-fade-in">
      <PageHeader
        title="Investigasi QC dan penerbitan BA pemeriksaan QC"
        description={`${perlu} FKP perlu diinvestigasi, ${sudah} sudah selesai investigasi.`}
      />

      <Group gap="md" className="flex-col w-full md:flex-row">
        <TextInput
          label="Cari"
          placeholder="Nomor FKP, distributor, atau outlet"
          value={search}
          onChange={(e) => setSearch(e.currentTarget.value)}
          className="w-full md:flex-1 md:min-w-0"
        />

        <Select
          label="Status"
          placeholder="Semua status"
          clearable
          data={LAB_QC_STATUSES.map((s: FkpStatusKey) => ({
            value: s,
            label: FKP_STATUS_LABEL[s],
          }))}
          value={status}
          onChange={setStatus}
          className="w-full md:w-80 md:flex-none"
        />
      </Group>

      {isError && (
        <Alert color="red" title="Daftar FKP tidak dapat dimuat">
          {getErrorMessage(error)}
        </Alert>
      )}

      <Paper withBorder>
        {isLoading ? (
          <Group justify="center" py="xl">
            <Loader size="sm" />
          </Group>
        ) : rows.length === 0 ? (
          <Text size="sm" c="dimmed" ta="center" py="xl">
            {inLab.length === 0
              ? 'Belum ada FKP di tahap pemeriksaan QC.'
              : 'Tidak ada FKP yang cocok dengan pencarian atau filter.'}
          </Text>
        ) : (
          <Table.ScrollContainer minWidth={760}>
            <Table verticalSpacing="sm" highlightOnHover>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Nomor FKP</Table.Th>
                  <Table.Th>Distributor</Table.Th>
                  <Table.Th>Outlet</Table.Th>
                  <Table.Th>Tanggal pengajuan</Table.Th>
                  <Table.Th>Status</Table.Th>
                  <Table.Th />
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {rows.map((f) => (
                  <Table.Tr key={f.id}>
                    <Table.Td>{f.nomor_fkp}</Table.Td>
                    <Table.Td>{f.distributor_info?.nama_perusahaan ?? '-'}</Table.Td>
                    <Table.Td>{f.outlet_info?.nama_toko ?? '-'}</Table.Td>
                    <Table.Td>{formatTanggal(f.tanggal_pengajuan)}</Table.Td>
                    <Table.Td>
                      <Badge variant="light">{FKP_STATUS_LABEL[f.status]}</Badge>
                    </Table.Td>
                    <Table.Td>
                      <Button
                        component={Link}
                        to={`/investigasi-qc/${f.id}`}
                        size="xs"
                        variant="default"
                      >
                        Buka lab
                      </Button>
                    </Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
        )}
      </Paper>
    </div>
  )
}
