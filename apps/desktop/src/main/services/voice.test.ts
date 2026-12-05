import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import type { AppEvent, OnboardingInput, StepDTO } from '@allemni/contract'
import { speakableText } from '@allemni/core'
import { createCardsForNode, getActiveGoal, getFirstUser, openDb, updateUser } from '@allemni/db'
import { describe, expect, it, vi } from 'vitest'
import type { SecretName, SecretStore } from '../ai/secrets'
import { DEFAULT_TTS_MODEL } from '../audio/elevenlabs'
import { createStt, type DownloadResult, type Stt } from '../audio/stt'
import { createTts } from '../audio/tts'
import type { Runner } from '../proc'
import { createContext, type ServiceContext, type Tts } from './context'
import { createApi } from './index'
import { learningApi } from './learning'
import { userApi } from './user'
import { voiceApi } from './voice'

const NOW = new Date('2026-11-11T09:00:00Z')
const ALPHABET = 'tr.a1.pronunciation.alphabet-letters'
const TURKISH = 'Yelda               tr_TR    # Merhaba, benim adım Yelda.'
const ENGLISH = 'Alex                en_US    # Most people recognize me by my voice.'

const onboarding: OnboardingInput = {
  displayName: 'Mahmoud',
  locale: 'en',
  timeZone: 'Europe/Istanbul',
  targetLevel: 'A2',
  deadline: null,
  minutesPerDay: 5,
}

/** Fake say/afconvert: lists `voices`, writes whatever output file it is asked for. */
function fakeAudioRunner(voices: string): Runner {
  return async (cmd, args) => {
    if (basename(cmd) === 'say' && args[1] === '?') return { stdout: `${voices}\n`, stderr: '', code: 0 }
    const out = basename(cmd) === 'say' ? args[args.indexOf('-o') + 1] : args.at(-1)
    if (out !== undefined) await writeFile(out, 'audio')
    return { stdout: '', stderr: '', code: 0 }
  }
}

async function setup(a: { voices?: string; stt?: Stt } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'allemni-voice-'))
  const tts = createTts({ runner: fakeAudioRunner(a.voices ?? TURKISH), dir: join(root, 'audio'), tmpDir: join(root, 'tmp') })
  const stt = a.stt ?? createStt({ runner: fakeAudioRunner(''), exists: () => false, modelDir: join(root, 'models'), tmpDir: join(root, 'tmp'), fetch })
  const events: AppEvent[] = []
  const ctx = await createContext({ db: await openDb({}), clock: () => NOW, tts, stt, emit: (e) => events.push(e) })
  await userApi(ctx).completeOnboarding(onboarding)
  return { ctx, events, api: voiceApi(ctx) }
}

/** An Stt whose download runs until the test settles it. */
function pendingDownloadStt() {
  let settle: (r: DownloadResult) => void = () => {}
  let signal: AbortSignal | undefined
  let progress: (done: number, total: number) => void = () => {}
  const downloadModel = vi.fn((onProgress: (done: number, total: number) => void, s: AbortSignal) => {
    progress = onProgress
    signal = s
    s.addEventListener('abort', () => settle('aborted'))
    return new Promise<DownloadResult>((resolve) => (settle = resolve))
  })
  const stt: Stt = {
    status: () => (downloadModel.mock.calls.length > 0 && !signal?.aborted ? 'downloading' : 'model_missing'),
    transcribe: async () => ({ error: 'not_ready' }),
    downloadModel,
  }
  return { stt, downloadModel, settle: (r: DownloadResult) => settle(r), progress: (d: number, t: number) => progress(d, t), signal: () => signal }
}

