import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { audioProtocolHandler, phoneAudioRoute, serveAudioPath } from './protocol'

const KEY = 'a'.repeat(64)
const CLIP = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8])

async function setup() {
  const root = await mkdtemp(join(tmpdir(), 'allemni-protocol-'))
  const dir = join(root, 'audio')
  await mkdir(dir)
  await mkdir(join(root, 'secrets'))
  await writeFile(join(dir, `${KEY}.m4a`), CLIP)
  await writeFile(join(dir, 'x.m4a'), CLIP)
  await writeFile(join(root, 'secrets', 'anthropic.key'), 'sk-secret')
  return audioProtocolHandler({ clips: dir })
}

const get = (url: string, headers: Record<string, string> = {}) => new Request(url, { headers })

describe('audioProtocolHandler', () => {
  it('serves a cached clip as audio/mp4 with range support advertised', async () => {
    const handle = await setup()
    const res = await handle(get(`allemni-audio://clip/${KEY}.m4a`))
    expect(res.status).toBe(200)
    expect(res.headers.get('Content-Type')).toBe('audio/mp4')
    expect(res.headers.get('Accept-Ranges')).toBe('bytes')
    expect(res.headers.get('Content-Length')).toBe('8')
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(CLIP)
  })

  it.each([
    ['a path out of the directory', 'allemni-audio://clip/../secrets/anthropic.key'],
    ['an encoded path out of the directory', 'allemni-audio://clip/..%2Fsecrets%2Fanthropic.key'],
    ['a name that is not a key', 'allemni-audio://clip/x.m4a'],
    ['another extension', `allemni-audio://clip/${KEY}.key`],
    ['an uppercase key', `allemni-audio://clip/${KEY.toUpperCase()}.m4a`],
    ['a nested path', `allemni-audio://clip/sub/${KEY}.m4a`],
    ['another host', `allemni-audio://other/${KEY}.m4a`],
    ['a valid-looking missing key', `allemni-audio://clip/${'b'.repeat(64)}.m4a`],
  ])('404s %s', async (_, url) => {
    const handle = await setup()
    const res = await handle(get(url))
    expect(res.status).toBe(404)
    expect(await res.text()).not.toContain('sk-secret')
  })

  it('answers a byte range with 206', async () => {
    const handle = await setup()
    const res = await handle(get(`allemni-audio://clip/${KEY}.m4a`, { Range: 'bytes=0-1' }))
    expect(res.status).toBe(206)
    expect(res.headers.get('Content-Range')).toBe('bytes 0-1/8')
    expect(res.headers.get('Content-Length')).toBe('2')
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array([1, 2]))
  })

  it.each([
    ['an open-ended range', 'bytes=6-', 'bytes 6-7/8', [7, 8]],
    ['a suffix range', 'bytes=-3', 'bytes 5-7/8', [6, 7, 8]],
    ['an end past the file', 'bytes=4-100', 'bytes 4-7/8', [5, 6, 7, 8]],
  ])('answers %s', async (_, range, contentRange, bytes) => {
    const handle = await setup()
    const res = await handle(get(`allemni-audio://clip/${KEY}.m4a`, { Range: range }))
    expect(res.status).toBe(206)
    expect(res.headers.get('Content-Range')).toBe(contentRange)
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array(bytes))
  })

  it('answers an unsatisfiable range with 416', async () => {
    const handle = await setup()
    const res = await handle(get(`allemni-audio://clip/${KEY}.m4a`, { Range: 'bytes=8-9' }))
    expect(res.status).toBe(416)
    expect(res.headers.get('Content-Range')).toBe('bytes */8')
  })
})

const CV_SOURCE = '0b7c1f5e-2a39-4c55-9a51-3f7d1f2a9b10'

