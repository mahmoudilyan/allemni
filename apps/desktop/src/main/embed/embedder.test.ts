import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createEmbedder, type WorkerPort, type WorkerReply, type WorkerRequest } from './embedder'

const dot = (a: Float32Array = new Float32Array(), b: Float32Array = new Float32Array()) => a.reduce((sum, x, i) => sum + x * (b[i] ?? 0), 0)

describe('fake embedder', () => {
  const embedder = createEmbedder({ dir: '/nowhere', fake: true })

  it('is ready without a model and gives 384-long unit vectors', async () => {
    expect(embedder.status()).toBe('ready')
    const [v] = await embedder.embed(['Evde kimse yok'], 'passage')
    expect(v).toHaveLength(384)
    expect(Math.sqrt(dot(v, v))).toBeCloseTo(1, 5)
  })

  it('puts texts that share word stems near each other', async () => {
    const [passage, ev, kedi] = await embedder.embed(['evde kimse yok', 'ev', 'kedi'], 'query')
    expect(dot(passage, ev)).toBeGreaterThan(dot(passage, kedi))
  })
})

/** A worker that answers with the length of each text it received, so the test sees prefixes and batching. */
function fakeWorker() {
  const batches: string[][] = []
  let spawned = 0
  let onMessage: (m: WorkerReply) => void = () => {}
  let onExit: (code: number) => void = () => {}
  const port: WorkerPort = {
    postMessage(m: WorkerRequest) {
      batches.push(m.texts)
      queueMicrotask(() => onMessage({ id: m.id, vectors: m.texts.map((t) => [t.length]) }))
    },
    on(event: 'message' | 'exit', listener: never) {
      if (event === 'message') onMessage = listener
      else onExit = listener
      return port
    },
    kill() {
      onExit(0)
      return true
    },
  }
  return {
    batches,
    spawned: () => spawned,
    spawn: () => {
      spawned++
      return port
    },
  }
}

function modelDir(): string {
  const dir = join(mkdtempSync(join(tmpdir(), 'allemni-embed-')), 'multilingual-e5-small')
  mkdirSync(join(dir, 'onnx'), { recursive: true })
  writeFileSync(join(dir, 'onnx/model_quantized.onnx'), 'weights')
  return dir
}

describe('worker embedder', () => {
  it('is not_downloaded until the model is on disk', () => {
    const worker = fakeWorker()
    const embedder = createEmbedder({ dir: join(tmpdir(), 'allemni-missing-model'), spawn: worker.spawn })
    expect(embedder.status()).toBe('not_downloaded')
  })

  it('sends e5 prefixes in batches of 16 to one worker and keeps the order', async () => {
    const worker = fakeWorker()
    const embedder = createEmbedder({ dir: modelDir(), spawn: worker.spawn })
    expect(embedder.status()).toBe('ready')
    const texts = Array.from({ length: 20 }, (_, i) => 'x'.repeat(i))
    const vectors = await embedder.embed(texts, 'passage')
    expect(worker.batches.map((b) => b.length)).toEqual([16, 4])
    expect(worker.batches[0]?.[1]).toBe('passage: x')
    expect(vectors.map((v) => v[0])).toEqual(texts.map((t) => `passage: ${t}`.length))
    await embedder.embed(['kahve'], 'query')
    expect(worker.batches.at(-1)).toEqual(['query: kahve'])
    expect(worker.spawned()).toBe(1)
    await embedder.stop()
  })

  it('a checksum mismatch marks the model failed', async () => {
    const dir = join(mkdtempSync(join(tmpdir(), 'allemni-embed-')), 'multilingual-e5-small')
    const fetch = async () => new Response('not the model', { status: 200 })
    const embedder = createEmbedder({ dir, fetch, spawn: fakeWorker().spawn })
    expect(await embedder.download(() => {}, new AbortController().signal)).toBe('checksum_mismatch')
    expect(embedder.status()).toBe('failed')
  })

  it('a cancelled download goes back to not_downloaded', async () => {
    const dir = join(mkdtempSync(join(tmpdir(), 'allemni-embed-')), 'multilingual-e5-small')
    const controller = new AbortController()
    controller.abort()
    const fetch = async () => new Response('partial', { status: 200 })
    const embedder = createEmbedder({ dir, fetch, spawn: fakeWorker().spawn })
    expect(await embedder.download(() => {}, controller.signal)).toBe('aborted')
    expect(embedder.status()).toBe('not_downloaded')
  })
})
