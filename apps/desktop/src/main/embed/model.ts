import { createHash } from 'node:crypto'
import { mkdir, open, rename, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'

export type DownloadResult = 'ok' | 'checksum_mismatch' | 'failed' | 'aborted'

interface ModelFile {
  path: string
  sha256: string
  bytes: number
}

/** Pinned to one revision; every hash was taken from that revision's files on 2026-11-12. */
export const MODEL = {
  repo: 'Xenova/multilingual-e5-small',
  revision: '761b726dd34fb83930e26aab4e9ac3899aa1fa78',
  dimensions: 384,
  files: [
    { path: 'config.json', sha256: 'cb99455288675345e1a4f411438d5d0adbba5fbd3a67ea4fb03c015433b996c1', bytes: 658 },
    { path: 'tokenizer.json', sha256: '0b44a9d7b51c3c62626640cda0e2c2f70fdacdc25bbbd68038369d14ebdf4c39', bytes: 17_082_730 },
    { path: 'tokenizer_config.json', sha256: 'a1d6bc8734a6f635dc158508bef000f8e2e5a759c7d92f984b2c86e5ff53425b', bytes: 443 },
    { path: 'special_tokens_map.json', sha256: 'd05497f1da52c5e09554c0cd874037a083e1dc1b9cfd48034d1c717f1afc07a7', bytes: 167 },
    { path: 'onnx/model_quantized.onnx', sha256: 'f80102d3f2a1229f387d3c81909990d8945513e347b0eab049f7de3c6f98c193', bytes: 118_308_185 },
  ] satisfies ModelFile[],
}

export type Model = typeof MODEL

export function modelUrl(model: Model, file: string): string {
  return `https://huggingface.co/${model.repo}/resolve/${model.revision}/${file}`
}

/** The last file in the list is written last, so its presence means the whole model is there. */
export function modelMarker(model: Model): string {
  const last = model.files.at(-1)
  if (!last) throw new Error('model has no files')
  return last.path
}

/**
 * Fetches every file into `<dir>.part` and moves that folder to `dir` only once all hashes match,
 * so a cancel or a bad file never leaves a half model where the worker would load it.
 */
export async function downloadModel(a: {
  dir: string
  model: Model
  fetch: (url: string, init: { signal: AbortSignal }) => Promise<Response>
  onProgress: (done: number, total: number) => void
  signal: AbortSignal
}): Promise<DownloadResult> {
  const staging = `${a.dir}.part`
  const total = a.model.files.reduce((sum, f) => sum + f.bytes, 0)
  let done = 0
  try {
    await rm(staging, { recursive: true, force: true })
    for (const file of a.model.files) {
      const target = join(staging, file.path)
      await mkdir(dirname(target), { recursive: true })
      const res = await a.fetch(modelUrl(a.model, file.path), { signal: a.signal })
      if (!res.ok || !res.body) return 'failed'
      const hash = createHash('sha256')
      const out = await open(target, 'w', 0o600)
      try {
        const reader = res.body.getReader()
        for (let r = await reader.read(); !r.done; r = await reader.read()) {
          if (a.signal.aborted) {
            await reader.cancel()
            return 'aborted'
          }
          hash.update(r.value)
          await out.write(r.value)
          done += r.value.length
          a.onProgress(done, total)
        }
      } finally {
        await out.close()
      }
      if (a.signal.aborted) return 'aborted'
      if (hash.digest('hex') !== file.sha256) return 'checksum_mismatch'
    }
    await rm(a.dir, { recursive: true, force: true })
    await rename(staging, a.dir)
    return 'ok'
  } catch {
    return a.signal.aborted ? 'aborted' : 'failed'
  } finally {
    await rm(staging, { recursive: true, force: true })
  }
}
