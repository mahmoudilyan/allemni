import { readFile, writeFile } from 'node:fs/promises'
import { basename } from 'node:path'
import type { Runner } from '../proc'

const SAY_VOICES = 'Yelda               tr_TR    # Merhaba, benim adım Yelda.\n'

/**
 * Development and e2e only: stands in for say, afconvert and whisper-cli, so audio runs without
 * system voices or a speech model. Every clip sounds like `clip`, but carries its text in a trailing
 * MP4 `free` box (players skip it), so each text gets its own file and a mixed-up clip is detectable.
 * Every recording is heard as "Merhaba".
 */
export function fakeAudio(clip: string): { runner: Runner; exists: (path: string) => boolean } {
  const runner: Runner = async (cmd, args) => {
    const ok = (stdout = '') => ({ stdout, stderr: '', code: 0 })
    switch (basename(cmd)) {
      case 'say': {
        if (args.includes('?')) return ok(SAY_VOICES)
        // say -v <voice> -f <text file> -o <aiff>: the "recording" is the text itself.
        const text = valueOf(args, '-f')
        const out = valueOf(args, '-o')
        if (text === undefined || out === undefined) return { stdout: '', stderr: 'no text or output file', code: 1 }
        await writeFile(out, await readFile(text))
        return ok()
      }
      case 'afconvert': {
        const [input, out] = args.slice(-2)
        if (input === undefined || out === undefined) return { stdout: '', stderr: 'no input or output file', code: 1 }
        await writeFile(out, Buffer.concat([await readFile(clip), freeBox(await readFile(input))]))
        return ok()
      }
      case 'whisper-cli':
        return ok('Merhaba\n')
      default:
        return { stdout: '', stderr: `not faked: ${cmd}`, code: -1 }
    }
  }
  // whisper-cli and the model are "installed"; nothing else is looked up through this.
  return { runner, exists: () => true }
}

const valueOf = (args: string[], flag: string) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined)

/** An ISO BMFF `free` box: 4-byte big-endian size, the type, then bytes every player ignores. */
function freeBox(payload: Buffer): Buffer {
  const header = Buffer.alloc(8)
  header.writeUInt32BE(8 + payload.byteLength)
  header.write('free', 4, 'latin1')
  return Buffer.concat([header, payload])
}

/**
 * Development and e2e only: a stand-in for api.elevenlabs.io behind an injected fetch. Every key
 * works except one starting with "bad"; a clip's bytes are its voice and text. The text "quota", or
 * any clip under a key starting with "quota", answers like a used-up quota.
 */
export function fakeElevenLabsFetch(): typeof fetch {
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
  return async (input, init = {}) => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    const key = new Headers(init.headers).get('xi-api-key') ?? ''
    if (key.startsWith('bad')) return json({ detail: { status: 'invalid_api_key' } }, 401)
    switch (url.pathname) {
      case '/v1/user/subscription':
        return json({ character_count: 12_400, character_limit: 30_000 })
      case '/v1/shared-voices':
        return json({ voices: [{ voice_id: 'ayse', name: 'Ayşe', accent: 'istanbul' }, { voice_id: 'mehmet', name: 'Mehmet', accent: 'standard' }] })
      case '/v1/voices':
        return json({ voices: [] })
      case '/v1/speech-to-text':
        return json({ text: 'Merhaba' })
    }
    const voice = /^\/v1\/text-to-speech\/([^/]+)$/.exec(url.pathname)?.[1]
    if (voice === undefined) return json({}, 404)
    const { text } = JSON.parse(String(init.body)) as { text: string }
    if (text === 'quota' || key.startsWith('quota')) return json({ detail: { status: 'quota_exceeded' } }, 429)
    return new Response(Buffer.from(`elevenlabs:${voice}:${text}`))
  }
}

/**
 * Development and e2e only: a stand-in for texttospeech.googleapis.com behind an injected fetch. Every
 * `X-Goog-Api-Key` works except one starting with "bad"; a clip's bytes are its voice, rate and text.
 * The text "quota", or any clip under a key starting with "quota", answers like a used-up quota. A key
 * in the url is refused, so a regression to `?key=` fails the e2e.
 */
export function fakeGoogleTtsFetch(): typeof fetch {
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
  const error = (code: number, status: string, reason: string) =>
    json({ error: { code, status, message: status, details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason }] } }, code)
  return async (input, init = {}) => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    if (url.searchParams.has('key')) return error(400, 'INVALID_ARGUMENT', 'KEY_IN_URL')
    const key = new Headers(init.headers).get('x-goog-api-key') ?? ''
    if (key === '' || key.startsWith('bad')) return error(400, 'INVALID_ARGUMENT', 'API_KEY_INVALID')
    if (url.pathname === '/v1/voices') {
      return json({
        voices: [
          { languageCodes: ['tr-TR'], name: 'tr-TR-Wavenet-A', ssmlGender: 'FEMALE', naturalSampleRateHertz: 24000 },
          { languageCodes: ['tr-TR'], name: 'tr-TR-Wavenet-B', ssmlGender: 'MALE', naturalSampleRateHertz: 24000 },
        ],
      })
    }
    if (url.pathname !== '/v1/text:synthesize') return json({}, 404)
    const body = JSON.parse(String(init.body)) as { input: { text: string }; voice: { name: string }; audioConfig: { speakingRate?: number } }
    if (body.input.text === 'quota' || key.startsWith('quota')) return error(429, 'RESOURCE_EXHAUSTED', 'RATE_LIMIT_EXCEEDED')
    const clip = `google:${body.voice.name}:${body.audioConfig.speakingRate ?? 1}:${body.input.text}`
    return json({ audioContent: Buffer.from(clip).toString('base64') })
  }
}
