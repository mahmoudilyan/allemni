import { mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import type { Runner } from '../proc'
import type { ElevenLabs } from './elevenlabs'
import type { GoogleError, GoogleTts } from './google'
import { audioKey, createTts, parseVoices, pickVoice, type TtsChoice, type Voice } from './tts'

const SAY_LIST = [
  'Alex                en_US    # Most people recognize me by my voice.',
  'Eddy (Turkish (Turkey)) tr_TR    # Merhaba, benim adım Eddy.',
  'Majed               ar_001   # مرحبًا! اسمي ماجد.',
  '',
  'Yelda               tr_TR    # Merhaba, benim adım Yelda.',
  'Yelda (Enhanced)    tr_TR    # Merhaba, benim adım Yelda.',
].join('\n')

function argAfter(args: string[], flag: string): string {
  const value = args[args.indexOf(flag) + 1]
  if (value === undefined) throw new Error(`no value after ${flag}`)
  return value
}

describe('parseVoices', () => {
  it('reads names with spaces and parentheses, skipping blank lines', () => {
    expect(parseVoices(SAY_LIST)).toEqual([
      { name: 'Alex', lang: 'en_US' },
      { name: 'Eddy (Turkish (Turkey))', lang: 'tr_TR' },
      { name: 'Majed', lang: 'ar_001' },
      { name: 'Yelda', lang: 'tr_TR' },
      { name: 'Yelda (Enhanced)', lang: 'tr_TR' },
    ])
  })
})

describe('pickVoice', () => {
  const voices = parseVoices(SAY_LIST)

  it('prefers an installed Yelda (Enhanced) over the basic Yelda', () => {
    expect(pickVoice('tr', voices)).toBe('Yelda (Enhanced)')
  })

  it('prefers Yelda (Premium) over Yelda (Enhanced)', () => {
    expect(pickVoice('tr', [...voices, { name: 'Yelda (Premium)', lang: 'tr_TR' }])).toBe('Yelda (Premium)')
  })

  it('prefers the basic Yelda over other voices', () => {
    expect(pickVoice('tr', voices.filter((v) => v.name !== 'Yelda (Enhanced)'))).toBe('Yelda')
  })

  it('falls back to an enhanced voice for the language', () => {
    expect(pickVoice('tr', voices.filter((v) => v.name !== 'Yelda'))).toBe('Yelda (Enhanced)')
  })

  it('falls back to the first voice for the language', () => {
    expect(pickVoice('tr', voices.filter((v) => !v.name.startsWith('Yelda')))).toBe('Eddy (Turkish (Turkey))')
  })

  it('is null without a voice for the language', () => {
    expect(pickVoice('tr', voices.filter((v) => v.lang !== 'tr_TR'))).toBeNull()
  })
})

describe('audioKey', () => {
  it('is the same for trimmed NFC and padded NFD text', () => {
    const nfc = 'Günaydın'.normalize('NFC')
    const nfd = ` ${'Günaydın'.normalize('NFD')}  \n`
    expect(nfd).not.toBe(nfc)
    expect(audioKey('Yelda', nfd)).toBe(audioKey('Yelda', nfc))
    expect(audioKey('Yelda', nfc)).toMatch(/^[0-9a-f]{64}$/)
  })

  it('differs per voice', () => {
    expect(audioKey('Yelda', 'Merhaba')).not.toBe(audioKey('Eddy (Turkish (Turkey))', 'Merhaba'))
  })
})

type Call = { cmd: string; args: string[]; text?: string }

/** Fake say/afconvert: records argv, captures the text file say was given, writes the output files. */
function fakeRunner(opts: { list?: string; sayCode?: number } = {}) {
  const calls: Call[] = []
  const runner: Runner = async (cmd, args) => {
    const call: Call = { cmd: basename(cmd), args }
    calls.push(call)
    await Promise.resolve()
    if (call.cmd === 'say' && args[1] === '?') return { stdout: opts.list ?? SAY_LIST, stderr: '', code: 0 }
    if (call.cmd === 'say') {
      call.text = await readFile(argAfter(args, '-f'), 'utf8')
      if (opts.sayCode) return { stdout: '', stderr: 'boom', code: opts.sayCode }
      await writeFile(argAfter(args, '-o'), 'aiff')
      return { stdout: '', stderr: '', code: 0 }
    }
    await writeFile(String(args.at(-1)), 'm4a')
    return { stdout: '', stderr: '', code: 0 }
  }
  return { runner, calls, speaks: () => calls.filter((c) => c.cmd === 'say' && c.args[1] !== '?') }
}

async function setup(opts: Parameters<typeof fakeRunner>[0] = {}, eleven?: ElevenLabs, google?: GoogleTts) {
  const root = await mkdtemp(join(tmpdir(), 'allemni-tts-'))
  const dir = join(root, 'audio')
  const tmpDir = join(root, 'tmp')
  const fake = fakeRunner(opts)
  return { ...fake, dir, tmpDir, tts: createTts({ runner: fake.runner, dir, tmpDir, eleven, google }) }
}

const ls = (dir: string) => readdir(dir).catch(() => [] as string[])

describe('createTts', () => {
  it('never puts the text in argv; say reads it from a file', async () => {
    const { tts, calls, speaks, dir } = await setup()
    const text = '-v Alex hi "quoted"\n$(rm -rf ~) مرحبا 🎧'
    const result = await tts.synthesize(text, 'tr')

    expect(result).toEqual({ key: audioKey('Yelda (Enhanced)', text) })
    for (const c of calls) for (const a of c.args) expect(a).not.toContain('Alex hi')
    const [say] = speaks()
    expect(say?.args.slice(0, 2)).toEqual(['-v', 'Yelda (Enhanced)'])
    expect(say?.text).toBe(text.trim())
    expect(await ls(dir)).toEqual([`${audioKey('Yelda (Enhanced)', text)}.m4a`])
  })

  it('converts the aiff to an m4a in the cache dir', async () => {
    const { tts, calls, dir } = await setup()
    const { key } = (await tts.synthesize('Merhaba', 'tr')) as { key: string }
    const afconvert = calls.find((c) => c.cmd === 'afconvert')
    expect(afconvert?.args.slice(0, 4)).toEqual(['-f', 'm4af', '-d', 'aac'])
    expect(afconvert?.args.at(-1)).toBe(join(dir, `${key}.m4a.part`))
    expect(await readFile(join(dir, `${key}.m4a`), 'utf8')).toBe('m4a')
  })

  it('serves the same text from the cache', async () => {
    const { tts, speaks } = await setup()
    const a = await tts.synthesize('Merhaba', 'tr')
    const b = await tts.synthesize(' Merhaba ', 'tr')
    expect(b).toEqual(a)
    expect(speaks()).toHaveLength(1)
  })

  it('shares one run between concurrent calls', async () => {
    const { tts, speaks } = await setup()
    const [a, b] = await Promise.all([tts.synthesize('Merhaba', 'tr'), tts.synthesize('Merhaba', 'tr')])
    expect(b).toEqual(a)
    expect(speaks()).toHaveLength(1)
  })

  it('lists voices once per process', async () => {
    const { tts, calls } = await setup()
    await tts.synthesize('bir', 'tr')
    await tts.synthesize('iki', 'tr')
    expect(await tts.voices()).toHaveLength(5)
    expect(calls.filter((c) => c.cmd === 'say' && c.args[1] === '?')).toHaveLength(1)
  })

  it('fails cleanly when say fails, leaving no files behind', async () => {
    const { tts, dir, tmpDir, calls } = await setup({ sayCode: 1 })
    expect(await tts.synthesize('Merhaba', 'tr')).toEqual({ error: 'failed' })
    expect(calls.some((c) => c.cmd === 'afconvert')).toBe(false)
    expect(await ls(dir)).toEqual([])
    expect(await ls(tmpDir)).toEqual([])
  })

  it('cleans up its temp files after success', async () => {
    const { tts, tmpDir } = await setup()
    await tts.synthesize('Merhaba', 'tr')
    expect(await ls(tmpDir)).toEqual([])
  })

  it('reports a missing voice without running say', async () => {
    const { tts, calls } = await setup({ list: SAY_LIST.split('\n').filter((l) => !l.includes('tr_TR')).join('\n') })
    expect(await tts.synthesize('Merhaba', 'tr')).toEqual({ error: 'voice_missing' })
    expect(calls).toEqual([{ cmd: 'say', args: ['-v', '?'] }])
  })

  it('treats a failed voice listing as no voices, and retries it next time', async () => {
    let fail = true
    const fake = fakeRunner()
    const runner: Runner = async (cmd, args, opts) => {
      if (fail) return { stdout: '', stderr: 'nope', code: 1 }
      return fake.runner(cmd, args, opts)
    }
    const root = await mkdtemp(join(tmpdir(), 'allemni-tts-'))
    const tts = createTts({ runner, dir: join(root, 'audio'), tmpDir: join(root, 'tmp') })
    expect(await tts.voices()).toEqual([] as Voice[])
    fail = false
    expect(await tts.voices()).toHaveLength(5)
  })
})

describe('createTts with ElevenLabs', () => {
  const ayse: TtsChoice = { provider: 'elevenlabs', voiceId: 'ayse', model: 'eleven_multilingual_v2' }
  const MP3 = new Uint8Array([0xff, 0xfb, 0x90, 0x00])

  function fakeEleven(result: () => Uint8Array | { error: 'quota' | 'offline' | 'bad_key' | 'no_key' | 'failed' } = () => MP3) {
    const tts = vi.fn<ElevenLabs['tts']>(async () => result())
    const eleven: ElevenLabs = { tts, stt: async () => 'x', voices: async () => [], usage: async () => ({ used: 0, limit: 1 }) }
    return { eleven, tts }
  }

  it('converts the mp3 into the cache under a provider, voice and model key', async () => {
    const { eleven, tts: elevenTts } = fakeEleven()
    const { tts, calls, speaks, dir } = await setup({}, eleven)
    const result = await tts.synthesize(' Merhaba ', 'tr', ayse)

    expect(result).toEqual({ key: audioKey('elevenlabs:ayse:eleven_multilingual_v2', 'Merhaba') })
    expect(elevenTts).toHaveBeenCalledWith('Merhaba', 'ayse', 'eleven_multilingual_v2')
    expect(speaks()).toHaveLength(0)
    const afconvert = calls.find((c) => c.cmd === 'afconvert')
    expect(afconvert?.args.slice(0, 4)).toEqual(['-f', 'm4af', '-d', 'aac'])
    expect(afconvert?.args.at(-2)).toMatch(/\.mp3$/)
    expect(await ls(dir)).toEqual([`${audioKey('elevenlabs:ayse:eleven_multilingual_v2', 'Merhaba')}.m4a`])
  })

  it('the same text twice costs one ElevenLabs call', async () => {
    const { eleven, tts: elevenTts } = fakeEleven()
    const { tts } = await setup({}, eleven)
    await tts.synthesize('Merhaba', 'tr', ayse)
    await Promise.all([tts.synthesize('Merhaba', 'tr', ayse), tts.synthesize('Merhaba', 'tr', ayse)])
    expect(elevenTts).toHaveBeenCalledTimes(1)
  })

  it('another voice or model is a new clip, never the cached one', async () => {
    const { eleven, tts: elevenTts } = fakeEleven()
    const { tts } = await setup({}, eleven)
    const a = await tts.synthesize('Merhaba', 'tr', ayse)
    const b = await tts.synthesize('Merhaba', 'tr', { ...ayse, voiceId: 'mehmet' })
    const c = await tts.synthesize('Merhaba', 'tr', { ...ayse, model: 'eleven_flash_v2_5' })
    expect(new Set([a, b, c].map((r) => ('key' in r ? r.key : null))).size).toBe(3)
    expect(elevenTts).toHaveBeenCalledTimes(3)
  })

  it.each(['quota', 'offline', 'bad_key', 'failed'] as const)('%s falls back to the Mac voice and says why', async (error) => {
    const { eleven } = fakeEleven(() => ({ error }))
    const { tts, speaks } = await setup({}, eleven)
    expect(await tts.synthesize('Merhaba', 'tr', ayse)).toEqual({
      key: audioKey('Yelda (Enhanced)', 'Merhaba'),
      fellBack: error,
      fellBackFrom: 'elevenlabs',
    })
    expect(speaks()).toHaveLength(1)
  })

  it('a missing key falls back as a key that is not accepted', async () => {
    const { eleven } = fakeEleven(() => ({ error: 'no_key' }))
    const { tts } = await setup({}, eleven)
    expect(await tts.synthesize('Merhaba', 'tr', ayse)).toMatchObject({ fellBack: 'bad_key' })
  })

  it('a failed clip is tried again next time', async () => {
    let fail = true
    const { eleven, tts: elevenTts } = fakeEleven(() => (fail ? { error: 'offline' } : MP3))
    const { tts } = await setup({}, eleven)
    await tts.synthesize('Merhaba', 'tr', ayse)
    fail = false
    expect(await tts.synthesize('Merhaba', 'tr', ayse)).toEqual({ key: audioKey('elevenlabs:ayse:eleven_multilingual_v2', 'Merhaba') })
    expect(elevenTts).toHaveBeenCalledTimes(2)
  })

  it('leaves no temp files behind', async () => {
    const { eleven } = fakeEleven()
    const { tts, tmpDir } = await setup({}, eleven)
    await tts.synthesize('Merhaba', 'tr', ayse)
    expect(await ls(tmpDir)).toEqual([])
  })
})

describe('createTts with Google', () => {
  const wavenetB: TtsChoice = { provider: 'google', voiceName: 'tr-TR-Wavenet-B', rate: 1 }
  const MP3 = new Uint8Array([0xff, 0xfb, 0x90, 0x00])

  function fakeGoogle(result: () => { mp3: Uint8Array; paced: boolean } | GoogleError = () => ({ mp3: MP3, paced: true })) {
    const tts = vi.fn<GoogleTts['tts']>(async () => result())
    const google: GoogleTts = { tts, voices: async () => [] }
    return { google, tts }
  }

  it('converts the mp3 into the cache under a provider, voice and rate key, and says it is paced', async () => {
    const { google, tts: googleTts } = fakeGoogle()
    const { tts, calls, speaks, dir } = await setup({}, undefined, google)
    const key = audioKey('google:tr-TR-Wavenet-B:1', 'Merhaba')
    expect(await tts.synthesize(' Merhaba ', 'tr', wavenetB)).toEqual({ key, paced: true })
    expect(googleTts).toHaveBeenCalledWith('Merhaba', 'tr-TR-Wavenet-B', 1)
    expect(speaks()).toHaveLength(0)
    expect(calls.find((c) => c.cmd === 'afconvert')?.args.at(-2)).toMatch(/\.mp3$/)
    expect(await ls(dir)).toEqual([`${key}.m4a`])
  })

  it('the same text twice costs one Google call; a new voice or a new rate is a new one', async () => {
    const { google, tts: googleTts } = fakeGoogle()
    const { tts } = await setup({}, undefined, google)
    const a = await tts.synthesize('Merhaba', 'tr', wavenetB)
    await Promise.all([tts.synthesize('Merhaba', 'tr', wavenetB), tts.synthesize('Merhaba', 'tr', wavenetB)])
    expect(googleTts).toHaveBeenCalledTimes(1)
    const b = await tts.synthesize('Merhaba', 'tr', { ...wavenetB, voiceName: 'tr-TR-Wavenet-A' })
    const c = await tts.synthesize('Merhaba', 'tr', { ...wavenetB, rate: 0.75 })
    expect(new Set([a, b, c].map((r) => ('key' in r ? r.key : null))).size).toBe(3)
    expect(googleTts).toHaveBeenCalledTimes(3)
    expect(googleTts).toHaveBeenLastCalledWith('Merhaba', 'tr-TR-Wavenet-B', 0.75)
  })

  it('a cached clip comes back paced like a fresh one', async () => {
    const { google } = fakeGoogle()
    const { tts } = await setup({}, undefined, google)
    const slower = { ...wavenetB, rate: 0.75 } as const
    const first = await tts.synthesize('Merhaba', 'tr', slower)
    expect(await tts.synthesize('Merhaba', 'tr', slower)).toEqual(first)
    expect(first).toMatchObject({ paced: true })
  })

  it.each([
    ['quota', 'quota'],
    ['offline', 'offline'],
    ['bad_key', 'bad_key'],
    ['no_key', 'bad_key'],
    ['api_disabled', 'bad_key'],
    ['failed', 'failed'],
  ] as const)('%s falls back to an unpaced Mac clip that says why and from whom', async (error, fellBack) => {
    const { google } = fakeGoogle(() => ({ error }))
    const { tts, speaks } = await setup({}, undefined, google)
    expect(await tts.synthesize('Merhaba', 'tr', { ...wavenetB, rate: 0.75 })).toEqual({
      key: audioKey('Yelda (Enhanced)', 'Merhaba'),
      fellBack,
      fellBackFrom: 'google',
    })
    expect(speaks()).toHaveLength(1)
  })

  it('with no Mac voice either, a Google failure is voice_missing, never a silent success', async () => {
    const { google } = fakeGoogle(() => ({ error: 'quota' }))
    const { tts } = await setup({ list: 'Alex                en_US    # Hi.' }, undefined, google)
    expect(await tts.synthesize('Merhaba', 'tr', wavenetB)).toEqual({ error: 'voice_missing' })
  })

  it('a failed clip is tried again next time', async () => {
    let fail = true
    const { google, tts: googleTts } = fakeGoogle(() => (fail ? { error: 'offline' } : { mp3: MP3, paced: true }))
    const { tts } = await setup({}, undefined, google)
    await tts.synthesize('Merhaba', 'tr', wavenetB)
    fail = false
    expect(await tts.synthesize('Merhaba', 'tr', wavenetB)).toEqual({ key: audioKey('google:tr-TR-Wavenet-B:1', 'Merhaba'), paced: true })
    expect(googleTts).toHaveBeenCalledTimes(2)
  })

  it('without a Google client every Google clip falls back as a key that is not accepted', async () => {
    const { tts } = await setup()
    expect(await tts.synthesize('Merhaba', 'tr', wavenetB)).toMatchObject({ fellBack: 'bad_key', fellBackFrom: 'google' })
  })
})
