import { useNavigate } from 'react-router-dom'
import { Calendar, Package, Building2, ArrowRight } from 'lucide-react'
import { StatusBadge } from '@/components/ui/Badge'
import { formatDate, formatRelative } from '@/lib/utils'
import type { FkpListItem } from '@/types'

interface FkpCardProps {
  fkp: FkpListItem
}

export function FkpCard({ fkp }: FkpCardProps) {
  const navigate = useNavigate()

  return (
    <div
      onClick={() => navigate(`/fkp/${fkp.id}`)}
      className="card p-5 h-full min-h-44 flex flex-col cursor-pointer hover:border-primary/90 hover:shadow-card-hover hover:-translate-y-0.5
             transition-all duration-200 group"
    >
      {/* Top row: nomor + prioritas */}
      <div className="flex items-start flex-col">
        <div>
          <p className="text-sm font-mono font-medium mb-1">{fkp.nomor_fkp}</p>
          {/* <PrioritasBadge prioritas={fkp.prioritas} /> */}
        </div>
        <StatusBadge classname='rounded-sm' status={fkp.status} />
      </div>

      {/* Jenis keluhan */}
      <h3 className="font-semibold text-sm leading-snug mb-1 line-clamp-2">
        {fkp.jenis_keluhan}
      </h3>

      {/* Meta info */}
      <div className="mt-3 h-fit space-y-1.5">
        {fkp.product_id && (
          <div className="flex items-center gap-1.5 text-xs text-gray-500">
            <Package className="w-3.5 h-3.5 shrink-0 text-gray-400" />
            <span className="truncate">Produk terlampir</span>
          </div>
        )}
        <div className="flex items-center gap-1.5 text-xs text-gray-500">
          <Building2 className="w-3.5 h-3.5 shrink-0 text-gray-400" />
          <span className="truncate font-mono text-gray-400">{fkp.distributor_id.slice(0, 8)}…</span>
        </div>
        {fkp.tanggal_pengajuan && (
          <div className="flex items-center gap-1.5 text-xs text-gray-500">
            <Calendar className="w-3.5 h-3.5 shrink-0 text-gray-400" />
            <span>Diajukan {formatDate(fkp.tanggal_pengajuan)}</span>
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="mt-auto border-gray-50 flex flex-col">
        <hr className='py-1'/>
        <div className="flex items-center justify-between">
          <p className="text-xs text-gray-400">{formatRelative(fkp.created_at)}</p>
          <ArrowRight className="w-4 h-4 text-gray-300 group-hover:text-brand-500 group-hover:translate-x-0.5 transition-all" />
        </div>
      </div>
    </div>
  )
}
