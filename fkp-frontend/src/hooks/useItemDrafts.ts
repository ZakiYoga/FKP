import { useCallback, useMemo, useRef, useState } from 'react'
import type { FileWithMeta } from '@/components/fkp/FkpItemFormModal'
import type { ItemFormData } from '@/schemas/itemFKPSchema'

export interface ItemDraft {
    values: ItemFormData
    files: FileWithMeta[]
    deletedIds: string[] // foto tersimpan yang ditandai hapus
}

/** Draft isi modal, disimpan di memori halaman. Key: 'add' | id item | tempId */
export function useItemDrafts() {
    const map = useRef(new Map<string, ItemDraft>())
    const [count, setCount] = useState(0)

    const get = useCallback((key: string) => map.current.get(key), [])
    const save = useCallback((key: string, draft: ItemDraft) => {
        map.current.set(key, draft)
        setCount(map.current.size)
    }, [])
    const remove = useCallback((key: string) => {
        map.current.delete(key)
        setCount(map.current.size)
    }, [])

    return useMemo(
        () => ({ get, save, remove, hasDraft: count > 0 }),
        [get, save, remove, count],
    )
}

export type ItemDrafts = ReturnType<typeof useItemDrafts>