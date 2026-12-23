import { useEffect, useState } from 'react'
import { keepPreviousData, useQueries } from '@tanstack/react-query'
import { useDebouncedValue } from '@mantine/hooks'
import { outletsPageQueryOptions } from '@/hooks/useMasterData'
import { PAGE_SIZE, STATUS_SECTIONS } from '@/components/outlet/outlet.constants'

type Filters = {
    search: string
    statusFilter: string
    distFilter: string
    areaFilter: string
}

export function useOutletSections({ search, statusFilter, distFilter, areaFilter }: Filters) {
    const [pages, setPages] = useState<Record<string, number>>({})
    const [debouncedSearch] = useDebouncedValue(search, 400)

    const resetPages = () => setPages({})
    const setPage = (status: string, page: number) =>
        setPages((prev) => ({ ...prev, [status]: page }))

    const activeSections = STATUS_SECTIONS.filter((s) => !statusFilter || s.status === statusFilter)

    const sectionQueries = useQueries({
        queries: activeSections.map((s) => ({
            ...outletsPageQueryOptions({
                page: pages[s.status] ?? 1,
                page_size: PAGE_SIZE,
                status: s.status,
                search: debouncedSearch.trim() || undefined,
                distributor_id: distFilter || undefined,
                area_id: areaFilter || undefined,
            }),
            placeholderData: keepPreviousData,
        })),
    })

    const isLoading = sectionQueries.some((q) => q.isPending)

    const sections = activeSections.flatMap((s, i) => {
        const q = sectionQueries[i]
        return q.data && q.data.total > 0
            ? [{ ...s, data: q.data, isDimmed: q.isPlaceholderData }]
            : []
    })

    const visibleCount = sections.reduce((sum, s) => sum + s.data.total, 0)

    // Jika halaman sekarang kosong (mis. item terakhir dinonaktifkan), mundur ke halaman terakhir.
    useEffect(() => {
        sectionQueries.forEach((q, i) => {
            const d = q.data
            if (d && !q.isPlaceholderData && d.items.length === 0 && d.page > 1) {
                setPage(activeSections[i].status, Math.max(1, d.total_pages))
            }
        })
    }, [sectionQueries])

    return { sections, pages, setPage, resetPages, isLoading, visibleCount }
}