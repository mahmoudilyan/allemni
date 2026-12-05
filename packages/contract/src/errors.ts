import type { AllemniApi } from './api'
import type { AllemniEvents } from './events'
import { METHODS } from './methods'

export type ApiErrorCode =
  | 'invalid_input'
  | 'not_found'
  | 'no_user'
  | 'already_onboarded'
  | 'unauthorized'
  /** A model, tool or source the call needs isn't installed or ready yet. */
  | 'not_ready'
  | 'internal'

export type Envelope<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: ApiErrorCode; message: string; issues?: string[] } }

export class ApiError extends Error {
  constructor(
    readonly code: ApiErrorCode,
    message: string,
    readonly issues?: string[],
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

export function unwrap<T>(envelope: Envelope<T>): T {
  if (envelope.ok) return envelope.data
  const { code, message, issues } = envelope.error
  throw new ApiError(code, message, issues)
}

export type AllemniBridge = {
  [M in keyof AllemniApi]: (input?: unknown) => Promise<Envelope<Awaited<ReturnType<AllemniApi[M]>>>>
} & AllemniEvents

/** What the renderer holds: the unwrapped methods plus the main-to-renderer event stream. */
export type AllemniClient = AllemniApi & AllemniEvents

export function apiFromBridge(bridge: AllemniBridge): AllemniClient {
  const api: Record<string, (input?: unknown) => Promise<unknown>> = {}
  for (const method of METHODS) {
    const call: (input?: unknown) => Promise<Envelope<unknown>> = bridge[method]
    api[method] = async (input?: unknown) => unwrap(await call(input))
  }
  return { ...(api as unknown as AllemniApi), onEvent: (listener) => bridge.onEvent(listener) }
}
