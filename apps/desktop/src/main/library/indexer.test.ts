import type { AppEvent } from '@allemni/contract'
import { chunksMissingEmbedding, createSource, createUser, insertChunks, openDb, setSourceStatus, type Db, type LibraryKind } from '@allemni/db'
import { describe, expect, it } from 'vitest'
import { createEmbedder, type Embedder } from '../embed/embedder'
import { createIndexer } from './indexer'

const learner = { displayName: 'Mahmoud', uiLocale: 'en', explanationLocale: 'ar', timeZone: 'Europe/Istanbul' }

async function source(db: Db, userId: string, kind: LibraryKind, count: number) {
  const s = await createSource(db, { userId, goalId: null, kind, title: kind, language: 'tr' })
  await insertChunks(db, s.id, Array.from({ length: count }, (_, ord) => ({ ord, text: `cümle ${ord}`, norm: `cümle ${ord}`, meta: {} })))
  await setSourceStatus(db, s.id, { status: 'ready', items: count })
  return s
}

/** The fake embedder, counting calls and holding each one until the test releases it. */
function countingEmbedder(opts: { gate?: Promise<void> } = {}) {
  const inner = createEmbedder({ dir: '/nowhere', fake: true })
  const calls: number[] = []
  const embedder: Embedder = {
    ...inner,
    async embed(texts, kind) {
      calls.push(texts.length)
      await opts.gate
      return inner.embed(texts, kind)
    },
  }
  return { embedder, calls }
}

async function eventually(check: () => boolean | Promise<boolean>): Promise<void> {
  for (let i = 0; i < 200; i++) {
    if (await check()) return
    await new Promise((r) => setTimeout(r, 10))
  }
  throw new Error('condition never held')
}

async function setup() {
  const db = await openDb({})
  const user = await createUser(db, learner)
  return { db, userId: user.id }
}

// PGlite's WASM cold start alone can take ~5s under parallel workers.
describe('indexer', { timeout: 30_000 }, () => {
  it('embeds the learner materials 64 at a time and leaves the free corpora alone', async () => {
    const { db, userId } = await setup()
    const file = await source(db, userId, 'file', 100)
    const web = await source(db, userId, 'web', 20)
    const youtube = await source(db, userId, 'youtube', 10)
    await source(db, userId, 'tatoeba', 5)
    const { embedder, calls } = countingEmbedder()
    const events: AppEvent[] = []
    const indexer = createIndexer({ db, embedder, emit: (e) => events.push(e) })

    indexer.kick()
    const done = () => events.filter((e) => e.type === 'library.progress' && e.status === 'ok')
    await eventually(() => done().length === 3)
    await indexer.stop()

    expect(calls).toEqual([64, 64, 2])
    expect(await chunksMissingEmbedding(db, 10)).toEqual([])
    expect(done().map((e) => e.type === 'library.progress' && [e.sourceId, e.phase, e.done, e.total])).toEqual([
      [file.id, 'embed', 100, 100],
      [web.id, 'embed', 20, 20],
      [youtube.id, 'embed', 10, 10],
    ])
  })

  it('a second kick during a run does not start a second loop', async () => {
    const { db, userId } = await setup()
    await source(db, userId, 'file', 70)
    let release = () => {}
    const gate = new Promise<void>((r) => (release = r))
    const { embedder, calls } = countingEmbedder({ gate })
    const indexer = createIndexer({ db, embedder, emit: () => {} })

    indexer.kick()
    indexer.kick()
    await new Promise((r) => setTimeout(r, 50))
    expect(calls).toEqual([64])
    release()
    await eventually(async () => (await chunksMissingEmbedding(db, 1)).length === 0)
    await indexer.stop()
    expect(calls).toEqual([64, 6])
  })

  it('a kick that lands during a run picks up chunks added meanwhile', async () => {
    const { db, userId } = await setup()
    await source(db, userId, 'file', 3)
    let release = () => {}
    const gate = new Promise<void>((r) => (release = r))
    const { embedder } = countingEmbedder({ gate })
    const indexer = createIndexer({ db, embedder, emit: () => {} })

    indexer.kick()
    await new Promise((r) => setTimeout(r, 50))
    await source(db, userId, 'web', 2)
    indexer.kick()
    release()
    await eventually(async () => (await chunksMissingEmbedding(db, 1)).length === 0)
    await indexer.stop()
  })

  it('waits while the model is not downloaded', async () => {
    const { db, userId } = await setup()
    await source(db, userId, 'file', 3)
    const { embedder, calls } = countingEmbedder()
    const indexer = createIndexer({ db, embedder: { ...embedder, status: () => 'not_downloaded' }, emit: () => {} })
    indexer.kick()
    await indexer.stop()
    expect(calls).toEqual([])
    expect(await chunksMissingEmbedding(db, 10)).toHaveLength(3)
  })
})
