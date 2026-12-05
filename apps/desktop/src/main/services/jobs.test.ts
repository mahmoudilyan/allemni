import { describe, expect, it } from 'vitest'
import { createSerialQueue, runSteps, type Step } from './jobs'

type Id = 'a' | 'b' | 'c'

const pending = (...ids: Id[]): Step<Id>[] => ids.map((id) => ({ id, status: 'pending' }))

describe('createSerialQueue', () => {
  it('asking for a key already queued joins it', async () => {
    const queue = createSerialQueue()
    let runs = 0
    let release!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))
    const job = async () => {
      runs++
      await gate
    }
    const first = queue.run('k', job)
    const second = queue.run('k', job)
    expect(second).toBe(first)
    release()
    await Promise.all([first, second])
    expect(runs).toBe(1)
  })

  it('runs keys one at a time, in order', async () => {
    const queue = createSerialQueue()
    const log: string[] = []
    let release!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))
    const one = queue.run('one', async () => {
      log.push('one:start')
      await gate
      log.push('one:end')
    })
    const two = queue.run('two', async () => {
      log.push('two')
    })
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(log).toEqual(['one:start'])
    release()
    await Promise.all([one, two])
    expect(log).toEqual(['one:start', 'one:end', 'two'])
  })

  it('a failed job does not stop the next; stop aborts `stopped`', async () => {
    const queue = createSerialQueue()
    await expect(queue.run('bad', async () => Promise.reject(new Error('boom')))).rejects.toThrow('boom')
    let ran = false
    await queue.run('good', async () => {
      ran = true
    })
    expect(ran).toBe(true)
    expect(queue.stopped.aborted).toBe(false)
    queue.stop()
    expect(queue.stopped.aborted).toBe(true)
  })
})

describe('runSteps', () => {
  const clock = () => new Date('2026-11-15T09:00:00Z')

  it('saves each step running, then its result; done and skipped steps are left alone', async () => {
    const saved: Step<Id>[][] = []
    const steps: Step<Id>[] = [{ id: 'a', status: 'done' }, ...pending('b', 'c')]
    const out = await runSteps<Id>({
      steps,
      save: async (s) => {
        saved.push(s)
      },
      run: async (id) => ({ id, status: 'done', done: 1, total: 1 }),
      signal: new AbortController().signal,
      clock,
    })
    expect(saved.map((s) => s.map((x) => x.status).join(','))).toEqual(['done,running,pending', 'done,done,pending', 'done,done,running', 'done,done,done'])
    expect(out.at(-1)).toEqual({ id: 'c', status: 'done', done: 1, total: 1 })
  })

  it('turns a throw into failed, and goes on to the next step', async () => {
    const out = await runSteps<Id>({
      steps: pending('a', 'b'),
      save: async () => {},
      run: async (id) => {
        if (id === 'a') throw new Error('boom')
        return { id, status: 'done' }
      },
      signal: new AbortController().signal,
      clock,
    })
    expect(out).toEqual([{ id: 'a', status: 'failed', error: 'failed' }, { id: 'b', status: 'done' }])
  })

  it('with haltOnFailure, stops after a failed step', async () => {
    const ran: Id[] = []
    const out = await runSteps<Id>({
      steps: pending('a', 'b'),
      save: async () => {},
      run: async (id) => {
        ran.push(id)
        return { id, status: 'failed', error: 'budget' }
      },
      signal: new AbortController().signal,
      clock,
      haltOnFailure: true,
    })
    expect(ran).toEqual(['a'])
    expect(out.map((s) => s.status)).toEqual(['failed', 'pending'])
  })

  it('stops when the signal aborts', async () => {
    const ac = new AbortController()
    const ran: Id[] = []
    const out = await runSteps<Id>({
      steps: pending('a', 'b', 'c'),
      save: async () => {},
      run: async (id) => {
        ran.push(id)
        if (id === 'a') ac.abort()
        return { id, status: 'done' }
      },
      signal: ac.signal,
      clock,
    })
    expect(ran).toEqual(['a'])
    expect(out.map((s) => s.status)).toEqual(['done', 'pending', 'pending'])
  })

  it('throttles progress to one save per 250 ms', async () => {
    let now = 0
    const saved: Step<Id>[][] = []
    await runSteps<Id>({
      steps: pending('a'),
      save: async (s) => {
        saved.push(s)
      },
      run: async (id, { progress }) => {
        progress(1, 10)
        now += 100
        progress(2, 10)
        now += 200
        progress(3, 10)
        return { id, status: 'done' }
      },
      signal: new AbortController().signal,
      clock: () => new Date(now),
    })
    expect(saved.map((s) => s[0]?.done ?? null)).toEqual([null, 1, 3, null])
  })
})
