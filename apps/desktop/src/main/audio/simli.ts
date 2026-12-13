import type { AvatarIceServerDTO } from '@allemni/contract'
import { z } from 'zod'
import { guardHost } from './elevenlabs'

export const SIMLI_HOST = 'api.simli.ai'
/** The renderer's side of a session: signalling over this websocket, media over WebRTC. */
export const SIMLI_WS_ORIGIN = `wss://${SIMLI_HOST}`
const TIMEOUT_MS = 15_000

/**
 * Billing runs while a session is connected, so the server ends one the renderer forgot: idle after two minutes,
 * and an hour at most. The renderer closes an idle session sooner itself.
 */
export const MAX_IDLE_S = 120
export const MAX_SESSION_S = 3600

export type SimliError = { error: 'no_key' | 'bad_key' | 'quota' | 'face' | 'offline' | 'failed' }

export interface Simli {
  /** A one-connection session token for `faceId`. */
  token(faceId: string): Promise<{ token: string } | SimliError>
  /** Simli's TURN and STUN servers. With `key`, checks that key instead of the stored one. */
  iceServers(key?: string): Promise<AvatarIceServerDTO[] | SimliError>
}

/** Without a key store (tests, the phone) every call is `no_key` and nothing is fetched. */
export const NO_SIMLI: Simli = {
  token: async () => ({ error: 'no_key' }),
  iceServers: async () => ({ error: 'no_key' }),
}

const Token = z.object({ session_token: z.string().min(1) })
const IceServers = z
  .array(
    z.object({
      urls: z.union([z.string(), z.array(z.string())]),
      username: z.string().optional(),
      credential: z.string().optional(),
    }),
  )
  .min(1)

/** Simli's refusals by status: docs.simli.com/api-reference/compose-session-token (checked 2026-12-13). */
async function errorFor(res: Response): Promise<SimliError> {
  const text = await res.text().catch(() => '')
  // 403 FACE_NOT_ALLOWED: a private face of another account; 410 LEGACY_FACE_RETIRED.
  if (res.status === 410 || text.includes('FACE_NOT_ALLOWED') || text.includes('INVALID_FACE')) return { error: 'face' }
  if (res.status === 401 || res.status === 403) return { error: 'bad_key' }
  if (res.status === 402 || /no minutes|out of minutes|balance/i.test(text)) return { error: 'quota' }
  return { error: 'failed' }
}

export function createSimli(a: { key: () => string | null; fetch: typeof globalThis.fetch }): Simli {
  const send = guardHost(a.fetch, SIMLI_HOST)

  async function call(path: string, init: RequestInit, key = a.key()): Promise<Response | SimliError> {
    if (key === null) return { error: 'no_key' }
    let res: Response
    try {
      res = await send(`https://${SIMLI_HOST}${path}`, {
        ...init,
        headers: { ...init.headers, 'content-type': 'application/json', 'x-simli-api-key': key },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
    } catch {
      return { error: 'offline' }
    }
    return res.ok ? res : errorFor(res)
  }

  return {
    async token(faceId) {
      const res = await call('/compose/token', {
        method: 'POST',
        body: JSON.stringify({ faceId, handleSilence: true, maxIdleTime: MAX_IDLE_S, maxSessionLength: MAX_SESSION_S }),
      })
      if (!(res instanceof Response)) return res
      const body = Token.safeParse(await res.json().catch(() => null))
      return body.success ? { token: body.data.session_token } : { error: 'failed' }
    },

    async iceServers(key) {
      const res = await call('/compose/ice', { method: 'GET' }, key)
      if (!(res instanceof Response)) return res
      const body = IceServers.safeParse(await res.json().catch(() => null))
      return body.success ? body.data : { error: 'failed' }
    },
  }
}
