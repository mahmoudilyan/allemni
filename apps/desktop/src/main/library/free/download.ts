import { spawn } from 'node:child_process'
import { open, readFile, rename, rm } from 'node:fs/promises'
import { basename, join } from 'node:path'
import type { Db } from '@allemni/db'

export type Fetch = (url: string, init: { signal: AbortSignal }) => Promise<Response>

/** Why an import stopped; stored as the source's `error`. */
export type FailureReason = 'cancelled' | 'network' | 'not_allowed' | 'bad_data'

export class ImportFailure extends Error {
  constructor(readonly reason: FailureReason, message: string = reason) {
    super(message)
  }
}

/** The hosts free sources come from (Global Constraints); anything else is refused before a request is made. */
const FREE_HOSTS = new Set(['downloads.tatoeba.org', 'tatoeba.org', 'raw.githubusercontent.com', 'kaikki.org'])

function assertAllowed(url: string): void {
  const parsed = URL.canParse(url) ? new URL(url) : null
  if (parsed?.protocol !== 'https:' || !FREE_HOSTS.has(parsed.hostname)) throw new ImportFailure('not_allowed', `refused ${url}`)
}

/** Anything that goes wrong while talking to the server is `network`; a cancel is always `cancelled`. */
function asFailure(error: unknown, signal: AbortSignal): ImportFailure {
  if (signal.aborted) return new ImportFailure('cancelled')
  return error instanceof ImportFailure ? error : new ImportFailure('network', error instanceof Error ? error.message : String(error))
}

/** Fetches an allowlisted URL; a redirect must land on an allowlisted host too. */
export async function openStream(fetch: Fetch, url: string, signal: AbortSignal): Promise<{ body: ReadableStream<Uint8Array>; total: number | null }> {
  assertAllowed(url)
  try {
    const res = await fetch(url, { signal })
    if (res.url) assertAllowed(res.url)
    if (!res.ok || !res.body) throw new ImportFailure('network', `${url} answered ${res.status}`)
    return { body: res.body, total: Number(res.headers.get('content-length')) || null }
  } catch (error) {
    throw asFailure(error, signal)
  }
}

/** Yields each chunk of `body`; a cancel stops a read that is waiting on the server. */
export async function* readBody(body: ReadableStream<Uint8Array>, signal: AbortSignal): AsyncGenerator<Uint8Array> {
  const reader = body.getReader()
  const stop = () => void reader.cancel().catch(() => {})
  signal.addEventListener('abort', stop)
  try {
    for (;;) {
      const r = await reader.read().catch((error: unknown) => Promise.reject(asFailure(error, signal)))
      if (signal.aborted) throw new ImportFailure('cancelled')
      if (r.done) return
      yield r.value
    }
  } finally {
    signal.removeEventListener('abort', stop)
    reader.releaseLock()
  }
}

/** Streams to `<file>.part` and renames when complete, so a cancelled or failed download leaves nothing. */
export async function downloadTo(
  fetch: Fetch,
  url: string,
  file: string,
  opts: { signal: AbortSignal; onProgress?: (done: number, total: number) => void; expectBytes?: number },
): Promise<void> {
  const { body, total } = await openStream(fetch, url, opts.signal)
  const part = `${file}.part`
  const out = await open(part, 'w', 0o600)
  try {
    let done = 0
    for await (const chunk of readBody(body, opts.signal)) {
      await out.write(chunk)
      done += chunk.byteLength
      opts.onProgress?.(done, total ?? opts.expectBytes ?? done)
    }
    await out.close()
    await rename(part, file)
  } catch (error) {
    await out.close().catch(() => {})
    await rm(part, { force: true })
    throw asFailure(error, opts.signal)
  }
}

/** UTF-8 lines of a byte stream, without their `\n` or `\r\n`. */
export async function* streamLines(chunks: AsyncIterable<Uint8Array>): AsyncGenerator<string> {
  const decoder = new TextDecoder()
  let rest = ''
  for await (const chunk of chunks) {
    const lines = (rest + decoder.decode(chunk, { stream: true })).split('\n')
    rest = lines.pop() ?? ''
    for (const line of lines) yield line.replace(/\r$/, '')
  }
  rest += decoder.decode()
  if (rest !== '') yield rest.replace(/\r$/, '')
}

/** Decompresses with macOS's own bzip2, without a shell. Stopping early kills the process. */
export async function* bz2Lines(file: string): AsyncGenerator<string> {
  const child = spawn('/usr/bin/bzip2', ['-dc', file], { shell: false, stdio: ['ignore', 'pipe', 'ignore'] })
  const exit = new Promise<number | null>((resolve) => {
    child.on('close', resolve)
    child.on('error', () => resolve(-1))
  })
  let finished = false
  try {
    yield* streamLines(child.stdout)
    finished = true
  } finally {
    if (!finished) child.kill()
  }
  if ((await exit) !== 0) throw new ImportFailure('bad_data', `bzip2 could not read ${basename(file)}`)
}

/**
 * Development and e2e (`ALLEMNI_FAKE_SOURCES=1`): answers every allowlisted URL with the fixture of the same
 * file name, so imports run end to end without the network. Missing fixtures are a 404.
 */
export function fixtureFetch(dir: string): Fetch {
  return async (url) => {
    const bytes = await readFile(join(dir, basename(new URL(url).pathname))).catch(() => null)
    if (!bytes) return new Response('Not found', { status: 404 })
    return new Response(bytes, { headers: { 'content-length': String(bytes.byteLength) } })
  }
}

/** What an importer gets: its own empty `workDir` (removed afterwards) and a progress callback. */
export interface ImportJob {
  db: Db
  sourceId: string
  fetch: Fetch
  signal: AbortSignal
  workDir: string
  progress: (phase: 'download' | 'parse', done: number, total: number) => void
}