describe('voiceApi.speak', () => {
  it('returns a allemni-audio clip url for the synthesized text', async () => {
    const { api } = await setup()
    expect(await api.speak({ text: 'Merhaba', lang: 'tr' })).toEqual({ url: expect.stringMatching(/^allemni-audio:\/\/clip\/[0-9a-f]{64}\.m4a$/) })
  })

  it('reports a missing voice instead of failing', async () => {
    const { api } = await setup({ voices: ENGLISH })
    expect(await api.speak({ text: 'Merhaba', lang: 'tr' })).toEqual({ url: null, reason: 'voice_missing' })
  })

  it('hands the voice only the Turkish words', async () => {
    const synthesize = vi.fn<Tts['synthesize']>(async () => ({ key: 'k' }))
    const { ctx } = await setup()
    await voiceApi({ ...ctx, tts: { voices: async () => [], synthesize } }).speak({ text: 'kitap (كتاب)', lang: 'tr' })
    expect(synthesize.mock.calls.map(([text, lang]) => [text, lang])).toEqual([['kitap', 'tr']])
  })

  it('reports nothing to say when no words are left, without asking the voice', async () => {
    const synthesize = vi.fn<Tts['synthesize']>(async () => ({ key: 'k' }))
    const { ctx } = await setup()
    const api = voiceApi({ ...ctx, tts: { voices: async () => [], synthesize } })
    expect(await api.speak({ text: '-lar / -ler', lang: 'tr' })).toEqual({ url: null, reason: 'nothing_to_say' })
    expect(synthesize).not.toHaveBeenCalled()
  })

  it('uses the url the surface gives it', async () => {
    const { ctx } = await setup()
    const phone = voiceApi({ ...ctx, audioUrl: (key) => `/audio/${key}.m4a` })
    expect(await phone.speak({ text: 'Merhaba', lang: 'tr' })).toEqual({ url: expect.stringMatching(/^\/audio\/[0-9a-f]{64}\.m4a$/) })
  })
})

describe('voiceApi.speak with Google chosen', () => {
  async function chooseGoogle(ctx: ServiceContext, voiceRate: 0.75 | 1) {
    const user = await getFirstUser(ctx.db)
    if (!user) throw new Error('no user')
    await updateUser(ctx.db, user.id, { ttsProvider: 'google', googleVoice: 'tr-TR-Wavenet-B', voiceRate })
  }

  it('hands Google only the Turkish words, at the learner’s speed, and returns a paced clip', async () => {
    const synthesize = vi.fn<Tts['synthesize']>(async () => ({ key: 'k', paced: true }))
    const { ctx } = await setup()
    await chooseGoogle(ctx, 0.75)
    const api = voiceApi({ ...ctx, tts: { voices: async () => [], synthesize } })
    expect(await api.speak({ text: 'kitap (كتاب)', lang: 'tr' })).toEqual({ url: 'allemni-audio://clip/k.m4a', paced: true })
    expect(synthesize).toHaveBeenCalledWith('kitap', 'tr', { provider: 'google', voiceName: 'tr-TR-Wavenet-B', rate: 0.75 })
  })

  it('Google chosen with no voice saved still asks Google, with the default Turkish voice, so a failure shows the notice', async () => {
    const synthesize = vi.fn<Tts['synthesize']>(async () => ({ key: 'k', fellBack: 'quota', fellBackFrom: 'google' }))
    const { ctx } = await setup()
    const user = await getFirstUser(ctx.db)
    if (!user) throw new Error('no user')
    await updateUser(ctx.db, user.id, { ttsProvider: 'google', googleVoice: null, voiceRate: 1 })
    const api = voiceApi({ ...ctx, tts: { voices: async () => [], synthesize } })
    expect(await api.speak({ text: 'kitap', lang: 'tr' })).toMatchObject({ fellBack: 'quota', fellBackFrom: 'google' })
    expect(synthesize).toHaveBeenCalledWith('kitap', 'tr', { provider: 'google', voiceName: 'tr-TR-Wavenet-A', rate: 1 })
  })

  it('a Mac fallback clip is unpaced and says it stood in for Google', async () => {
    const synthesize = vi.fn<Tts['synthesize']>(async () => ({ key: 'k', fellBack: 'quota', fellBackFrom: 'google' }))
    const { ctx } = await setup()
    await chooseGoogle(ctx, 0.75)
    const api = voiceApi({ ...ctx, tts: { voices: async () => [], synthesize } })
    expect(await api.speak({ text: 'kitap', lang: 'tr' })).toEqual({ url: 'allemni-audio://clip/k.m4a', fellBack: 'quota', fellBackFrom: 'google' })
  })

  it('previewGoogleVoice uses the given voice at the learner’s speed', async () => {
    const synthesize = vi.fn<Tts['synthesize']>(async () => ({ key: 'k', paced: true }))
    const { ctx } = await setup()
    await chooseGoogle(ctx, 0.75)
    await voiceApi({ ...ctx, tts: { voices: async () => [], synthesize } }).previewGoogleVoice({ voiceName: 'tr-TR-Wavenet-A' })
    expect(synthesize).toHaveBeenCalledWith(expect.any(String), 'tr', { provider: 'google', voiceName: 'tr-TR-Wavenet-A', rate: 0.75 })
  })

  it('getVoiceStatus names the Google voice', async () => {
    const { ctx, api } = await setup({ voices: ENGLISH })
    await chooseGoogle(ctx, 1)
    expect((await api.getVoiceStatus()).tts).toEqual({ lang: 'tr', voice: 'tr-TR-Wavenet-B', provider: 'google' })
  })

})

