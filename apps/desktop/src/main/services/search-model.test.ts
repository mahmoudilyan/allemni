import type { AppEvent } from '@allemni/contract'
import { SEARCH_MODEL_BYTES } from '@allemni/contract'
import { openDb } from '@allemni/db'
import { describe, expect, it } from 'vitest'
import type { DownloadResult, Embedder, EmbedStatus } from '../embed/embedder'
import { createContext } from './context'
import { searchModelApi } from './search-model'

/** An embedder whose download finishes when the test says so. */
function pendingEmbedder() {
  let status: EmbedStatus = 'not_downloaded'
  let finish: (r: DownloadResult) => void = () => {}
  const embedder: Embedder = {
    status: () => status,
    download(onProgress, signal) {
      status = 'downloading'
      onProgress(10, 100)
      return new Promise((resolve) => {
        finish = (r) => {
          status = r === 'ok' ? 'ready' : r === 'aborted' ? 'not_downloaded' : 'failed'
          resolve(r)
        }
        signal.addEventListener('abort', () => finish('aborted'))
      })
    },
    embed: async () => [],
    stop: async () => {},
  }
  return { embedder, finish: (r: DownloadResult) => finish(r) }
}

async function setup() {
  const { embedder, finish } = pendingEmbedder()
  const events: AppEvent[] = []
  const ctx = await createContext({ db: await openDb({}), embedder, emit: (e) => events.push(e) })
  let kicks = 0
  const api = searchModelApi({ ...ctx, indexer: { kick: () => void kicks++, stop: async () => {} } })
  return { api, events, finish, kicks: () => kicks }
}

describe('search model', { timeout: 30_000 }, () => {
  it('reports the status and the size before a download', async () => {
    const { api } = await setup()
    expect(await api.getSearchModelStatus()).toEqual({ status: 'not_downloaded', sizeBytes: SEARCH_MODEL_BYTES })
  })

  it('a finished download emits ok and starts indexing', async () => {
    const { api, events, finish, kicks } = await setup()
    expect((await api.downloadSearchModel()).status).toBe('downloading')
    expect((await api.downloadSearchModel()).status).toBe('downloading')
    finish('ok')
    await new Promise((r) => setTimeout(r, 0))
    expect(events.at(-1)).toEqual({ type: 'embed.download', done: 100, total: 100, status: 'ok' })
    expect(kicks()).toBe(1)
    expect((await api.getSearchModelStatus()).status).toBe('ready')
  })

  it('cancel goes back to not_downloaded without a failure event', async () => {
    const { api, events } = await setup()
    await api.downloadSearchModel()
    expect((await api.cancelSearchModelDownload()).status).toBe('not_downloaded')
    expect(events.filter((e) => e.type === 'embed.download' && e.status !== 'running')).toEqual([])
  })
})
