import { Pagination } from '@mantine/core'
import type { Outlet } from '@/types'

type PageData = {
    items: Outlet[]
    total: number
    total_pages: number
    page: number
    page_size: number
}

type Props = {
    title: string
    data: PageData
    isDimmed: boolean
    page: number
    onPageChange: (page: number) => void
    renderItem: (outlet: Outlet) => React.ReactNode
}

export function OutletSection({ title, data, isDimmed, page, onPageChange, renderItem }: Props) {
    const from = (data.page - 1) * data.page_size + 1
    const to = Math.min(data.page * data.page_size, data.total)

    return (
        <section className="space-y-3">
            <div className="flex items-center gap-2">
                <h2 className="text-lg font-semibold">{title}</h2>
                <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-600">
                    {data.total}
                </span>
            </div>

            <div
                className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 transition-opacity ${isDimmed ? 'opacity-60' : ''
                    }`}
            >
                {data.items.map(renderItem)}
            </div>

            {data.total_pages > 1 && (
                <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2">
                    <p className="text-xs text-gray-500">
                        Menampilkan {from}–{to} dari {data.total}
                    </p>
                    <Pagination
                        total={data.total_pages}
                        value={page}
                        onChange={onPageChange}
                        size="sm"
                        radius="md"
                    />
                </div>
            )}
        </section>
    )
}