describe('the plan’s Guru voice', () => {
  const WAVENET_B = { provider: 'google', voiceName: 'tr-TR-Wavenet-B', rate: 1 }
  const AYSE = { provider: 'elevenlabs', voiceId: 'ayse', model: DEFAULT_TTS_MODEL }

  /** A learner with Settings on ElevenLabs (Ayşe), the keys given, and a spy for every clip. */
  async function guruSetup(keys: { elevenlabs?: boolean; google?: boolean } = { elevenlabs: true, google: true }) {
    const stored = new Map<SecretName, string>([
      ...(keys.elevenlabs ? [['elevenlabs', 'sk'] as const] : []),
      ...(keys.google ? [['google', 'AIza'] as const] : []),
    ])
    const secrets: SecretStore = {
      save: (n, v) => void stored.set(n, v), read: (n) => stored.get(n) ?? null, clear: (n) => void stored.delete(n),
      state: (n) => (stored.has(n) ? 'stored' : 'missing'),
      saveApiKey: () => {}, readApiKey: () => null, clearApiKey: () => {},
    }
    const synthesize = vi.fn<Tts['synthesize']>(async () => ({ key: 'k' }))
    const ctx = await createContext({ db: await openDb({}), clock: () => NOW, tts: { voices: async () => [], synthesize }, secrets })
    const api = createApi(ctx)
    await api.completeOnboarding(onboarding)
    const user = await getFirstUser(ctx.db)
    if (!user) throw new Error('no user')
    await updateUser(ctx.db, user.id, { ttsProvider: 'elevenlabs', ttsVoiceId: 'ayse', voiceRate: 1 })
    const ahmet = (await api.listGurus()).find((g) => g.name === 'Ahmet')
    if (!ahmet) throw new Error('no Ahmet')
    return { ctx, api, synthesize, ahmet, userId: user.id }
  }

  const lastChoice = (synthesize: ReturnType<typeof vi.fn<Tts['synthesize']>>) => synthesize.mock.calls.at(-1)?.[2]

  it('Ahmet on Google Wavenet B plays Wavenet B even when Settings says ElevenLabs', async () => {
    const { api, synthesize, ahmet } = await guruSetup()
    await api.updateGuru({ id: ahmet.id, voice: { provider: 'google', voiceName: 'tr-TR-Wavenet-B' } })
    await api.speak({ text: 'kitap', lang: 'tr' })
    expect(lastChoice(synthesize)).toEqual(WAVENET_B)
    expect((await api.getVoiceStatus()).tts).toMatchObject({ provider: 'google', voice: 'tr-TR-Wavenet-B' })
  })

  it('without the Google key it plays the Settings voice, never the Mac', async () => {
    const { api, synthesize, ahmet } = await guruSetup({ elevenlabs: true })
    await api.updateGuru({ id: ahmet.id, voice: { provider: 'google', voiceName: 'tr-TR-Wavenet-B' } })
    await api.speak({ text: 'kitap', lang: 'tr' })
    expect(lastChoice(synthesize)).toEqual(AYSE)
    expect((await api.getVoiceStatus()).tts.provider).toBe('elevenlabs')
  })

  it('a Google voice in another language plays the Settings voice on a Turkish clip', async () => {
    const { api, synthesize, ahmet } = await guruSetup()
    await api.updateGuru({ id: ahmet.id, voice: { provider: 'google', voiceName: 'ar-XA-Wavenet-A' } })
    await api.speak({ text: 'kitap', lang: 'tr' })
    expect(lastChoice(synthesize)).toEqual(AYSE)
  })

  it('a Guru on the Mac voice plays the Mac even when Settings is Google', async () => {
    const { ctx, api, synthesize, ahmet, userId } = await guruSetup()
    await updateUser(ctx.db, userId, { ttsProvider: 'google', googleVoice: 'tr-TR-Wavenet-A' })
    await api.updateGuru({ id: ahmet.id, voice: { provider: 'mac' } })
    await api.speak({ text: 'kitap', lang: 'tr' })
    expect(lastChoice(synthesize)).toEqual({ provider: 'mac' })
    expect((await api.getVoiceStatus()).tts.provider).toBe('mac')
  })

  it('switching the active plan to one with another Guru changes the next clip; prefetch uses the same choice', async () => {
    const { ctx, api, synthesize, ahmet } = await guruSetup()
    await api.updateGuru({ id: ahmet.id, voice: { provider: 'google', voiceName: 'tr-TR-Wavenet-B' } })
    const first = await getActiveGoal(ctx.db, (await getFirstUser(ctx.db))?.id ?? '')
    const { plan: second } = await api.createPlan({ language: 'tr', explanationLocale: 'en', nativeLanguage: 'ar', targetLevel: 'B1', minutesPerDay: 20, start: { mode: 'new' }, materials: { native: false, clips: false } })
    const nermin = await api.createGuru({
      name: 'Nermin Teyze', face: 'N', color: 'a', role: 'Neighbour', personality: '', speaks: ['tr'], explainsIn: [],
      correction: 'gentle', skills: [{ id: 'cefr-method', kind: 'method' }], voice: { provider: 'mac' },
    })
    await api.setPlanGuru({ planId: second.id, guruId: nermin.id })
    await api.setActivePlan({ id: second.id })
    await api.speak({ text: 'kitap', lang: 'tr' })
    expect(lastChoice(synthesize)).toEqual({ provider: 'mac' })
    ctx.prefetch.add(['defter'], 'tr')
    await vi.waitFor(() => expect(synthesize.mock.calls.find(([t]) => t === 'defter')?.[2]).toEqual({ provider: 'mac' }))

    await api.setActivePlan({ id: first?.id ?? '' })
    await api.speak({ text: 'kitap', lang: 'tr' })
    expect(lastChoice(synthesize)).toEqual(WAVENET_B)
    ctx.prefetch.add(['kalem'], 'tr')
    await vi.waitFor(() => expect(synthesize.mock.calls.find(([t]) => t === 'kalem')?.[2]).toEqual(WAVENET_B))
  })

  it('previewGuruVoice with no Google key previews the Settings voice and says it stood in', async () => {
    const { api, synthesize } = await guruSetup({ elevenlabs: true })
    const clip = await api.previewGuruVoice({ voice: { provider: 'google', voiceName: 'tr-TR-Wavenet-A' }, lang: 'tr' })
    expect(synthesize).toHaveBeenLastCalledWith('Merhaba, nasılsın? Bugün hava çok güzel.', 'tr', AYSE)
    expect(clip).toEqual({ url: 'allemni-audio://clip/k.m4a', fellBack: 'bad_key', fellBackFrom: 'google' })
  })

  it('previewGuruVoice with the key uses the given voice, in a line of the clip’s language', async () => {
    const { api, synthesize } = await guruSetup()
    const clip = await api.previewGuruVoice({ voice: { provider: 'google', voiceName: 'en-US-Wavenet-A' }, lang: 'en' })
    expect(synthesize).toHaveBeenLastCalledWith(expect.stringMatching(/^Hello/), 'en', { provider: 'google', voiceName: 'en-US-Wavenet-A', rate: 1 })
    expect(clip).toEqual({ url: 'allemni-audio://clip/k.m4a' })
  })
})

