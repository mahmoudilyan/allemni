import type { SetupStepStatus } from '@allemni/db'

/** One step of a background job; `error` says why it failed or was skipped. Plan setup and plan drafts share it. */
export interface Step<Id extends string> {
  id: Id
  status: SetupStepStatus
  done?: number
  total?: number
  error?: string
}

/** Background jobs that run one at a time. */
export interface SerialQueue {
  /** Runs `job` after every job queued before it; asking for a key already queued joins that run. */
  run(key: string, job: () => Promise<void>): Promise<void>
  /** Aborted by `stop`: on quit, jobs start no further step. */
  stopped: AbortSignal
  stop(): void
}

export function createSerialQueue(o: { label?: string } = {}): SerialQueue {
  const queued = new Map<string, Promise<void>>()
  let chain = Promise.resolve()
  const stopping = new AbortController()
  return {
    run(key, job) {
      const waiting = queued.get(key)
      if (waiting) return waiting
      const next = chain.then(job).finally(() => queued.delete(key))
      queued.set(key, next)
      chain = next.catch((error: unknown) => console.error(`[${o.label ?? 'jobs'}] ${key} failed`, error))
      return next
    },
    stopped: stopping.signal,
    stop() {
      stopping.abort()
    },
  }
}

/** Progress is saved at most this often; status changes always are. */
export const PROGRESS_INTERVAL_MS = 250

export interface StepTools<Id extends string> {
  /** Reports progress on the running step, throttled; `total` may be left out while it is not known. */
  progress: (done: number, total?: number) => void
  /** A step's status as it is now. */
  status: (id: Id) => SetupStepStatus | undefined
}

/**
 * Runs the steps that are pending or running, in order. Each is saved as running first, then with its result;
 * a throw becomes `failed: 'failed'`. Stops when `signal` aborts, and with `haltOnFailure` after a failed step.
 */
export async function runSteps<Id extends string>(a: {
  steps: Step<Id>[]
  save: (steps: Step<Id>[]) => Promise<void>
  run: (id: Id, tools: StepTools<Id>) => Promise<Step<Id>>
  signal: AbortSignal
  clock: () => Date
  haltOnFailure?: boolean
  onError?: (id: Id, error: unknown) => void
}): Promise<Step<Id>[]> {
  let steps = a.steps
  const status = (id: Id) => steps.find((s) => s.id === id)?.status
  const set = async (step: Step<Id>) => {
    steps = steps.map((s) => (s.id === step.id ? step : s))
    await a.save(steps)
  }
  const progress = (id: Id) => {
    let last = -Infinity
    return (done: number, total?: number) => {
      const now = a.clock().getTime()
      if (now - last < PROGRESS_INTERVAL_MS) return
      last = now
      void set({ id, status: 'running', done, ...(total === undefined ? {} : { total }) }).catch(() => {})
    }
  }

  for (const { id } of a.steps) {
    if (a.signal.aborted) break
    if (status(id) !== 'pending' && status(id) !== 'running') continue
    await set({ id, status: 'running' })
    const result = await a.run(id, { progress: progress(id), status }).catch((error: unknown): Step<Id> => {
      a.onError?.(id, error)
      return { id, status: 'failed', error: 'failed' }
    })
    await set(result)
    if (a.haltOnFailure && result.status === 'failed') break
  }
  return steps
}
