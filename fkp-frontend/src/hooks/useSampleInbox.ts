import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { sampleInboxApi } from '@/api/sampleInbox'
import type { SampleInboxParams } from '@/types'

// Semua key di bawah `all` supaya satu invalidateQueries({ queryKey: sampleInboxKeys.all })
// menutup list sekaligus summary.
export const sampleInboxKeys = {
  all: ['sample-inbox'] as const,
  list: (params: SampleInboxParams) => [...sampleInboxKeys.all, 'list', params] as const,
  summary: ['sample-inbox', 'summary'] as const,
}

export function useSampleInbox(params: SampleInboxParams, enabled = true) {
  return useQuery({
    queryKey: sampleInboxKeys.list(params),
    queryFn: () => sampleInboxApi.list(params),
    placeholderData: keepPreviousData,
    enabled,
  })
}

export function useSampleInboxSummary() {
  return useQuery({
    queryKey: sampleInboxKeys.summary,
    queryFn: () => sampleInboxApi.summary(),
  })
}