describe('voiceApi.transcribe', () => {
  it('reports not_ready when whisper is not set up', async () => {
    const { api } = await setup()
    expect(await api.transcribe({ audio: new Uint8Array(44) })).toEqual({ text: null, reason: 'not_ready' })
  })

  it('defaults to the graph target language', async () => {
    const transcribe = vi.fn(async () => ({ text: 'merhaba' }))
    const { api } = await setup({ stt: { status: () => 'ready', transcribe, downloadModel: async () => 'failed' } })
    expect(await api.transcribe({ audio: new Uint8Array(44) })).toEqual({ text: 'merhaba', provider: 'whisper' })
    expect(transcribe).toHaveBeenCalledWith(expect.any(Uint8Array), 'tr')
  })
})

describe('voiceApi.getVoiceStatus', () => {
  it('reports the picked voice, stt state and the learner settings', async () => {
    const { api } = await setup()
    expect(await api.getVoiceStatus()).toEqual({
      tts: { lang: 'tr', voice: 'Yelda', provider: 'mac' },
      stt: 'not_installed',
      sttReady: false,
      download: null,
      autoplay: true,
      rate: 1,
    })
  })

  it('reports no voice when none speaks the target language', async () => {
    const { api } = await setup({ voices: ENGLISH })
    expect((await api.getVoiceStatus()).tts).toEqual({ lang: 'tr', voice: null, provider: 'mac' })
  })
})

