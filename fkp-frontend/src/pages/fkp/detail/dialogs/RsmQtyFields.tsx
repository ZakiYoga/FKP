import { Input } from '@/components/ui/Input'
import type { FkpDetail } from '@/types'
import { namaProdukItem, type Product, type QtyRsm } from '../fkpDetailRules'

export function RsmQtyFields({ fkp, products, value, onChange, disabled }: {
  fkp: FkpDetail
  products: Product[]
  value: Record<string, QtyRsm>
  onChange: (v: Record<string, QtyRsm>) => void
  disabled?: boolean
}) {
  const set = (id: string, patch: Partial<QtyRsm>) =>
    onChange({ ...value, [id]: { ...value[id], ...patch } })

  return (
    <div className="space-y-2">
      <p className="text-sm font-medium text-gray-700">Qty Disetujui per Item</p>
      <p className="text-xs text-gray-500">Isi 0 untuk menolak item.</p>
      {fkp.items.map((item) => (
        <div key={item.id} className="p-3 rounded-xl bg-gray-50 border border-gray-100 space-y-2">
          <p className="text-xs font-semibold text-gray-700">
            {namaProdukItem(products, item)}{' '}
            <span className="text-gray-400 font-normal">(Qty keluhan: {item.qty})</span>
          </p>
          <Input label="Qty Disetujui" type="number" required min={0} max={item.qty}
            disabled={disabled} value={value[item.id].qty}
            onChange={(e) => set(item.id, { qty: e.target.value })} />
          {value[item.id].qty === '0' && (
            <Input label="Alasan Penolakan" required disabled={disabled}
              value={value[item.id].alasan}
              onChange={(e) => set(item.id, { alasan: e.target.value })} />
          )}
        </div>
      ))}
    </div>
  )
}