import api from '@/lib/axios'
import type {
  SampleInboxItem,
  SampleInboxParams,
  SampleStatusSummary,
} from '@/types'
import { Paginated } from '@/types/pagination'

// Buang param undefined / string kosong supaya tidak ikut terkirim sebagai query string.
function cleanParams(params: object): Record<string, string | number> {
  const out: Record<string, string | number> = {}
  for (const [key, value] of Object.entries(params)) {
    if (typeof value === 'number') out[key] = value
    else if (typeof value === 'string' && value !== '') out[key] = value
  }
  return out
}

// Endpoint list lintas FKP (sample_inbox_router.py, prefix /api/samples).
// Permission BE: sample.view_all (warehouse, qc, admin_ho; superadmin bypass).
// Aksi per-sample (receive, forward-to-qc, dst.) tetap lewat api/sample.ts yang sudah ada.
export const sampleInboxApi = {
  list: async (params: SampleInboxParams): Promise<Paginated<SampleInboxItem>> => {
    const res = await api.get<Paginated<SampleInboxItem>>('/samples', { params: cleanParams(params) })
    return res.data
  },

  summary: async (): Promise<SampleStatusSummary> => {
    const res = await api.get<SampleStatusSummary>('/samples/summary')
    return res.data
  },
}