describe('voiceApi.downloadSttModel', () => {
  it('starts one download; a second call while it runs starts nothing', async () => {
    const fake = pendingDownloadStt()
    const { api } = await setup({ stt: fake.stt })
    const first = await api.downloadSttModel()
    const second = await api.downloadSttModel()
    expect(fake.downloadModel).toHaveBeenCalledTimes(1)
    expect(first).toMatchObject({ stt: 'downloading', download: { done: 0 } })
    expect(second).toMatchObject({ stt: 'downloading', download: { done: 0 } })
    fake.settle('ok')
  })

  it('emits progress and a final ok, then clears the download', async () => {
    const fake = pendingDownloadStt()
    const { api, events } = await setup({ stt: fake.stt })
    await api.downloadSttModel()
    fake.progress(10, 100)
    fake.settle('ok')
    await vi.waitFor(() => expect(events.at(-1)).toEqual({ type: 'stt.download', done: 100, total: 100, status: 'ok' }))
    expect(events[0]).toEqual({ type: 'stt.download', done: 10, total: 100, status: 'running' })
    expect((await api.getVoiceStatus()).download).toBeNull()
  })

  it('emits at most one running event per throttle window', async () => {
    const fake = pendingDownloadStt()
    const { api, events } = await setup({ stt: fake.stt })
    await api.downloadSttModel()
    for (let done = 1; done <= 50; done++) fake.progress(done, 100)
    expect(events.filter((e) => e.type === 'stt.download' && e.status === 'running')).toHaveLength(1)
    expect((await api.getVoiceStatus()).download).toEqual({ done: 50, total: 100 })
    fake.settle('ok')
  })

  it('reports a failed download', async () => {
    const fake = pendingDownloadStt()
    const { api, events } = await setup({ stt: fake.stt })
    await api.downloadSttModel()
    fake.settle('checksum_mismatch')
    await vi.waitFor(() => expect(events.at(-1)).toMatchObject({ type: 'stt.download', status: 'failed' }))
  })

  it('cancel aborts the running download and waits for it to stop', async () => {
    const fake = pendingDownloadStt()
    const { api } = await setup({ stt: fake.stt })
    await api.downloadSttModel()
    const status = await api.cancelSttDownload()
    expect(fake.signal()?.aborted).toBe(true)
    expect(status).toMatchObject({ stt: 'model_missing', download: null })
  })
})

