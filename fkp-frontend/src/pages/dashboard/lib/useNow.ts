import { useEffect, useState } from 'react'

/** Waktu sekarang (ms) yang di-update berkala, supaya umur antrian tetap segar. */
export function useNow(intervalMs = 60_000): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(id)
  }, [intervalMs])
  return now
}
