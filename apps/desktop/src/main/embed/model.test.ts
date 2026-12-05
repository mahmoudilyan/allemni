import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { downloadModel, type Model } from './model'

const sha = (s: string) => createHash('sha256').update(s).digest('hex')
const BODIES: Record<string, string> = { 'config.json': '{"a":1}', 'onnx/model_quantized.onnx': 'weights' }

const model: Model = {
  repo: 'test/model',
  revision: 'abc',
  dimensions: 384,
  files: Object.entries(BODIES).map(([path, body]) => ({ path, sha256: sha(body), bytes: body.length })),
}

function setup() {
  const root = mkdtempSync(join(tmpdir(), 'allemni-embed-'))
  return { root, dir: join(root, 'multilingual-e5-small') }
}

function fetchFrom(bodies: Record<string, string>, opts: { onRead?: () => void } = {}) {
  const urls: string[] = []
  const fetch = async (url: string) => {
    urls.push(url)
    const file = url.split('/resolve/abc/')[1] ?? ''
    const bytes = new TextEncoder().encode(bodies[file] ?? '')
    const body = new ReadableStream<Uint8Array>({
      pull(c) {
        opts.onRead?.()
        c.enqueue(bytes)
        c.close()
      },
    })
    return new Response(body, { status: 200 })
  }
  return { fetch, urls }
}

describe('downloadModel', () => {
  it('fetches every pinned file from the revision and reports progress', async () => {
    const { dir } = setup()
    const { fetch, urls } = fetchFrom(BODIES)
    const progress: number[] = []
    const result = await downloadModel({ dir, model, fetch, onProgress: (done) => progress.push(done), signal: new AbortController().signal })
    expect(result).toBe('ok')
    expect(urls).toEqual([
      'https://huggingface.co/test/model/resolve/abc/config.json',
      'https://huggingface.co/test/model/resolve/abc/onnx/model_quantized.onnx',
    ])
    expect(readFileSync(join(dir, 'onnx/model_quantized.onnx'), 'utf8')).toBe('weights')
    expect(progress.at(-1)).toBe(14)
  })

  it('a checksum mismatch leaves no model files behind', async () => {
    const { root, dir } = setup()
    const { fetch } = fetchFrom({ ...BODIES, 'onnx/model_quantized.onnx': 'tampered' })
    const result = await downloadModel({ dir, model, fetch, onProgress: () => {}, signal: new AbortController().signal })
    expect(result).toBe('checksum_mismatch')
    expect(existsSync(dir)).toBe(false)
    expect(readdirSync(root)).toEqual([])
  })

  it('a cancel leaves no .part files', async () => {
    const { root, dir } = setup()
    const controller = new AbortController()
    const { fetch } = fetchFrom(BODIES, { onRead: () => controller.abort() })
    const result = await downloadModel({ dir, model, fetch, onProgress: () => {}, signal: controller.signal })
    expect(result).toBe('aborted')
    expect(readdirSync(root)).toEqual([])
  })
})
