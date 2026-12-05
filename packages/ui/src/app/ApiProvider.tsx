import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { AllemniApi } from '@allemni/contract'
import { createContext, useContext, useState, type ReactNode } from 'react'

const ApiContext = createContext<AllemniApi | null>(null)

export function ApiProvider({ api, children }: { api: AllemniApi; children: ReactNode }) {
  const [queryClient] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } } }),
  )
  return (
    <ApiContext.Provider value={api}>
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    </ApiContext.Provider>
  )
}

export function useApi(): AllemniApi {
  const api = useContext(ApiContext)
  if (!api) throw new Error('useApi must be used inside <ApiProvider>')
  return api
}
