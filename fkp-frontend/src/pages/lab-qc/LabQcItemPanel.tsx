import type { ReactNode } from 'react'
import {
  ActionIcon, Badge, Button, Group, NumberInput, Paper, Select, SimpleGrid, Stack, Table, Text,
  TextInput, Textarea, Title,
} from '@mantine/core'
import { Plus, Trash2 } from 'lucide-react'
import { SearchableSelect } from '@/components/ui/SearchableSelect'
import type { SearchableSelectOption } from '@/components/ui/SearchableSelect'
import { SATUAN_KIRIMAN, UNIT_STOK } from '@/constants/labQc'
import { SAMPLE_STATUS_LABEL } from '@/types'
import type { SampleShipment } from '@/types'
import type { InvestigasiItem } from '@/types/investigasiQc'
import {
  keTon,
  type HasilUjiForm, type ItemForm, type KirimanBarisForm, type KirimanForm, type ProduksiForm,
} from './investigasiForm'
import { formatUmur } from '@/lib/utils'
import { formatTanggal } from './format'

/** SampleShipment + tautan hasil uji dari backend (belum ada di tipe SampleShipment lama). */
export type SampleRow = SampleShipment & { hasil_uji_id?: string | null }

interface Props {
  /** Data server (untuk bagian baca saja dan umur hasil hitungan). */
  server: InvestigasiItem
  value: ItemForm
  disabled: boolean
  distributorOptions: SearchableSelectOption[]
  samples: SampleRow[]
  onHasil: (patch: Partial<HasilUjiForm>) => void
  onKiriman: (patch: Partial<Omit<KirimanForm, 'baris'>>) => void
  onProduksi: (patch: Partial<ProduksiForm>) => void
  onBarisAdd: () => void
  onBarisChange: (key: string, patch: Partial<Omit<KirimanBarisForm, 'key'>>) => void
  onBarisRemove: (key: string) => void
}

function ReadOnly({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div>
      <Text size="xs" c="dimmed">{label}</Text>
      <Text size="sm">{value === null || value === undefined || value === '' ? '-' : value}</Text>
    </div>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Paper withBorder p="md">
      <Title order={5} mb="sm">{title}</Title>
      {children}
    </Paper>
  )
}

const TWO_COL = { base: 1, sm: 2 } as const

