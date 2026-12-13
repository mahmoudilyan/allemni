import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

export const AUDIO_SCHEME = 'allemni-audio'

/** The only file names the audio routes serve: a cache key from `audioKey`. */
export const AUDIO_NAME = /^[0-9a-f]{64}\.m4a$/
const TATOEBA_NAME = /^\d{1,10}\.mp3$/
const CV_NAME = /^[\w.-]+\.mp3$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

/** Where each route's files live. Library routes are off until main passes them. */
export interface AudioSources {
  /** Synthesized clips, `clip/<key>.m4a`. */
  clips: string
  /** `tatoeba/<sentenceId>.mp3`: cached in `dir` after `fetchClip` brings it from Tatoeba on first play; null = no audio. */
  tatoeba?: { dir: string; fetchClip: (sentenceId: number) => Promise<Uint8Array | null> }
  /** `cv/<sourceId>/<file>.mp3`: the Common Voice corpus folder of a ready source, or null. */
  commonVoice?: (sourceId: string) => Promise<string | null>
}

const notFound = () => new Response('Not found', { status: 404 })

/** Serves bytes, honouring a single `bytes=` range. */
function serveBytes(file: Uint8Array, type: string, range: string | null): Response {
  const size = file.byteLength
  // The video tutor reads a clip with fetch() to send it to Simli; the scheme is the app's own, so any origin may.
  const headers = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Access-Control-Allow-Origin': '*' }
  if (range === null) return new Response(file, { status: 200, headers: { ...headers, 'Content-Length': String(size) } })

  const span = parseRange(range, size)
  if (!span) return new Response(null, { status: 416, headers: { ...headers, 'Content-Range': `bytes */${size}` } })
  const [start, end] = span
  return new Response(file.subarray(start, end + 1), {
    status: 206,
    headers: { ...headers, 'Content-Length': String(end - start + 1), 'Content-Range': `bytes ${start}-${end}/${size}` },
  })
}

/** `bytes=a-b`, `bytes=a-` or `bytes=-n` as an inclusive span inside the file; null when unsatisfiable or malformed. */
function parseRange(header: string, size: number): [number, number] | null {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim())
  if (!match) return null
  const [, from = '', to = ''] = match
  if (from === '' && to === '') return null
  const start = from === '' ? Math.max(0, size - Number(to)) : Number(from)
  const end = from === '' || to === '' ? size - 1 : Math.min(Number(to), size - 1)
  return start <= end && start < size ? [start, end] : null
}

const read = (path: string): Promise<Uint8Array | null> => readFile(path).catch(() => null)

async function tatoebaClip(t: NonNullable<AudioSources['tatoeba']>, name: string): Promise<Uint8Array | null> {
  const cached = join(t.dir, name)
  const hit = await read(cached)
  if (hit) return hit
  const fetched = await t.fetchClip(Number.parseInt(name, 10)).catch(() => null)
  if (!fetched) return null
  await mkdir(t.dir, { recursive: true })
  const part = `${cached}.${randomUUID()}.part`
  await writeFile(part, fetched, { mode: 0o600 })
  await rename(part, cached)
  return fetched
}

/**
 * Serves `route` (`clip/<key>.m4a`, `tatoeba/<id>.mp3` or `cv/<sourceId>/<file>.mp3`). Every segment is checked
 * against its pattern here, so a traversal or an encoded slash never reaches the file system.
 */
export async function serveAudioPath(sources: AudioSources, route: string, range: string | null): Promise<Response> {
  const [kind, a = '', b, ...extra] = route.split('/')
  if (extra.length > 0) return notFound()
  let file: Uint8Array | null = null
  let type = 'audio/mpeg'
  if (kind === 'clip' && b === undefined && AUDIO_NAME.test(a)) {
    file = await read(join(sources.clips, a))
    type = 'audio/mp4'
  } else if (kind === 'tatoeba' && b === undefined && sources.tatoeba && TATOEBA_NAME.test(a)) {
    file = await tatoebaClip(sources.tatoeba, a)
  } else if (kind === 'cv' && b !== undefined && sources.commonVoice && UUID.test(a) && CV_NAME.test(b)) {
    const folder = await sources.commonVoice(a)
    file = folder === null ? null : await read(join(folder, 'clips', b))
  }
  return file ? serveBytes(file, type, range) : notFound()
}

/** The phone's `/audio/<rest>`: a bare name is a synthesized clip, anything else a library route. */
export const phoneAudioRoute = (rest: string): string => (rest.includes('/') ? rest : `clip/${rest}`)

/** Handler for `allemni-audio://clip/<key>.m4a`, `allemni-audio://tatoeba/<id>.mp3` and `allemni-audio://cv/<sourceId>/<file>.mp3`. */
export function audioProtocolHandler(sources: AudioSources): (req: Request) => Promise<Response> {
  return async (req) => {
    const url = new URL(req.url)
    if (url.protocol !== `${AUDIO_SCHEME}:`) return notFound()
    return serveAudioPath(sources, `${url.host}${url.pathname}`, req.headers.get('Range'))
  }
}

export const desktopAudioUrl = (key: string): string => `${AUDIO_SCHEME}://clip/${key}.m4a`
