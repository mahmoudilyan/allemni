import { SEARCH_MODEL_BYTES, type SearchModelDTO, type AllemniApi } from '@allemni/contract'
import { MODEL } from '../embed/model'
import type { ServiceContext } from './context'

type SearchModelApi = Pick<AllemniApi, 'getSearchModelStatus' | 'downloadSearchModel' | 'cancelSearchModelDownload'>

/** Progress events are throttled to at most 4 per second. */
const PROGRESS_INTERVAL_MS = 250
const TOTAL_BYTES = MODEL.files.reduce((sum, f) => sum + f.bytes, 0)

interface Download {
  controller: AbortController
  finished: Promise<void>
}

export function searchModelApi(ctx: ServiceContext): SearchModelApi {
  let download: Download | null = null

  async function getSearchModelStatus(): Promise<SearchModelDTO> {
    return { status: ctx.embedder.status(), sizeBytes: SEARCH_MODEL_BYTES }
  }

  function startDownload(): Download {
    const controller = new AbortController()
    const progress = { done: 0, total: TOTAL_BYTES }
    let lastEmit = -Infinity
    const onProgress = (done: number, total: number) => {
      progress.done = done
      progress.total = total
      const now = ctx.clock().getTime()
      if (now - lastEmit < PROGRESS_INTERVAL_MS) return
      lastEmit = now
      ctx.emit({ type: 'embed.download', done, total, status: 'running' })
    }
    const finished = ctx.embedder.download(onProgress, controller.signal).then(
      (result) => {
        download = null
        // A cancel is the learner's own action; its answer is the cancel call's status, not a failure event.
        if (result === 'aborted') return
        const ok = result === 'ok'
        ctx.emit({ type: 'embed.download', done: ok ? progress.total : progress.done, total: progress.total, status: ok ? 'ok' : 'failed' })
        if (ok) ctx.indexer.kick()
      },
      (error: unknown) => {
        download = null
        console.warn('[library] search model download failed', error)
        ctx.emit({ type: 'embed.download', done: progress.done, total: progress.total, status: 'failed' })
      },
    )
    return { controller, finished }
  }

  return {
    getSearchModelStatus,

    async downloadSearchModel() {
      if (ctx.embedder.status() !== 'ready') download ??= startDownload()
      return getSearchModelStatus()
    },

    async cancelSearchModelDownload() {
      if (download) {
        const { controller, finished } = download
        controller.abort()
        await finished
      }
      return getSearchModelStatus()
    },
  }
}
