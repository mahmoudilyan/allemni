import type { AllemniApi } from '@allemni/contract'
import type { ServiceContext } from './context'

type AiSettingsApi = Pick<AllemniApi, 'getAiStatus' | 'configureAi' | 'testAi'>

/** The key goes into the runtime's secret store and never comes back: status carries only `hasKey`. */
export function aiSettingsApi(ctx: ServiceContext): AiSettingsApi {
  return {
    getAiStatus: () => ctx.ai.status(),
    configureAi: (i) => ctx.ai.configure(i),
    testAi: () => ctx.ai.test(),
  }
}
