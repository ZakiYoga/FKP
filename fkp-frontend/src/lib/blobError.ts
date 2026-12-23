// src/lib/blobError.ts
//
// responseType 'blob' membuat body error 400/403/500 ikut menjadi Blob, jadi getErrorMessage()
// tidak bisa membacanya langsung (pola sama dengan useExportFkpExcel).

import { getErrorMessage } from '@/lib/utils'

export async function messageFromBlobError(e: unknown): Promise<string> {
  const data = (e as { response?: { data?: unknown } }).response?.data
  if (data instanceof Blob) {
    try {
      const parsed = JSON.parse(await data.text()) as { detail?: unknown }
      if (typeof parsed.detail === 'string') return parsed.detail
    } catch {
      // body bukan JSON valid
    }
  }
  return getErrorMessage(e)
}