async function setupLibraryAudio(a: { audioId?: (id: number) => number | null } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'allemni-protocol-'))
  const cv = join(root, 'cv-corpus', 'tr')
  await mkdir(join(cv, 'clips'), { recursive: true })
  await writeFile(join(cv, 'clips', 'common_voice_tr_1.mp3'), CLIP)
  await writeFile(join(cv, 'validated.tsv'), 'path\tsentence\n')
  await writeFile(join(root, 'passwd'), 'root:secret')
  const fetched: number[] = []
  const handle = audioProtocolHandler({
    clips: join(root, 'audio'),
    tatoeba: {
      dir: join(root, 'audio', 'tatoeba'),
      fetchClip: async (id) => (fetched.push(id), (a.audioId ?? (() => 1))(id) === null ? null : CLIP),
    },
    commonVoice: async (id) => (id === CV_SOURCE ? cv : null),
  })
  return { root, handle, fetched }
}

describe('library audio', () => {
  it('fetches a Tatoeba clip on first play, caches it, and serves it as audio/mpeg', async () => {
    const { root, handle, fetched } = await setupLibraryAudio()
    const first = await handle(get('allemni-audio://tatoeba/1001.mp3'))
    expect(first.status).toBe(200)
    expect(first.headers.get('Content-Type')).toBe('audio/mpeg')
    expect(new Uint8Array(await first.arrayBuffer())).toEqual(CLIP)
    expect(await readFile(join(root, 'audio', 'tatoeba', '1001.mp3'))).toEqual(Buffer.from(CLIP))
    expect((await handle(get('allemni-audio://tatoeba/1001.mp3'))).status).toBe(200)
    expect(fetched).toEqual([1001])
  })

  it('404s a Tatoeba sentence without audio', async () => {
    const { root, handle } = await setupLibraryAudio({ audioId: () => null })
    expect((await handle(get('allemni-audio://tatoeba/1004.mp3'))).status).toBe(404)
    expect(existsSync(join(root, 'audio', 'tatoeba', '1004.mp3'))).toBe(false)
  })

  it('serves a Common Voice clip from the corpus folder itself', async () => {
    const { handle } = await setupLibraryAudio()
    const res = await handle(get(`allemni-audio://cv/${CV_SOURCE}/common_voice_tr_1.mp3`, { Range: 'bytes=0-1' }))
    expect(res.status).toBe(206)
    expect(res.headers.get('Content-Type')).toBe('audio/mpeg')
  })

  it.each([
    ['a traversal out of the corpus', `allemni-audio://cv/${CV_SOURCE}/../../etc/passwd`],
    ['an encoded traversal', `allemni-audio://cv/${CV_SOURCE}/..%2F..%2Fpasswd`],
    ['a file that is not a clip', `allemni-audio://cv/${CV_SOURCE}/validated.tsv`],
    ['a clip in a subfolder', `allemni-audio://cv/${CV_SOURCE}/clips/common_voice_tr_1.mp3`],
    ['an unknown source', 'allemni-audio://cv/0b7c1f5e-2a39-4c55-9a51-3f7d1f2a9b11/common_voice_tr_1.mp3'],
    ['a source id that is not a uuid', 'allemni-audio://cv/abc/common_voice_tr_1.mp3'],
    ['a Tatoeba id with letters', 'allemni-audio://tatoeba/12a.mp3'],
    ['a Tatoeba id that is too long', 'allemni-audio://tatoeba/12345678901.mp3'],
    ['a Tatoeba clip of another type', 'allemni-audio://tatoeba/1001.m4a'],
  ])('404s %s', async (_, url) => {
    const { handle, fetched } = await setupLibraryAudio()
    const res = await handle(get(url))
    expect(res.status).toBe(404)
    expect(await res.text()).not.toContain('secret')
    expect(fetched).toEqual([])
  })

  it('the phone route maps a bare name to a cached clip and passes library routes through', async () => {
    expect(phoneAudioRoute(`${KEY}.m4a`)).toBe(`clip/${KEY}.m4a`)
    expect(phoneAudioRoute('tatoeba/1001.mp3')).toBe('tatoeba/1001.mp3')
    // Without a Tatoeba cache configured, the route is not served.
    expect((await serveAudioPath({ clips: tmpdir() }, phoneAudioRoute('tatoeba/1001.mp3'), null)).status).toBe(404)
  })
})
