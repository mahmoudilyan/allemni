import { MODEL_FOR } from './models'
import { LLM_ERROR_CODES, type ChatEvent, type ChatRequest, type JsonRequest, type LlmErrorCode, type LlmPort, type LlmResult, type Usage } from './port'

type FakeScript = {
  json?: (req: JsonRequest<unknown>) => unknown
  chat?: (req: ChatRequest) => string
  /** The URLs a `research` call with `web` "fetched"; defaults to none. */
  fetched?: (req: JsonRequest<unknown>) => string[]
  /** What a JSON call "cost"; defaults to 0. */
  costUsd?: (req: JsonRequest<unknown>) => number
}

export type FakeCall = ({ kind: 'json' } & JsonRequest<unknown>) | ({ kind: 'chat' } & ChatRequest)

function isErrorCode(v: unknown): v is LlmErrorCode {
  return typeof v === 'string' && (LLM_ERROR_CODES as readonly string[]).includes(v)
}

function usageFor(task: keyof typeof MODEL_FOR): Usage {
  return { inputTokens: 0, outputTokens: 0, costUsd: 0, model: MODEL_FOR[task] }
}

export class FakeLlm implements LlmPort {
  readonly calls: FakeCall[] = []

  constructor(private readonly script: FakeScript) {}

  async json<T>(req: JsonRequest<T>): Promise<LlmResult<T>> {
    this.calls.push({ kind: 'json', ...req })
    if (req.signal?.aborted) return { ok: false, error: 'aborted' }
    const out = this.script.json ? this.script.json(req) : 'not_configured'
    const usage = { ...usageFor(req.task), costUsd: this.script.costUsd?.(req) ?? 0 }
    if (isErrorCode(out)) return { ok: false, error: out, ...(this.script.costUsd ? { usage } : {}) }
    const parsed = req.schema.safeParse(out)
    if (!parsed.success) return { ok: false, error: 'invalid_output', detail: parsed.error.message, ...(this.script.costUsd ? { usage } : {}) }
    const web = req.task === 'research' && req.web !== undefined
    return { ok: true, value: parsed.data, usage, ...(web ? { fetched: this.script.fetched?.(req) ?? [] } : {}) }
  }

  async *chat(req: ChatRequest): AsyncIterable<ChatEvent> {
    this.calls.push({ kind: 'chat', ...req })
    const out = req.signal?.aborted ? 'aborted' : this.script.chat ? this.script.chat(req) : 'not_configured'
    if (isErrorCode(out)) {
      yield { type: 'done', result: { ok: false, error: out } }
      return
    }
    yield { type: 'delta', text: out }
    yield { type: 'done', result: { ok: true, value: out, usage: usageFor(req.task) } }
  }
}
