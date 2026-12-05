import { basename, dirname, sep } from 'node:path'
import { env, pipeline } from '@huggingface/transformers'
import type { WorkerReply, WorkerRequest } from './embedder'

export type Extract = (texts: string[]) => Promise<number[][]>

/** Loads the model from `dir` only; nothing is fetched at run time. Texts arrive already prefixed. */
export async function loadExtract(dir: string): Promise<Extract> {
  env.allowRemoteModels = false
  env.allowLocalModels = true
  env.localModelPath = dirname(dir) + sep
  const extractor = await pipeline('feature-extraction', basename(dir), { dtype: 'q8', device: 'cpu' })
  return async (texts) => (await extractor(texts, { pooling: 'mean', normalize: true })).tolist() as number[][]
}

// Entry of the utilityProcess main forks with the model folder as its only argument.
const parent = process.parentPort
const dir = process.argv[2]
if (parent && dir) {
  const ready = loadExtract(dir)
  parent.on('message', (e: { data: WorkerRequest }) => {
    const { id, texts } = e.data
    const reply = (m: WorkerReply) => parent.postMessage(m)
    ready
      .then((extract) => extract(texts))
      .then((vectors) => reply({ id, vectors }), (error: unknown) => reply({ id, error: String(error) }))
  })
}
