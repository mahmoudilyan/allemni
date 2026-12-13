import { ApiError, AVATAR_FACES, type AvatarFaceId, type AvatarSettingsDTO, DEFAULT_AVATAR_FACE, type AllemniApi } from '@allemni/contract'
import { updateUser, type UserRow } from '@allemni/db'
import type { SimliError } from '../audio/simli'
import type { ServiceContext } from './context'
import { requireUser } from './user'

type AvatarApi = Pick<AllemniApi, 'getAvatarSettings' | 'setAvatarSettings' | 'saveSimliKey' | 'clearSimliKey' | 'startAvatarSession'>

const keySaved = (ctx: ServiceContext) => ctx.secrets?.read('simli') != null

/** A face id from before a preset was dropped falls back to the default. */
function faceOf(user: Pick<UserRow, 'avatarFaceId'>): AvatarFaceId {
  return AVATAR_FACES.find((f) => f.id === user.avatarFaceId)?.id ?? DEFAULT_AVATAR_FACE
}

/** Simli's refusal as the error the renderer shows; the key and Simli's own text never cross IPC. */
function refusal(e: SimliError): ApiError {
  if (e.error === 'offline') return new ApiError('not_ready', 'offline', ['avatar: offline'])
  if (e.error === 'no_key') return new ApiError('not_ready', 'disabled', ['avatar: disabled'])
  if (e.error === 'failed') return new ApiError('internal', 'Simli could not start a session')
  return new ApiError('invalid_input', e.error, [`avatar: ${e.error}`])
}

/** The video tutor: a Simli key in `ctx.secrets`, the on switch and face on the user row, and one token per connection. */
export function avatarApi(ctx: ServiceContext): AvatarApi {
  async function getAvatarSettings(): Promise<AvatarSettingsDTO> {
    const user = await requireUser(ctx)
    const saved = keySaved(ctx)
    return { keySaved: saved, enabled: saved && user.avatarEnabled, faceId: faceOf(user) }
  }

  return {
    getAvatarSettings,

    async setAvatarSettings(i) {
      const user = await requireUser(ctx)
      if (i.enabled === true && !keySaved(ctx)) throw new ApiError('invalid_input', 'Save a Simli key first', ['key: required'])
      await updateUser(ctx.db, user.id, { avatarEnabled: i.enabled, avatarFaceId: i.faceId })
      return getAvatarSettings()
    },

    async saveSimliKey({ key }) {
      const user = await requireUser(ctx)
      if (!ctx.secrets) throw new ApiError('internal', 'Key storage is unavailable')
      // Listing ICE servers checks the key without opening a session, so it costs no minutes.
      const checked = await ctx.simli.iceServers(key)
      if ('error' in checked) {
        if (checked.error === 'offline') throw new ApiError('not_ready', 'offline', ['key: offline'])
        if (checked.error !== 'quota') throw new ApiError('invalid_input', 'bad_key', ['key: bad_key'])
      }
      try {
        ctx.secrets.save('simli', key)
      } catch (error) {
        throw new ApiError('internal', error instanceof Error ? error.message : 'The key could not be saved')
      }
      await updateUser(ctx.db, user.id, { avatarEnabled: true })
      return getAvatarSettings()
    },

    async clearSimliKey() {
      const user = await requireUser(ctx)
      ctx.secrets?.clear('simli')
      await updateUser(ctx.db, user.id, { avatarEnabled: false })
      return getAvatarSettings()
    },

    async startAvatarSession() {
      const settings = await getAvatarSettings()
      if (!settings.enabled) throw new ApiError('not_ready', 'disabled', ['avatar: disabled'])
      const [token, iceServers] = await Promise.all([ctx.simli.token(settings.faceId), ctx.simli.iceServers()])
      if ('error' in token) throw refusal(token)
      if ('error' in iceServers) throw refusal(iceServers)
      return { token: token.token, iceServers }
    },
  }
}