describe('audio prefetch', () => {
  function audioTexts(steps: StepDTO[]): string[] {
    return steps.flatMap((s) => {
      if (s.kind === 'reviews') return s.cards.filter((c) => c.audio).map((c) => c.target)
      if (s.kind === 'new') return s.nodes.flatMap((n) => [...n.items, ...n.examples]).filter((t) => t.audio).map((t) => t.target)
      return []
    })
  }

  async function withSpy() {
    const synthesize = vi.fn<Tts['synthesize']>(async () => ({ key: 'k' }))
    const { ctx } = await setup()
    const spied: ServiceContext = await createContext({ db: ctx.db, clock: () => NOW, tts: { voices: async () => [], synthesize } })
    return { ctx: spied, synthesize }
  }

  it('startSession queues every audio card front once, in Turkish, one at a time', async () => {
    const { ctx, synthesize } = await withSpy()
    const user = await getFirstUser(ctx.db)
    if (!user) throw new Error('no user')
    await createCardsForNode(ctx.db, {
      userId: user.id,
      nodeId: ALPHABET,
      now: new Date(NOW.getTime() - 86_400_000),
      faces: [
        { front: { target: 'bir', audio: true }, back: { gloss: { en: 'one' } } },
        { front: { target: 'iki', audio: true }, back: { gloss: { en: 'two' } } },
        { front: { target: 'üç', audio: false }, back: { gloss: { en: 'three' } } },
      ],
    })

    let running = 0
    let maxRunning = 0
    synthesize.mockImplementation(async () => {
      maxRunning = Math.max(maxRunning, ++running)
      await new Promise((r) => setTimeout(r, 1))
      running--
      return { key: 'k' }
    })
    const session = await learningApi(ctx).startSession()
    const expected = [...new Set(audioTexts(session.steps).map(speakableText).filter(Boolean))]

    await vi.waitFor(() => expect(synthesize).toHaveBeenCalledTimes(expected.length))
    const spoken = synthesize.mock.calls.map(([text]) => text)
    expect(spoken).toEqual(expect.arrayContaining(['bir', 'iki']))
    expect(spoken).not.toContain('üç')
    expect(spoken.sort()).toEqual(expected.sort())
    expect(synthesize.mock.calls.every(([, lang]) => lang === 'tr')).toBe(true)
    expect(maxRunning).toBe(1)
  })

  it('completeNewNode queues its audio faces', async () => {
    const { ctx, synthesize } = await withSpy()
    await learningApi(ctx).completeNewNode({ nodeId: ALPHABET })
    await vi.waitFor(() => expect(synthesize.mock.calls.map(([text]) => text)).toEqual(['cami', 'çay', 'şeker', 'ılık. ilik']))
  })

  it('queues the speakable text and skips a text with nothing to say', async () => {
    const { ctx, synthesize } = await withSpy()
    ctx.prefetch.add(['kitap (كتاب)', '-lar / -ler', 'kitap'], 'tr')
    await vi.waitFor(() => expect(synthesize).toHaveBeenCalledTimes(1))
    await new Promise((r) => setTimeout(r, 10))
    expect(synthesize.mock.calls.map(([text, lang]) => [text, lang])).toEqual([['kitap', 'tr']])
  })

  it('a stopped prefetch synthesizes nothing more', async () => {
    const { ctx, synthesize } = await withSpy()
    await ctx.prefetch.stop()
    await learningApi(ctx).completeNewNode({ nodeId: ALPHABET })
    await new Promise((r) => setTimeout(r, 10))
    expect(synthesize).not.toHaveBeenCalled()
  })

  it('prefetch uses the Google choice at the learner’s speed', async () => {
    const { ctx, synthesize } = await withSpy()
    const user = await getFirstUser(ctx.db)
    if (!user) throw new Error('no user')
    await updateUser(ctx.db, user.id, { ttsProvider: 'google', googleVoice: 'tr-TR-Wavenet-A', voiceRate: 0.75 })
    ctx.prefetch.add(['kitap'], 'tr')
    await vi.waitFor(() => expect(synthesize).toHaveBeenCalledWith('kitap', 'tr', { provider: 'google', voiceName: 'tr-TR-Wavenet-A', rate: 0.75 }))
  })

  it('a failing synthesis does not stop the queue', async () => {
    const { ctx, synthesize } = await withSpy()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    synthesize.mockRejectedValueOnce(new Error('boom'))
    await learningApi(ctx).completeNewNode({ nodeId: ALPHABET })
    await vi.waitFor(() => expect(synthesize).toHaveBeenCalledTimes(4))
    expect(warn).toHaveBeenCalled()
    warn.mockRestore()
  })
})
