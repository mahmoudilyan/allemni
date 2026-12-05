import { ApiError, type AllemniApi } from '@allemni/contract'
import type { UpdateChecker } from '../update/checker'

type UpdateMethod = 'getUpdateStatus' | 'openUpdate' | 'dismissUpdate'

/** What the update methods need from main's checker. */
export type UpdateSource = Pick<UpdateChecker, 'status' | 'open' | 'dismiss'>

/** Without main's checker (tests, a build that does not check) there is never a newer release. */
export const NO_UPDATES: UpdateSource = {
  status: () => ({ available: false, version: null }),
  open: async () => {
    throw new ApiError('not_found', 'No newer release')
  },
  dismiss: () => ({ available: false, version: null }),
}

export function updateApi(source: UpdateSource = NO_UPDATES): Pick<AllemniApi, UpdateMethod> {
  return {
    async getUpdateStatus() {
      return source.status()
    },
    async openUpdate({ link }) {
      await source.open(link)
    },
    async dismissUpdate({ version }) {
      return source.dismiss(version)
    },
  }
}
