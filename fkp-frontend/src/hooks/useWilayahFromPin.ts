import { useCallback, useEffect, useRef, useState } from 'react'
import { wilayahApi } from '@/api/wilayah'
import type { WilayahLengkap } from '@/types/wilayah'
import type { LatLng } from '@/components/ui/LocationPicker'

export type ReverseState = 'idle' | 'loading' | 'filled' | 'notfound' | 'error'

/** Deteksi wilayah dari titik peta (debounce + abaikan hasil usang). */
export function useWilayahFromPin(onApply: (w: WilayahLengkap) => void) {
  const [suggest, setSuggest] = useState<{ initial: WilayahLengkap; key: number } | null>(null)
  const [candidates, setCandidates] = useState<WilayahLengkap[]>([])
  const [state, setState] = useState<ReverseState>('idle')
  const seq = useRef(0)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const onApplyRef = useRef(onApply)

  useEffect(() => {
    onApplyRef.current = onApply
  })

  const cancel = useCallback(() => {
    seq.current += 1
    if (timer.current) clearTimeout(timer.current)
  }, [])

  const reset = useCallback(() => {
    cancel()
    setSuggest(null)
    setCandidates([])
    setState('idle')
  }, [cancel])

  // Isi picker: remount WilayahPicker lewat `suggest.key`, lalu beri tahu pemanggil.
  const apply = useCallback((w: WilayahLengkap) => {
    setSuggest((prev) => ({ initial: w, key: (prev?.key ?? 0) + 1 }))
    setCandidates([])
    setState('filled')
    onApplyRef.current(w)
  }, [])

  const resolve = useCallback(
    (pos: LatLng) => {
      cancel()
      const mySeq = seq.current
      setState('loading')
      setCandidates([])
      timer.current = setTimeout(async () => {
        try {
          const r = await wilayahApi.reverse(pos.lat, pos.lng)
          if (mySeq !== seq.current) return // hasil usang, abaikan
          if (r.status === 'matched' && r.candidates[0]) {
            apply(r.candidates[0])
          } else if (r.candidates.length > 0) {
            setCandidates(r.candidates)
            setState('idle')
          } else {
            setState('notfound')
          }
        } catch {
          if (mySeq === seq.current) setState('error')
        }
      }, 700)
    },
    [cancel, apply],
  )

  // Batalkan deteksi yang masih berjalan saat komponen dilepas.
  useEffect(() => cancel, [cancel])

  return { suggest, candidates, state, resolve, apply, reset }
}
