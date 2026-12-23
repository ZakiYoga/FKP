import { useCallback, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Bell, Check, CheckCheck, ExternalLink } from 'lucide-react'
import {
    Popover,
    ActionIcon,
    Indicator,
    Text,
    Group,
    Stack,
    Box,
    Badge,
    ScrollArea,
    Divider,
    Tabs,
    Center,
    UnstyledButton,
    Loader,
    Anchor,
} from '@mantine/core'
import {
    useNotifications,
    useUnreadCount,
    useMarkRead,
    useMarkAllRead,
} from '@/hooks/useNotifications'
import { formatRelative } from '@/lib/utils'
import clsx from 'clsx'

interface Notification {
    id: string
    fkp_id?: string | null
    nomor_fkp?: string | null
    fkp_status?: string | null
    judul: string
    pesan: string
    tipe: string
    is_read: boolean
    created_at: string
}

// Badge style per tipe
const TIPE_CONFIG: Record<string, { label: string; color: string }> = {
    need_action: { label: 'Perlu Aksi', color: 'yellow' },
    status_change: { label: 'Status', color: 'blue' },
    info: { label: 'Info', color: 'gray' },
}

function resolveTarget(notif: Notification): string | null {
    return notif.fkp_id ? `/fkp/${notif.fkp_id}` : null
}

// ─── Satu item notifikasi ─────────────────────────────────────────────────────
function NotificationItem({
    notification,
    onMarkRead,
    onClose,
    getUnreadIdsByFkp,
}: {
    notification: Notification
    onMarkRead: (ids: string[]) => void
    onClose: () => void
    getUnreadIdsByFkp: (fkpId: string) => string[]
}) {
    const { id, judul, pesan, nomor_fkp, tipe, is_read, created_at } = notification
    const target = resolveTarget(notification)
    const tipeConf = TIPE_CONFIG[tipe] ?? TIPE_CONFIG.info
    const navigate = useNavigate()
    const [hovered, setHovered] = useState(false)

    function handleClick() {
        if (target) {
            // Bulk mark semua notif FKP ini
            if (notification.fkp_id) {
                const unreadIds = getUnreadIdsByFkp(notification.fkp_id)
                if (unreadIds.length > 0) onMarkRead(unreadIds)
            } else if (!is_read) {
                onMarkRead([id])
            }
            onClose()
            navigate(target)
        }
    }

    return (
        <UnstyledButton
            component="div"
            role="button"
            onClick={handleClick}
            onMouseEnter={() => setHovered(true)}
            onMouseLeave={() => setHovered(false)}
            w="100%"
            className={clsx(
                'rounded-md transition-colors duration-150',
                !is_read
                    ? 'bg-blue-50 dark:bg-blue-950/40'
                    : hovered
                        ? 'bg-gray-50 dark:bg-gray-700/50'
                        : 'bg-transparent',
                target ? 'cursor-pointer' : 'cursor-default',
            )}
            p="xs"
        >
            <Group align="flex-start" gap="xs" wrap="nowrap">
                {/* Dot unread */}
                <Box
                    mt={6}
                    w={8}
                    h={8}
                    className={clsx(
                        'shrink-0 rounded-full',
                        !is_read ? 'bg-blue-500' : 'bg-transparent',
                    )}
                />

                {/* Konten */}
                <Box flex={1} className="min-w-0">
                    <Group justify="space-between" align="flex-start" mb={2} gap="xs" wrap="nowrap">
                        <Text
                            size="xs"
                            fw={!is_read ? 600 : 400}
                            truncate
                            className={clsx(
                                'flex-1',
                                !is_read
                                    ? 'text-gray-900 dark:text-gray-100'
                                    : 'text-gray-700 dark:text-gray-300',
                            )}
                        >
                            {judul}
                        </Text>
                        <Badge
                            size="xs"
                            color={tipeConf.color}
                            variant="light"
                            className="shrink-0"
                        >
                            {tipeConf.label}
                        </Badge>
                    </Group>

                    <Text
                        size="xs"
                        lineClamp={2}
                        lh={1.4}
                        className="text-gray-500 dark:text-gray-400"
                    >
                        {pesan}
                    </Text>

                    <Group justify="space-between" align="center" mt={4} gap="xs">
                        {nomor_fkp && (
                            <Badge size="xs" variant="light" color="blue" radius="sm">
                                {nomor_fkp}
                            </Badge>
                        )}
                        <Text
                            size="10px"
                            ml="auto"
                            className="text-gray-400 dark:text-gray-500"
                        >
                            {formatRelative(created_at)}
                        </Text>
                    </Group>
                </Box>

                {/* Tombol mark read — muncul saat hover */}
                {!is_read && (
                    <ActionIcon
                        onClick={(e) => { e.stopPropagation(); onMarkRead([id]) }}
                        size="sm"
                        variant="subtle"
                        color="blue"
                        title="Tandai sudah dibaca"
                        className={clsx(
                            'shrink-0 transition-opacity duration-150',
                            hovered ? 'opacity-100' : 'opacity-0',
                        )}
                    >
                        <Check size={12} />
                    </ActionIcon>
                )}
            </Group>
        </UnstyledButton>
    )
}

