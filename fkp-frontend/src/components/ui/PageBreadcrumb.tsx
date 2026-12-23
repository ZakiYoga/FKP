import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { Breadcrumbs, Menu } from '@mantine/core'
import { ChevronRight, Ellipsis, Home, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

export interface BreadcrumbItem {
  title: string
  /** Kosongkan untuk halaman aktif (item terakhir) atau grup tanpa halaman. */
  href?: string
  /** Icon lucide (opsional). */
  icon?: LucideIcon
}

interface PageBreadcrumbProps {
  items: BreadcrumbItem[]
  /** Tampilkan tombol home di awal. Default: true */
  showHome?: boolean
  /** Tujuan tombol home. Default: '/dashboard' */
  homeHref?: string
  /** Teks di samping icon home, mis. "Dashboard". Kosongkan = icon saja. */
  homeLabel?: string
  /** Jika jumlah item (termasuk home) melebihi nilai ini, item tengah diringkas jadi "...". Default: 3 */
  maxItems?: number
  className?: string
}

interface Entry {
  item: BreadcrumbItem
  isHome: boolean
  isLast: boolean
}

type Node =
  | { kind: 'item'; entry: Entry }
  | { kind: 'ellipsis'; hidden: BreadcrumbItem[] }

// ─── Style ────────────────────────────────────────────────────────────────────

const itemBase =
  'inline-flex min-w-0 items-center gap-1.5 rounded-md px-2 py-1 text-sm leading-none'

const linkStyle = cn(
  itemBase,
  'max-w-40 text-gray-500 dark:text-gray-400 no-underline transition-colors',
  'hover:text-primary-500 hover:bg-secondary-500',
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500',
)

const staticStyle = cn(itemBase, 'max-w-40 cursor-default text-gray-400 dark:text-gray-500')

const currentStyle = cn(
  itemBase,
  'max-w-64 sm:max-w-sm font-medium text-gray-900 dark:text-gray-100',
)

// ─── Logika ringkas ───────────────────────────────────────────────────────────

/**
 * Contoh (maxItems = 3):
 *   Home > FKP > Buat FKP                 -> tidak diringkas
 *   Home > FKP > Detail > Edit            -> Home > FKP > ... > Edit
 *   Home > A > B > C > D                  -> Home > A > ... > D
 * Item yang disembunyikan tetap bisa diakses lewat dropdown pada "...".
 */
function buildNodes(entries: Entry[], max: number): Node[] {
  if (entries.length <= Math.max(3, max)) {
    return entries.map((entry): Node => ({ kind: 'item', entry }))
  }

  const head = entries.slice(0, 2)
  const hidden = entries.slice(2, -1).map((e) => e.item)
  const last = entries[entries.length - 1]

  return [
    ...head.map((entry): Node => ({ kind: 'item', entry })),
    { kind: 'ellipsis', hidden },
    { kind: 'item', entry: last },
  ]
}

// ─── Komponen ─────────────────────────────────────────────────────────────────

export function PageBreadcrumb({
  items,
  showHome = true,
  homeHref = '/dashboard',
  homeLabel,
  maxItems = 3,
  className,
}: PageBreadcrumbProps) {
  const nodes = useMemo(() => {
    const all: BreadcrumbItem[] = showHome
      ? [{ title: homeLabel ?? '', href: homeHref, icon: Home }, ...items]
      : items

    const entries: Entry[] = all.map((item, i) => ({
      item,
      isHome: showHome && i === 0,
      isLast: i === all.length - 1,
    }))

    return buildNodes(entries, maxItems)
  }, [items, showHome, homeHref, homeLabel, maxItems])

  const children = nodes.map((node, index) => {
    // ── "..." + dropdown item tersembunyi ──
    if (node.kind === 'ellipsis') {
      return (
        <span key="ellipsis" className="inline-flex shrink-0">
          <Menu position="bottom-start" shadow="md" width={240} withinPortal>
            <Menu.Target>
              <button
                type="button"
                className={linkStyle}
                aria-label={`Tampilkan ${node.hidden.length} halaman tersembunyi`}
              >
                <Ellipsis size={16} aria-hidden="true" />
              </button>
            </Menu.Target>
            <Menu.Dropdown>
              {node.hidden.map((h, i) => {
                const Icon = h.icon
                const left = Icon ? <Icon size={14} aria-hidden="true" /> : undefined
                return h.href ? (
                  <Menu.Item key={i} component={Link} to={h.href} leftSection={left}>
                    {h.title}
                  </Menu.Item>
                ) : (
                  <Menu.Item key={i} disabled leftSection={left}>
                    {h.title}
                  </Menu.Item>
                )
              })}
            </Menu.Dropdown>
          </Menu>
        </span>
      )
    }

    // ── Item biasa ──
    const { item, isHome, isLast } = node.entry
    const Icon = item.icon

    const content = (
      <>
        {Icon && <Icon size={isHome ? 16 : 14} className="shrink-0" aria-hidden="true" />}
        {item.title && <span className="truncate">{item.title}</span>}
      </>
    )

    let element: React.ReactNode
    if (isLast) {
      element = (
        <span aria-current="page" className={currentStyle} title={item.title || undefined}>
          {content}
        </span>
      )
    } else if (item.href) {
      element = (
        <Link
          to={item.href}
          className={linkStyle}
          title={item.title || undefined}
          aria-label={isHome && !homeLabel ? 'Dashboard' : undefined}
        >
          {content}
        </Link>
      )
    } else {
      element = <span className={staticStyle}>{content}</span>
    }

    return (
      <span key={`${index}-${item.title}`} className="inline-flex min-w-0">
        {element}
      </span>
    )
  })

  return (
    <nav aria-label="Breadcrumb" className={cn('min-w-0 max-w-full', className)}>
      <Breadcrumbs
        separator={
          <ChevronRight size={14} className="text-gray-400" aria-hidden="true" />
        }
        separatorMargin={2}
        styles={{
          root: { flexWrap: 'nowrap', minWidth: 0 },
          separator: { flexShrink: 0 },
        }}
      >
        {children}
      </Breadcrumbs>
    </nav>
  )
}

export default PageBreadcrumb