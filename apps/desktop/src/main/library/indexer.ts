import type { AppEvent } from '@allemni/contract'
import { chunksMissingEmbedding, type Db, setEmbeddings } from '@allemni/db'
import type { Embedder } from '../embed/embedder'

export interface Indexer {
  /** Starts embedding pending chunks if the model is ready; during a run it only asks for one more pass. */
  kick(): void
  /** Finishes the batch in flight and stops; later kicks do nothing. */
  stop(): Promise<void>
}

const BATCH = 64

/**
 * One loop at a time embeds chunks that have none yet, oldest source first.
 * Progress `done` counts what this run embedded for a source; a source is `ok` once none of its chunks are left.
 */
export function createIndexer(a: { db: Db; embedder: Embedder; emit: (e: AppEvent) => void }): Indexer {
  let running: Promise<void> | null = null
  let again = false
  let stopped = false

  async function run(): Promise<void> {
    const done = new Map<string, number>()
    let rows = await chunksMissingEmbedding(a.db, BATCH)
    while (rows.length > 0 && !stopped && a.embedder.status() === 'ready') {
      const batch = rows
      try {
        const vectors = await a.embedder.embed(batch.map((r) => r.text), 'passage')
        await setEmbeddings(a.db, batch.map((r, i) => ({ id: r.id, vector: Array.from(vectors[i] ?? []) })))
      } catch (error) {
        console.warn('[library] embedding failed', error)
        for (const sourceId of new Set(batch.map((r) => r.sourceId))) {
          const n = done.get(sourceId) ?? 0
          a.emit({ type: 'library.progress', sourceId, phase: 'embed', done: n, total: n, status: 'failed' })
        }
        return
      }
      rows = await chunksMissingEmbedding(a.db, BATCH)
      for (const r of batch) done.set(r.sourceId, (done.get(r.sourceId) ?? 0) + 1)
      for (const sourceId of new Set(batch.map((r) => r.sourceId))) {
        // Chunks come in source order, so the next page holds whatever this source has left, up to a page.
        const left = rows.filter((r) => r.sourceId === sourceId).length
        const n = done.get(sourceId) ?? 0
        a.emit({ type: 'library.progress', sourceId, phase: 'embed', done: n, total: n + left, status: left === 0 ? 'ok' : 'running' })
      }
      // Lets IPC and the UI breathe between batches.
      await new Promise((r) => setImmediate(r))
    }
  }

  function start(): void {
    again = false
    running = run()
      .catch((error: unknown) => console.warn('[library] indexing stopped', error))
      .finally(() => {
        running = null
        if (again && !stopped) start()
      })
  }

  return {
    kick() {
      if (stopped) return
      if (running) again = true
      else start()
    },
    async stop() {
      stopped = true
      while (running) await running
    },
  }
}
