import type { AllemniApi } from '@allemni/contract'
import { ApiProvider } from './ApiProvider'
import { Shell } from './Shell'
import { SurfaceContext, type Surface } from './useAppState'

export function App({ api, surface = 'desktop' }: { api: AllemniApi; surface?: Surface }) {
  return (
    <ApiProvider api={api}>
      <SurfaceContext.Provider value={surface}>
        <Shell />
      </SurfaceContext.Provider>
    </ApiProvider>
  )
}
