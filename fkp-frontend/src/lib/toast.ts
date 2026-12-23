import { notifications } from '@mantine/notifications'

type Opsi = { title?: string; autoClose?: number | false }

export const toast = {
  success: (message: string, opsi?: Opsi) => notifications.show({ message, color: 'green', ...opsi }),
  error: (message: string, opsi?: Opsi) => notifications.show({ message, color: 'red', ...opsi }),
  warning: (message: string, opsi?: Opsi) => notifications.show({ message, color: 'yellow', ...opsi }),
  info: (message: string, opsi?: Opsi) => notifications.show({ message, color: 'blue', ...opsi }),
}

