import { ApiError, type AllemniApi } from '@allemni/contract'
import type { UpdateChecker } from '../update/checker'

type UpdateMethod = 'getUpdateStatus' | 'openUpdate' | 'dismissUpdate' | 'installUpdate' | 'restartToUpdate'

/** What the update methods need from main's checker. */
export type UpdateSource = Pick<UpdateChecker, 'status' | 'open' | 'dismiss' | 'install' | 'restart'>

const NONE = { available: false, version: null, install: { state: 'manual' } } as const
const noRelease = () => {
  throw new ApiError('not_found', 'No newer release')
}

/** Without main's checker (tests, a build that does not check) there is never a newer release. */
export const NO_UPDATES: UpdateSource = {
  status: () => NONE,
  open: async () => noRelease(),
  dismiss: () => NONE,
  install: () => noRelease(),
  restart: async () => {
    throw new ApiError('not_ready', 'No update downloaded')
  },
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
    async installUpdate() {
      return source.install()
    },
    async restartToUpdate() {
      await source.restart()
    },
  }
}
