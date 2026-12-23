import { Button, Group, Loader, Stack, Text } from '@mantine/core'
import type { WilayahLengkap } from '@/types/wilayah'
import type { ReverseState } from '@/hooks/useWilayahFromPin'

interface Props {
  state: ReverseState
  candidates: WilayahLengkap[]
  onPick: (w: WilayahLengkap) => void
}

export function WilayahPinHint({ state, candidates, onPick }: Props) {
  if (state === 'idle' && candidates.length === 0) return null

  return (
    <div>
      {state === 'loading' && (
        <Group gap="xs">
          <Loader size="xs" />
          <Text size="xs" c="dimmed">
            Mendeteksi wilayah dari lokasi pin…
          </Text>
        </Group>
      )}
      {state === 'filled' && (
        <Text size="xs" c="dimmed">
          Wilayah terisi otomatis dari lokasi pin. Periksa kembali sebelum menyimpan.
        </Text>
      )}
      {state === 'notfound' && (
        <Text size="xs" c="orange">
          Wilayah tidak terdeteksi otomatis. Pilih wilayah secara manual.
        </Text>
      )}
      {state === 'error' && (
        <Text size="xs" c="red">
          Gagal mendeteksi wilayah. Pilih wilayah secara manual.
        </Text>
      )}
      {candidates.length > 0 && (
        <Stack gap={4} mt={6}>
          <Text size="xs" c="dimmed">
            Ada beberapa kemungkinan wilayah, pilih yang sesuai:
          </Text>
          {candidates.map((c) => (
            <Button
              key={c.kelurahan.id}
              size="xs"
              variant="light"
              justify="flex-start"
              onClick={() => onPick(c)}
            >
              {c.label}
            </Button>
          ))}
        </Stack>
      )}
    </div>
  )
}