export function LabQcItemPanel({
  server, value, disabled, distributorOptions, samples,
  onHasil, onKiriman, onProduksi, onBarisAdd, onBarisChange, onBarisRemove,
}: Props) {
  const { hasil_uji: hu, kiriman: k, produksi: p } = value
  const stokTon = keTon(p.stok, p.stok_unit)

  return (
    <Stack gap="md" mt="md">
      {/* ── Identitas produk (baca saja) ─────────────────────────────── */}
      <Section title="Identitas produk">
        <SimpleGrid cols={TWO_COL} spacing="sm">
          <ReadOnly label="Nama produk" value={server.nama_produk} />
          <ReadOnly
            label="Jumlah keluhan"
            value={`${server.qty}${server.jenis_kemasan ? ` ${server.jenis_kemasan}` : ''}`}
          />
          <ReadOnly label="Kode produksi" value={server.batch_number} />
          <ReadOnly label="Tanggal kadaluarsa" value={formatTanggal(server.expired_date)} />
          <ReadOnly label="Tanggal pembelian" value={formatTanggal(server.tanggal_pembelian)} />
        </SimpleGrid>
      </Section>

      {/* ── Hasil cek sample ─────────────────────────────────────────── */}
      <Section title="Hasil cek sample">
        {samples.length > 0 ? (
          <Stack gap="xs" mb="md">
            <Table.ScrollContainer minWidth={420}>
              <Table verticalSpacing="xs" fz="sm">
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>No. resi</Table.Th>
                    <Table.Th>Status</Table.Th>
                    <Table.Th>Qty</Table.Th>
                    <Table.Th>Hasil uji</Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {samples.map((s) => (
                    <Table.Tr key={s.id}>
                      <Table.Td>{s.nomor_resi || '-'}</Table.Td>
                      <Table.Td>{SAMPLE_STATUS_LABEL[s.status] ?? s.status}</Table.Td>
                      <Table.Td>{s.qty_sample}</Table.Td>
                      <Table.Td>
                        {s.hasil_uji_id
                          ? <Badge variant="light" color="green">Tertaut</Badge>
                          : <Badge variant="light" color="gray">Belum</Badge>}
                      </Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            </Table.ScrollContainer>
            {samples.length > 1 && (
              <Text size="xs" c="dimmed">
                Satu hasil uji berlaku untuk semua sample item ini. Bila hasil antar sample
                berbeda, tulis di Temuan lain.
              </Text>
            )}
          </Stack>
        ) : (
          <Text size="xs" c="dimmed" mb="md">
            Item ini tidak punya sample fisik. Isi hasil uji bila QC tetap memeriksa dari foto
            atau sumber lain.
          </Text>
        )}

        <Stack gap="sm">
          <ReadOnly
            label="Umur produk saat investigasi"
            value={
              server.umur_saat_investigasi_hari == null
                ? '- (dihitung otomatis dari tanggal produksi dan tanggal investigasi, setelah disimpan)'
                : formatUmur(server.umur_saat_investigasi_hari, server.produksi?.tanggal_produksi)
            }
          />
          <Textarea
            label="Kondisi fisik"
            autosize
            minRows={2}
            disabled={disabled}
            value={hu.kondisi_fisik}
            onChange={(e) => onHasil({ kondisi_fisik: e.currentTarget.value })}
          />
          <SimpleGrid cols={{ base: 1, sm: 3 }} spacing="sm">
            <TextInput
              label="Aroma"
              disabled={disabled}
              value={hu.aroma}
              onChange={(e) => onHasil({ aroma: e.currentTarget.value })}
            />
            <TextInput
              label="Warna"
              disabled={disabled}
              value={hu.warna}
              onChange={(e) => onHasil({ warna: e.currentTarget.value })}
            />
            <TextInput
              label="Tekstur"
              disabled={disabled}
              value={hu.tekstur}
              onChange={(e) => onHasil({ tekstur: e.currentTarget.value })}
            />
          </SimpleGrid>
          <SimpleGrid cols={TWO_COL} spacing="sm">
            <NumberInput
              label="Kadar air awal"
              suffix=" %"
              min={0}
              max={100}
              decimalScale={2}
              decimalSeparator=","
              allowNegative={false}
              hideControls
              disabled={disabled}
              value={hu.kadar_air_awal}
              onChange={(v) => onHasil({ kadar_air_awal: v })}
            />
            <NumberInput
              label="Kadar air saat investigasi"
              suffix=" %"
              min={0}
              max={100}
              decimalScale={2}
              decimalSeparator=","
              allowNegative={false}
              hideControls
              disabled={disabled}
              value={hu.kadar_air_investigasi}
              onChange={(v) => onHasil({ kadar_air_investigasi: v })}
            />
          </SimpleGrid>
          <Textarea
            label="Temuan lain"
            autosize
            minRows={2}
            disabled={disabled}
            value={hu.temuan_lain}
            onChange={(e) => onHasil({ temuan_lain: e.currentTarget.value })}
          />
        </Stack>
      </Section>

      {/* ── Data kiriman ─────────────────────────────────────────────── */}
      <Section title="Data kiriman">
        <Text size="xs" c="dimmed" mb="sm">
          Pengiriman produk dari gudang ke distributor saat pelanggan membeli. Bukan pengiriman
          sample dan bukan barang pengganti.
        </Text>
        <Stack gap="sm">
          <SimpleGrid cols={TWO_COL} spacing="sm">
            <TextInput
              label="Tanggal kiriman"
              type="date"
              disabled={disabled}
              value={k.tanggal_kirim}
              onChange={(e) => onKiriman({ tanggal_kirim: e.currentTarget.value })}
            />
            <SearchableSelect
              label="Tujuan pengiriman (distributor)"
              placeholder="Pilih distributor"
              options={distributorOptions}
              value={k.distributor_id}
              onChange={(v) => onKiriman({ distributor_id: v })}
              disabled={disabled}
              size="sm"
            />
            <TextInput
              label="Armada"
              description="Kendaraan pengiriman dari gudang ke distributor"
              disabled={disabled}
              value={k.armada}
              onChange={(e) => onKiriman({ armada: e.currentTarget.value })}
            />
            <TextInput
              label="Nomor kendaraan"
              disabled={disabled}
              value={k.nomor_kendaraan}
              onChange={(e) => onKiriman({ nomor_kendaraan: e.currentTarget.value })}
            />
            <NumberInput
              label="Jumlah"
              min={0}
              allowDecimal={false}
              allowNegative={false}
              hideControls
              disabled={disabled}
              value={k.jumlah}
              onChange={(v) => onKiriman({ jumlah: v })}
            />
            <Select
              label="Satuan"
              data={SATUAN_KIRIMAN}
              clearable
              disabled={disabled}
              value={k.satuan || null}
              onChange={(v) => onKiriman({ satuan: v ?? '' })}
            />
          </SimpleGrid>
          <Textarea
            label="Kondisi armada"
            autosize
            minRows={1}
            disabled={disabled}
            value={k.kondisi_armada}
            onChange={(e) => onKiriman({ kondisi_armada: e.currentTarget.value })}
          />
          <Textarea
            label="Kondisi saat loading"
            autosize
            minRows={1}
            disabled={disabled}
            value={k.kondisi_loading}
            onChange={(e) => onKiriman({ kondisi_loading: e.currentTarget.value })}
          />

          <div>
            <Group justify="space-between" mb="xs">
              <Text size="sm" fw={500}>Data pengiriman produk</Text>
              {!disabled && (
                <Button
                  size="xs"
                  variant="default"
                  leftSection={<Plus size={14} />}
                  onClick={onBarisAdd}
                >
                  Tambah baris
                </Button>
              )}
            </Group>
            {k.baris.length === 0 ? (
              <Text size="sm" c="dimmed">Belum ada baris pengiriman.</Text>
            ) : (
              <Table.ScrollContainer minWidth={720}>
                <Table verticalSpacing="xs">
                  <Table.Thead>
                    <Table.Tr>
                      <Table.Th>Tanggal</Table.Th>
                      <Table.Th>Distributor</Table.Th>
                      <Table.Th>Jumlah</Table.Th>
                      <Table.Th>Satuan</Table.Th>
                      <Table.Th />
                    </Table.Tr>
                  </Table.Thead>
                  <Table.Tbody>
                    {k.baris.map((r) => (
                      <Table.Tr key={r.key}>
                        <Table.Td w={150}>
                          <TextInput
                            size="xs"
                            type="date"
                            aria-label="Tanggal pengiriman"
                            disabled={disabled}
                            value={r.tanggal_kirim}
                            onChange={(e) =>
                              onBarisChange(r.key, { tanggal_kirim: e.currentTarget.value })}
                          />
                        </Table.Td>
                        <Table.Td miw={240}>
                          <SearchableSelect
                            aria-label="Distributor tujuan"
                            placeholder="Pilih distributor"
                            options={distributorOptions}
                            value={r.distributor_id}
                            onChange={(v) => onBarisChange(r.key, { distributor_id: v })}
                            disabled={disabled}
                            size="xs"
                          />
                        </Table.Td>
                        <Table.Td w={110}>
                          <NumberInput
                            size="xs"
                            aria-label="Jumlah"
                            min={1}
                            allowDecimal={false}
                            allowNegative={false}
                            hideControls
                            disabled={disabled}
                            value={r.jumlah}
                            onChange={(v) => onBarisChange(r.key, { jumlah: v })}
                          />
                        </Table.Td>
                        <Table.Td w={110}>
                          <Select
                            size="xs"
                            aria-label="Satuan"
                            data={SATUAN_KIRIMAN}
                            allowDeselect={false}
                            disabled={disabled}
                            value={r.satuan || null}
                            onChange={(v) => onBarisChange(r.key, { satuan: v ?? '' })}
                          />
                        </Table.Td>
                        <Table.Td w={44}>
                          {!disabled && (
                            <ActionIcon
                              variant="subtle"
                              color="red"
                              aria-label="Hapus baris"
                              onClick={() => onBarisRemove(r.key)}
                            >
                              <Trash2 size={16} />
                            </ActionIcon>
                          )}
                        </Table.Td>
                      </Table.Tr>
                    ))}
                  </Table.Tbody>
                </Table>
              </Table.ScrollContainer>
            )}
          </div>
        </Stack>
      </Section>

      {/* ── Data proses produksi ─────────────────────────────────────── */}
      <Section title="Data proses produksi">
        <Stack gap="sm">
          <SimpleGrid cols={TWO_COL} spacing="sm">
            <TextInput
              label="Nama karu"
              disabled={disabled}
              value={p.nama_karu}
              onChange={(e) => onProduksi({ nama_karu: e.currentTarget.value })}
            />
            <TextInput
              label="Nama QC"
              disabled={disabled}
              value={p.nama_qc}
              onChange={(e) => onProduksi({ nama_qc: e.currentTarget.value })}
            />
            <NumberInput
              label="Jumlah produksi"
              min={0}
              allowDecimal={false}
              allowNegative={false}
              hideControls
              disabled={disabled}
              value={p.jumlah_produksi}
              onChange={(v) => onProduksi({ jumlah_produksi: v })}
            />
            <Select
              label="Satuan produksi"
              data={SATUAN_KIRIMAN}
              clearable
              disabled={disabled}
              value={p.satuan_produksi || null}
              onChange={(v) => onProduksi({ satuan_produksi: v ?? '' })}
            />
            <TextInput
              label="Tanggal produksi"
              type="date"
              disabled={disabled}
              value={p.tanggal_produksi}
              onChange={(e) => onProduksi({ tanggal_produksi: e.currentTarget.value })}
            />
            <TextInput
              label="Shift"
              disabled={disabled}
              value={p.shift}
              onChange={(e) => onProduksi({ shift: e.currentTarget.value })}
            />
            <NumberInput
              label="Kadar air"
              suffix=" %"
              min={0}
              max={100}
              decimalScale={2}
              decimalSeparator=","
              allowNegative={false}
              hideControls
              disabled={disabled}
              value={p.kadar_air}
              onChange={(v) => onProduksi({ kadar_air: v })}
            />
            <NumberInput
              label="Bulky"
              description="Contoh: 0,31"
              min={0}
              decimalScale={3}
              decimalSeparator=","
              allowNegative={false}
              hideControls
              disabled={disabled}
              value={p.bulky}
              onChange={(v) => onProduksi({ bulky: v })}
            />
            <TextInput
              label="Umur tepung terigu"
              description="Opsional"
              disabled={disabled}
              value={p.umur_tepung_terigu}
              onChange={(e) => onProduksi({ umur_tepung_terigu: e.currentTarget.value })}
            />
            <ReadOnly
              label="Umur produk di gudang"
              value={
                server.umur_di_gudang_hari == null
                  ? '- (dihitung otomatis dari tanggal produksi dan tanggal kiriman, setelah disimpan)'
                  : formatUmur(server.umur_di_gudang_hari, server.produksi?.tanggal_produksi)
              }
            />
            {/* <NumberInput
              label="Stok saat ini"
              min={0}
              allowDecimal={false}
              allowNegative={false}
              hideControls
              disabled={disabled}
              value={p.stok_saat_ini}
              onChange={(v) => onProduksi({ stok_saat_ini: v })}
            />
            <Select
              label="Satuan stok"
              data={SATUAN_STOK}
              clearable
              disabled={disabled}
              value={p.satuan_stok || null}
              onChange={(v) => onProduksi({ satuan_stok: v ?? '' })}
            /> */}
            <NumberInput
              label="Stok saat ini"
              description={
                stokTon === null
                  ? 'Disimpan dalam ton'
                  : `Disimpan: ${stokTon.toLocaleString('id-ID', { maximumFractionDigits: 3 })} ton`
              }
              min={0}
              decimalScale={p.stok_unit === 'kg' ? 0 : 3}
              decimalSeparator=","
              allowNegative={false}
              hideControls
              disabled={disabled}
              value={p.stok}
              onChange={(v) => onProduksi({ stok: v })}
            />
            <Select
              label="Satuan stok"
              data={UNIT_STOK}
              allowDeselect={false}
              disabled={disabled}
              value={p.stok_unit}
              onChange={(v) => onProduksi({ stok_unit: v === 'kg' ? 'kg' : 'ton' })}
            />
          </SimpleGrid>
          <Textarea
            label="Trouble proses"
            autosize
            minRows={2}
            disabled={disabled}
            value={p.trouble_proses}
            onChange={(e) => onProduksi({ trouble_proses: e.currentTarget.value })}
          />
          <Textarea
            label="Catatan"
            autosize
            minRows={2}
            disabled={disabled}
            value={p.catatan}
            onChange={(e) => onProduksi({ catatan: e.currentTarget.value })}
          />
        </Stack>
      </Section>
    </Stack>
  )
}