// ─── Daftar notifikasi ────────────────────────────────────────────────────────
function NotificationList({
    notifications,
    onMarkRead,
    onClose,
    emptyLabel,
    getUnreadIdsByFkp,
}: {
    notifications: Notification[]
    onMarkRead: (ids: string[]) => void  // ← ubah
    onClose: () => void
    emptyLabel: string
    getUnreadIdsByFkp: (fkpId: string) => string[]  // ← prop baru
}) {
    if (notifications.length === 0) {
        return (
            <Center py="xl" style={{ flexDirection: 'column', gap: 8 }}>
                <Bell size={32} color="var(--mantine-color-gray-4)" />
                <Text size="sm" c="dimmed">{emptyLabel}</Text>
            </Center>
        )
    }

    return (
        <ScrollArea
            h={300}              // ← gunakan h (fixed height), bukan mah
            scrollbarSize={6}
            type="auto"          // ← tambahin ini, biar scrollbar muncul saat hover
            offsetScrollbars     // ← biar scrollbar tidak overlap konten
        >
            <Stack gap={4} p={4} my={8}>
                {notifications.map((notif) => (
                    <NotificationItem
                        key={notif.id}
                        notification={notif}
                        onMarkRead={onMarkRead}
                        onClose={onClose}
                        getUnreadIdsByFkp={getUnreadIdsByFkp}
                    />
                ))}
            </Stack>
        </ScrollArea >
    )
}

// ─── Komponen utama ───────────────────────────────────────────────────────────
export function NotificationDropdown() {
    const navigate = useNavigate()
    const [open, setOpen] = useState(false)

    const { data: unreadData } = useUnreadCount()
    const unreadCount = unreadData?.unread_count ?? 0

    const { data: allData, isLoading } = useNotifications({ limit: 30 })
    const allNotifications: Notification[] = allData?.notifications ?? []
    const unreadNotifications = allNotifications.filter((n) => !n.is_read)

    const { mutate: markRead } = useMarkRead()
    const { mutate: markAllRead, isPending: isMarkingAll } = useMarkAllRead()

    function getUnreadIdsByFkp(fkpId: string): string[] {
        return allNotifications
            .filter((n) => n.fkp_id === fkpId && !n.is_read)
            .map((n) => n.id)
    }

    const handleClose = useCallback(() => setOpen(false), [])

    function handleLihatSemua() {
        setOpen(false)
        navigate('/notifications')
    }

    return (
        <Popover
            opened={open}
            onChange={setOpen}
            position="bottom-end"
            offset={8}
            shadow="lg"
            radius="md"
            width={360}
        >
            <Popover.Target>
                <Indicator
                    disabled={unreadCount === 0}
                    label={unreadCount > 99 ? '99+' : unreadCount}
                    size={16}
                    color="red"
                    processing={unreadCount > 0}
                >
                    <ActionIcon
                        variant="subtle"
                        color="gray"
                        size="lg"
                        radius="md"
                        aria-label="Buka notifikasi"
                        className="hover:bg-gray-100 dark:hover:bg-gray-700/50 transition-colors"
                        onClick={() => setOpen((v) => !v)}
                    >
                        <Bell size={18} />
                    </ActionIcon>
                </Indicator>
            </Popover.Target>

            <Popover.Dropdown
                p={0}
                mah={500}
                className="border border-gray-200 dark:border-gray-700/50"
            >
                {/* Header */}
                <Group justify="space-between" px="md" pt="sm" pb="xs">
                    <Text fw={600} size="sm">Notifikasi</Text>
                    <Group gap={4}>
                        {unreadCount > 0 && (
                            <UnstyledButton
                                onClick={() => markAllRead()}
                                disabled={isMarkingAll}
                                style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: 4,
                                    fontSize: '0.75rem',
                                    color: 'var(--mantine-color-blue-6)',
                                    padding: '4px 8px',
                                    borderRadius: 'var(--mantine-radius-sm)',
                                    opacity: isMarkingAll ? 0.5 : 1,
                                }}
                            >
                                <CheckCheck size={13} />
                                Baca semua
                            </UnstyledButton>
                        )}
                        <ActionIcon
                            variant="subtle"
                            color="gray"
                            size="sm"
                            onClick={handleLihatSemua}
                            title="Lihat semua notifikasi"
                        >
                            <ExternalLink size={13} />
                        </ActionIcon>
                    </Group>
                </Group>

                <Divider />

                {/* Tabs */}
                <Tabs defaultValue="unread" px="xs" pt="xs">
                    <Tabs.List grow>
                        <Tabs.Tab
                            value="unread"
                            rightSection={
                                unreadCount > 0 ? (
                                    <Badge size="xs" className='text-white bg-red-400' variant="filled">
                                        {unreadCount > 99 ? '99+' : unreadCount}
                                    </Badge>
                                ) : undefined
                            }
                        >
                            Belum Dibaca
                        </Tabs.Tab>
                        <Tabs.Tab value="all">Semua</Tabs.Tab>
                    </Tabs.List>

                    {isLoading ? (
                        <Center py="xl">
                            <Loader size="sm" />
                        </Center>
                    ) : (
                        <>
                            <Tabs.Panel value="unread">
                                <NotificationList
                                    notifications={unreadNotifications}
                                    onMarkRead={markRead}
                                    onClose={handleClose}
                                    emptyLabel="semua notifikasi sudah dibaca"
                                    getUnreadIdsByFkp={getUnreadIdsByFkp}
                                />
                            </Tabs.Panel>
                            <Tabs.Panel value="all">
                                <NotificationList
                                    notifications={allNotifications}
                                    onMarkRead={markRead}
                                    onClose={handleClose}
                                    emptyLabel="..."
                                    getUnreadIdsByFkp={getUnreadIdsByFkp}
                                />
                            </Tabs.Panel>
                        </>
                    )}
                </Tabs>

                {/* Footer */}
                <Divider />
                <Center py="xs">
                    <Anchor
                        size="xs"
                        onClick={handleLihatSemua}
                        style={{ cursor: 'pointer' }}
                    >
                        Lihat semua notifikasi →
                    </Anchor>
                </Center>
            </Popover.Dropdown>
        </Popover>
    )
}
