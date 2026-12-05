import { ApiError, INPUT_SCHEMAS, type AppEvent, type Envelope, type Method, type AllemniApi } from '@allemni/contract'

type Failure = Extract<Envelope<never>, { ok: false }>
type Scope = Extract<AppEvent, { type: 'data.changed' }>['scope']

const fail = (code: Failure['error']['code'], message: string, issues?: string[]): Failure => ({
  ok: false,
  error: issues ? { code, message, issues } : { code, message },
})

/** Zod-parses the input, runs the method and wraps the result. Shared by IPC and the phone server. */
export async function dispatch(api: AllemniApi, method: Method, input: unknown): Promise<Envelope<unknown>> {
  const parsed = INPUT_SCHEMAS[method].safeParse(input)
  if (!parsed.success) return fail('invalid_input', 'invalid input', parsed.error.issues.map((i) => i.path.join('.')))
  try {
    const run = api[method] as (input: unknown) => Promise<unknown>
    return { ok: true, data: await run.call(api, parsed.data) }
  } catch (error) {
    if (error instanceof ApiError) return fail(error.code, error.message, error.issues)
    console.error(`[api] ${method} failed`, error)
    return fail('internal', 'Something went wrong')
  }
}

/** What each surface refetches after another surface changed something. */
const CHANGES: Partial<Record<Method, Scope>> = {
  submitReview: 'session',
  completeNewNode: 'session',
  completeSession: 'progress',
  updateSettings: 'settings',
  setLocale: 'settings',
}

/** Emits `data.changed` after each successful write, whichever surface made it. */
export function withChangeEvents(api: AllemniApi, emit: (e: AppEvent) => void): AllemniApi {
  const wrapped: Record<string, unknown> = { ...api }
  for (const [method, scope] of Object.entries(CHANGES)) {
    const run = api[method as Method] as (input: unknown) => Promise<unknown>
    wrapped[method] = async (input: unknown) => {
      const result = await run.call(api, input)
      emit({ type: 'data.changed', scope })
      return result
    }
  }
  return wrapped as unknown as AllemniApi
}
