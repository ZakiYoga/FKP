import { createContext, useContext } from 'react'

/** true = halaman referensi (data contoh). Default: data asli. */
export const DashboardMockContext = createContext(false)
export const useDashboardMock = () => useContext(DashboardMockContext)
