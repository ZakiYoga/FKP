import { useState } from 'react'
import { Button } from '@mantine/core'
import { Plus, Store } from 'lucide-react'
import { useDistributors } from '@/hooks/useMasterData'
import { useOutletSections } from '@/hooks/useOutletSections'
import { useOutletActions } from '@/hooks/useOutletActions'
import { useKodeRole } from '@/store/authStore'
import PageHeader from '@/components/ui/PageHeader'
import { PageLoader } from '@/components/ui/Spinner'
import { OutletFilterBar } from '@/components/outlet/OutletFilterBar'
import { OutletCard } from '@/components/outlet/OutletCard'
import { OutletSection } from '@/components/outlet/OutletSection'
import { OutletFormModal } from '@/components/outlet/OutletFormModal'
import { OutletActionDialog } from '@/components/outlet/OutletActionDialog'
import { CAN_MANAGE, CAN_APPROVE } from '@/components/outlet/outlet.constants'
import type { Outlet } from '@/types'

export function OutletPage() {
  const kodeRole = useKodeRole()
  const isAdmin = kodeRole === 'admin_ho' || kodeRole === 'superadmin'
  const canManage = CAN_MANAGE.includes(kodeRole)
  const canApprove = CAN_APPROVE.includes(kodeRole)

  const [search, setSearch] = useState('')
  const [areaFilter, setAreaFilter] = useState('')
  const [distFilter, setDistFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')

  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<Outlet | null>(null)

  const { data: distributors = [] } = useDistributors()
  const { sections, pages, setPage, resetPages, isLoading, visibleCount } =
    useOutletSections({ search, statusFilter, distFilter, areaFilter })
  const actions = useOutletActions()

  // Ganti area → distributor yang sedang dipilih bisa tidak relevan, jadi direset.
  const handleAreaChange = (v: string) => {
    setAreaFilter(v)
    setDistFilter('')
    resetPages()
  }

  const openCreate = () => { setEditing(null); setModalOpen(true) }
  const openEdit = (o: Outlet) => { setEditing(o); setModalOpen(true) }
  const closeModal = () => setModalOpen(false)

  const renderCard = (o: Outlet) => (
    <OutletCard
      key={o.id}
      outlet={o}
      distributorName={distributors.find((d) => d.id === o.distributor_id)?.nama_perusahaan}
      canManage={canManage}
      canApprove={canApprove}
      isAdmin={isAdmin}
      onEdit={openEdit}
      onAction={actions.request}
    />
  )

  return (
    <div className="space-y-6 animate-fade-in">
      <PageHeader
        title="Manajemen Outlet"
        description={`${visibleCount} outlet`}
        actions={
          canManage && (
            <Button onClick={openCreate} className="p-2 btn-primary">
              <Plus className="w-4 h-4" /> Tambah Outlet
            </Button>
          )
        }
      />

      <OutletFilterBar
        search={search}
        onSearchChange={(v) => { setSearch(v); resetPages() }}
        statusFilter={statusFilter}
        onStatusChange={(v) => { setStatusFilter(v); resetPages() }}
        areaFilter={areaFilter}
        onAreaChange={handleAreaChange}
        distFilter={distFilter}
        onDistChange={(v) => { setDistFilter(v); resetPages() }}
      />

      {isLoading ? (
        <PageLoader />
      ) : sections.length === 0 ? (
        <div className="card card-body text-center py-16">
          <Store className="w-12 h-12 text-gray-200 mx-auto mb-3" />
          <p className="text-gray-500">Tidak ada outlet ditemukan.</p>
        </div>
      ) : (
        <div className="space-y-10">
          {sections.map((s) => (
            <OutletSection
              key={s.status}
              title={s.title}
              data={s.data}
              isDimmed={s.isDimmed}
              page={pages[s.status] ?? 1}
              onPageChange={(p) => setPage(s.status, p)}
              renderItem={renderCard}
            />
          ))}
        </div>
      )}

      <OutletFormModal
        isOpen={modalOpen}
        onClose={closeModal}
        outlet={editing}
        defaultDistributorId={distFilter}
        canAssignPic={isAdmin}
      />

      <OutletActionDialog
        action={actions.pending}
        isPending={actions.isPending}
        onClose={actions.cancel}
        onConfirm={actions.confirm}
      />
    </div>
  )
}