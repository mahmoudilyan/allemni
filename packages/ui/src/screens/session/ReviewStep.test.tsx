import type { ReviewCardDTO, SessionDTO, SubmitReviewInput, AllemniApi, VoiceStatusDTO } from '@allemni/contract'
import { act, screen, waitFor, within } from '@testing-library/react'
import { ratingFromOutcome } from '@allemni/core'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { encodeWav, listen, recordWav } from '../../audio/recordWav'
import { createFakeApi, FAKE_USER } from '../../test/fakeApi'
import { renderApp } from '../../test/renderApp'
import { SessionRunner } from './SessionRunner'

vi.mock('../../audio/recordWav', async (original) => ({ ...(await original<typeof import('../../audio/recordWav')>()), recordWav: vi.fn(), listen: vi.fn() }))

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

const CARDS: ReviewCardDTO[] = [
  { cardId: '11111111-1111-4111-8111-111111111111', nodeId: 'tr.a1.x', target: 'cami', gloss: { en: 'mosque' }, audio: true, mode: 'recall' },
  { cardId: '22222222-2222-4222-8222-222222222222', nodeId: 'tr.a1.x', target: 'çay', gloss: { en: 'tea' }, audio: true, mode: 'recall' },
  { cardId: '33333333-3333-4333-8333-333333333333', nodeId: 'tr.a1.x', target: 'şeker', gloss: { en: 'sugar' }, audio: true, mode: 'recall' },
]

const plan: SessionDTO = {
  id: 'session-1',
  totalMinutes: 20,
  goalMinutes: 20,
  empty: null,
  steps: [{ kind: 'reviews', minutes: 5, cards: CARDS }],
}

function runReviews(overrides: Partial<AllemniApi> = {}, init?: Parameters<typeof createFakeApi>[1], cards = CARDS) {
  const session = { ...plan, steps: [{ kind: 'reviews' as const, minutes: 5, cards }] }
  const api = createFakeApi({ startSession: async () => session, ...overrides }, init)
  return renderApp({ api, screens: { today: SessionRunner } })
}

const submitted = (calls: unknown[]) => calls as SubmitReviewInput[]

afterEach(() => {
  document.documentElement.lang = ''
  document.documentElement.dir = ''
})

describe('ReviewStep', () => {
  test("reveal then 'I knew it' submits correct outcome with a uuid submissionId", async () => {
    const { api, user } = runReviews()
    expect(await screen.findByText('cami')).toHaveAttribute('lang', 'tr')
    expect(screen.queryByText('mosque')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Show answer' }))
    expect(screen.getByText('mosque')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'I knew it' }))

    expect(await screen.findByText('çay')).toBeInTheDocument()
    const [call] = submitted(api.calls.submitReview)
    expect(call?.submissionId).toMatch(UUID)
    expect(call).toMatchObject({ cardId: CARDS[0]?.cardId, outcome: { correct: true, hintsUsed: 0, attempts: 1 } })
    expect(call && ratingFromOutcome(call.outcome)).toBe('good')
  })

  test("'I didn't know it' submits an incorrect outcome", async () => {
    const { api, user } = runReviews()
    await user.click(await screen.findByRole('button', { name: 'Show answer' }))
    await user.click(screen.getByRole('button', { name: 'I didn’t know it' }))

    expect(await screen.findByText('çay')).toBeInTheDocument()
    expect(submitted(api.calls.submitReview)[0]?.outcome).toEqual({ correct: false, hintsUsed: 0, attempts: 1 })
  })

  test('double click on a grade submits once', async () => {
    let resolve: () => void = () => {}
    const { api, user } = runReviews({
      submitReview: () =>
        new Promise((r) => {
          resolve = () => r({ duplicate: false, nextDue: '2026-11-12T09:00:00.000Z' })
        }),
    })
    await user.click(await screen.findByRole('button', { name: 'Show answer' }))
    await user.dblClick(screen.getByRole('button', { name: 'I knew it' }))
    expect(api.calls.submitReview).toHaveLength(1)

    resolve()
    expect(await screen.findByText('çay')).toBeInTheDocument()
    expect(screen.getByText('Card 2 of 3')).toBeInTheDocument()
    expect(api.calls.submitReview).toHaveLength(1)
  })

  test('key-repeat and a second press on the grade key submit once and advance once', async () => {
    let resolve: () => void = () => {}
    const { api, user } = runReviews({
      submitReview: () =>
        new Promise((r) => {
          resolve = () => r({ duplicate: false, nextDue: '2026-11-12T09:00:00.000Z' })
        }),
    })
    await user.click(await screen.findByRole('button', { name: 'Show answer' }))
    await user.keyboard('{2>3/}')
    await user.keyboard('2')
    expect(api.calls.submitReview).toHaveLength(1)

    resolve()
    expect(await screen.findByText('çay')).toBeInTheDocument()
    expect(screen.getByText('Card 2 of 3')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Show answer' })).toBeInTheDocument()
    expect(api.calls.submitReview).toHaveLength(1)
  })

  test('network error then retry reuses the same submissionId', async () => {
    let attempt = 0
    const { api, user } = runReviews({
      submitReview: async () => {
        attempt++
        if (attempt === 1) throw new Error('offline')
        return { duplicate: false, nextDue: '2026-11-12T09:00:00.000Z' }
      },
    })
    await user.click(await screen.findByRole('button', { name: 'Show answer' }))
    await user.click(screen.getByRole('button', { name: 'I knew it' }))

    expect(await screen.findByText('Couldn’t save your answer. Try again.')).toBeInTheDocument()
    expect(screen.getByText('cami')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'I knew it' }))
    expect(await screen.findByText('çay')).toBeInTheDocument()
    const [first, second] = submitted(api.calls.submitReview)
    expect(second?.submissionId).toBe(first?.submissionId)
  })

  test('duplicate:true response advances to the next card exactly once', async () => {
    const { user } = runReviews({ submitReview: async () => ({ duplicate: true, nextDue: '2026-11-12T09:00:00.000Z' }) })
    await user.click(await screen.findByRole('button', { name: 'Show answer' }))
    await user.click(screen.getByRole('button', { name: 'I knew it' }))

    expect(await screen.findByText('çay')).toBeInTheDocument()
    expect(screen.getByText('Card 2 of 3')).toBeInTheDocument()
    expect(screen.queryByText('şeker')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Show answer' })).toBeInTheDocument()
  })

  test('Arabic explanation locale with only gloss.en shows English gloss with lang=en', async () => {
    const { user } = runReviews({}, { user: { ...FAKE_USER, uiLocale: 'ar', explanationLocale: 'ar' } })
    await user.click(await screen.findByRole('button', { name: 'إظهار الإجابة' }))

    const gloss = screen.getByText('mosque')
    expect(gloss).toHaveAttribute('lang', 'en')
    expect(gloss).toHaveAttribute('dir', 'auto')
    expect(screen.getByText('cami')).toHaveAttribute('lang', 'tr')
  })

  test('switching locale while answer is revealed keeps the card revealed and does not resubmit', async () => {
    const { api, user } = runReviews()
    await user.click(await screen.findByRole('button', { name: 'Show answer' }))
    expect(screen.getByText('mosque')).toBeInTheDocument()
    // The sidebar's due count reads the session preview too; only a recompose would add a call.
    const composed = api.calls.startSession.length

    await user.click(screen.getByRole('radio', { name: 'العربية' }))
    await waitFor(() => expect(api.calls.setLocale).toHaveLength(1))

    expect(screen.getByText('mosque')).toHaveAttribute('lang', 'en')
    expect(screen.getByText('البطاقة 1 من 3')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'كنت أعرفها' })).toBeInTheDocument()
    expect(api.calls.submitReview).toHaveLength(0)
    expect(api.calls.startSession).toHaveLength(composed)
  })

  test("keyboard: Space reveals, 3 grades 'I knew it'", async () => {
    const { api, user } = runReviews()
    await screen.findByText('cami')

    await user.keyboard(' ')
    expect(screen.getByText('mosque')).toBeInTheDocument()

    await user.keyboard('3')
    expect(await screen.findByText('çay')).toBeInTheDocument()
    expect(submitted(api.calls.submitReview)[0]?.outcome.correct).toBe(true)
  })

  test('the four FSRS ratings sit in one row, with hints 1–4, and keys 1–4 rate again, hard, good, easy', async () => {
    const { api, user } = runReviews({}, undefined, [...CARDS, { ...ILIK, cardId: '66666666-6666-4666-8666-666666666666', target: 'su', gloss: { en: 'water' } }])
    await screen.findByText('cami')
    await user.keyboard(' ')
    const row = screen.getByRole('group', { name: 'How well did you know it?' })
    const names = ['I didn’t know it', 'Hard to recall', 'I knew it', 'Easy']
    names.forEach((name, i) => {
      const button = within(row).getByRole('button', { name })
      expect(button).toHaveAttribute('aria-keyshortcuts', String(i + 1))
      expect(button).toHaveTextContent(String(i + 1))
    })

    for (const [i, next] of ['çay', 'şeker', 'su'].entries()) {
      await user.keyboard(String(i + 1))
      expect(await screen.findByText(next)).toBeInTheDocument()
      await user.keyboard(' ')
    }
    await user.keyboard('4')
    await waitFor(() => expect(api.calls.submitReview).toHaveLength(4))
    expect(submitted(api.calls.submitReview).map((c) => ratingFromOutcome(c.outcome))).toEqual(['again', 'hard', 'good', 'easy'])
  })
})

const VOICE: VoiceStatusDTO = { tts: { lang: 'tr', voice: 'Yelda', provider: 'mac' }, stt: 'ready', sttReady: true, download: null, autoplay: false, rate: 1 }
const ILIK: ReviewCardDTO = { cardId: '44444444-4444-4444-8444-444444444444', nodeId: 'tr.a1.x', target: 'ılık', gloss: { en: 'lukewarm' }, audio: true, mode: 'recall' }
const base = createFakeApi()
const SILENT: ReviewCardDTO = { cardId: '55555555-5555-4555-8555-555555555555', nodeId: 'tr.a1.x', target: 've', gloss: { en: 'and' }, audio: false, mode: 'recall' }

// Push-to-talk unless a test turns hands-free on.
function runVoiced(cards: ReviewCardDTO[], overrides: Partial<AllemniApi> = {}) {
  const api = createFakeApi({
    startSession: async () => ({ ...plan, steps: [{ kind: 'reviews', minutes: 5, cards }] }),
    getVoiceStatus: async () => VOICE,
    getVoiceSettings: async () => ({ ...(await base.getVoiceSettings()), handsFree: false }),
    speak: async ({ text }) => ({ url: `allemni-audio://clip/${text}.m4a` }),
    ...overrides,
  })
  return renderApp({ api, screens: { today: SessionRunner } })
}

describe('ReviewStep audio', () => {
  afterEach(() => vi.restoreAllMocks())

  function stubPlayback() {
    const played: string[] = []
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (this: HTMLMediaElement) {
      played.push(decodeURI(this.src))
      return Promise.resolve()
    })
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined)
    return played
  }

  test('an audio card has a play button and R replays it, shown in the shortcut hint', async () => {
    const played = stubPlayback()
    const { api, user } = runVoiced([ILIK])
    const play = await screen.findByRole('button', { name: 'Play pronunciation' })
    expect(play).toHaveAttribute('aria-keyshortcuts', 'R')
    expect(play).toHaveTextContent('R')

    await user.keyboard('r')
    await waitFor(() => expect(played).toHaveLength(1))
    expect(api.calls.speak).toEqual([{ text: 'ılık', lang: 'tr' }])
    expect(screen.queryByText('lukewarm')).not.toBeInTheDocument()
  })

  test('autoplay plays the card when it shows', async () => {
    const played = stubPlayback()
    runVoiced([ILIK], { getVoiceStatus: async () => ({ ...VOICE, autoplay: true }) })
    await waitFor(() => expect(played).toEqual(['allemni-audio://clip/ılık.m4a']))
  })

  test('with no voice and no speech input, an audio card has no play button, offers to set up speech input, and still grades', async () => {
    stubPlayback()
    const { api, user } = runVoiced([ILIK], {
      getVoiceStatus: async () => ({ ...VOICE, tts: { lang: 'tr', voice: null, provider: 'mac' }, stt: 'not_installed', sttReady: false, autoplay: true }),
    })
    expect(await screen.findByText('ılık')).toBeInTheDocument()
    await waitFor(() => expect(api.calls.getVoiceStatus.length).toBeGreaterThan(0))
    await act(async () => {})
    expect(screen.queryByRole('button', { name: 'Play pronunciation' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Say it/ })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Set up speech input' })).toHaveAttribute('href', '#settings/voice')
    expect(screen.queryByRole('alert', { name: /./ })).not.toBeInTheDocument()
    expect(api.calls.speak).toEqual([])

    await user.click(screen.getByRole('button', { name: 'Show answer' }))
    await user.click(screen.getByRole('button', { name: 'I knew it' }))
    await waitFor(() => expect(api.calls.submitReview).toHaveLength(1))
  })

  test('a card without audio has no play or say-it button', async () => {
    stubPlayback()
    const { api } = runVoiced([SILENT])
    expect(await screen.findByText('ve')).toBeInTheDocument()
    await waitFor(() => expect(api.calls.getVoiceStatus.length).toBeGreaterThan(0))
    await act(async () => {})
    expect(screen.queryByRole('button', { name: 'Play pronunciation' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Say it/ })).not.toBeInTheDocument()
  })

  test('Say it: a casing variant with dotless ı matches; the learner still rates the card', async () => {
    stubPlayback()
    vi.mocked(recordWav).mockResolvedValue({ stop: async () => new Uint8Array(46) }) // a WAV header plus one sample
    const { api, user } = runVoiced([ILIK], { transcribe: async () => ({ text: 'Ilık.' }) })
    const say = await screen.findByRole('button', { name: /Say it/ })
    say.focus()
    await user.keyboard('{Enter}')
    await waitFor(() => expect(say).toHaveAttribute('aria-pressed', 'true'))
    await user.keyboard('{Enter}')

    expect(await screen.findByText('Matches')).toBeInTheDocument()
    expect(api.calls.submitReview).toHaveLength(0)
    expect(screen.getByRole('button', { name: 'Show answer' })).toBeInTheDocument()
  })

  test('Say it: a different word shows what the learner said, tagged as Turkish', async () => {
    stubPlayback()
    vi.mocked(recordWav).mockResolvedValue({ stop: async () => new Uint8Array(46) }) // a WAV header plus one sample
    const { user } = runVoiced([ILIK], { transcribe: async () => ({ text: 'ilik' }) })
    const say = await screen.findByRole('button', { name: /Say it/ })
    say.focus()
    await user.keyboard('{Enter}')
    await waitFor(() => expect(say).toHaveAttribute('aria-pressed', 'true'))
    await user.keyboard('{Enter}')

    expect(await screen.findByText(/Not quite/)).toHaveTextContent('Not quite. You said: ilik')
    expect(screen.getByText('ilik')).toHaveAttribute('lang', 'tr')
  })
})

describe('ReviewStep hands-free', () => {
  beforeEach(() => {
    vi.mocked(listen).mockReset()
  })
  afterEach(() => vi.restoreAllMocks())

  // The app's one audio element, caught when it plays, so a test can end the clip.
  function stubPlayback() {
    const element: { current: HTMLMediaElement | null } = { current: null }
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (this: HTMLMediaElement) {
      element.current = this
      return Promise.resolve()
    })
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined)
    return { end: () => act(() => void element.current?.dispatchEvent(new Event('ended'))) }
  }

  function runHandsFree(overrides: Partial<AllemniApi> = {}) {
    return runVoiced([ILIK], {
      getVoiceStatus: async () => ({ ...VOICE, autoplay: true }),
      getVoiceSettings: async () => ({ ...(await base.getVoiceSettings()), handsFree: true, endSilenceMs: 1500 }),
      ...overrides,
    })
  }

  test('after the card’s audio ends the mic opens once, with the learner’s pause, and grades what it heard', async () => {
    const playback = stubPlayback()
    let heard: (wav: Uint8Array<ArrayBuffer>) => void = () => {}
    vi.mocked(listen).mockImplementation(() => new Promise((resolve) => (heard = resolve)))
    const { api } = runHandsFree({ transcribe: async () => ({ text: 'Ilık.' }) })
    await waitFor(() => expect(api.calls.speak).toHaveLength(1))
    expect(listen).not.toHaveBeenCalled()

    await playback.end()
    await waitFor(() => expect(listen).toHaveBeenCalledTimes(1))
    expect(vi.mocked(listen).mock.calls[0]?.[0]).toMatchObject({ endSilenceMs: 1500 })
    expect(await screen.findByText('Listening…')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Stop listening' })).toBeInTheDocument()

    await act(async () => heard(encodeWav(new Float32Array(800), 16_000)))
    expect(await screen.findByText('Matches')).toBeInTheDocument()
    expect(api.calls.transcribe).toHaveLength(1)
    expect(listen).toHaveBeenCalledTimes(1)
    expect(api.calls.submitReview).toHaveLength(0)
  })

  test('one attempt, then the mic stays closed until Again', async () => {
    stubPlayback()
    vi.mocked(listen).mockResolvedValue(encodeWav(new Float32Array(800), 16_000))
    const { user } = runHandsFree({ getVoiceStatus: async () => VOICE, transcribe: async () => ({ text: 'ilik' }) })
    await user.click(await screen.findByRole('button', { name: /Say it/ }))
    expect(await screen.findByText(/Not quite/)).toBeInTheDocument()
    expect(listen).toHaveBeenCalledTimes(1)

    await user.click(screen.getByRole('button', { name: 'Again' }))
    await waitFor(() => expect(listen).toHaveBeenCalledTimes(2))
  })

  test('Stop closes the mic it opened', async () => {
    stubPlayback()
    vi.mocked(listen).mockImplementation(({ signal }) => new Promise((resolve) => signal.addEventListener('abort', () => resolve(null))))
    const { user, api } = runHandsFree({ getVoiceStatus: async () => VOICE })
    await user.click(await screen.findByRole('button', { name: /Say it/ }))
    await user.click(await screen.findByRole('button', { name: 'Stop listening' }))
    expect(vi.mocked(listen).mock.calls[0]?.[0].signal.aborted).toBe(true)
    expect(await screen.findByRole('button', { name: /Say it/ })).toBeInTheDocument()
    expect(api.calls.transcribe).toHaveLength(0)
  })

  test('leaving the card closes the mic', async () => {
    stubPlayback()
    vi.mocked(listen).mockImplementation(() => new Promise(() => {}))
    const { user } = runHandsFree({ getVoiceStatus: async () => VOICE })
    await user.click(await screen.findByRole('button', { name: /Say it/ }))
    await screen.findByText('Listening…')
    await user.click(screen.getByRole('button', { name: 'Show answer' }))
    await user.click(screen.getByRole('button', { name: 'I knew it' }))
    await waitFor(() => expect(vi.mocked(listen).mock.calls[0]?.[0].signal.aborted).toBe(true))
  })
})

describe('ReviewStep missed cards', () => {
  test('a missed card comes back at the end until it is recalled, without a second FSRS review', async () => {
    const { api, user } = runReviews({}, undefined, CARDS.slice(0, 2))
    await user.click(await screen.findByRole('button', { name: 'Show answer' }))
    await user.click(screen.getByRole('button', { name: 'I didn’t know it' }))
    expect(await screen.findByText('Card 2 of 3')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Show answer' }))
    await user.click(screen.getByRole('button', { name: 'I knew it' }))
    expect(await screen.findByText('Card 3 of 3')).toBeInTheDocument()
    expect(screen.getByText('cami')).toBeInTheDocument()
    expect(screen.getByText('Once more: you missed this one earlier')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Show answer' }))
    await user.click(screen.getByRole('button', { name: 'I knew it' }))
    expect(await screen.findByRole('heading', { name: 'Today’s session is done' })).toBeInTheDocument()
    expect(submitted(api.calls.submitReview).map((c) => [c.cardId, ratingFromOutcome(c.outcome)])).toEqual([
      [CARDS[0]?.cardId, 'again'],
      [CARDS[1]?.cardId, 'good'],
    ])
  })

  test('a card missed every time comes back at most three more times', async () => {
    const { api, user } = runReviews({}, undefined, CARDS.slice(0, 1))
    for (let shown = 1; shown <= 4; shown++) {
      expect(await screen.findByText(`Card ${shown} of ${shown}`)).toBeInTheDocument()
      await user.keyboard(' ')
      await user.keyboard('1')
    }
    expect(await screen.findByRole('heading', { name: 'Today’s session is done' })).toBeInTheDocument()
    expect(api.calls.submitReview).toHaveLength(1)
  })
})

describe('ReviewStep production', () => {
  const [cami, cay] = CARDS
  if (!cami || !cay) throw new Error('fixture')
  const PRODUCE: ReviewCardDTO[] = [{ ...cami, mode: 'produce' }, cay]

  test('shows the meaning, hides the word, and a right typed answer offers the ratings but never Again', async () => {
    const { api, user } = runReviews({}, undefined, PRODUCE)
    expect(await screen.findByText('mosque')).toBeInTheDocument()
    expect(screen.queryByText('cami')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Show answer' })).not.toBeInTheDocument()

    await user.type(screen.getByRole('textbox', { name: 'Your answer' }), 'Cami{Enter}')
    expect(await screen.findByText('Correct')).toBeInTheDocument()
    expect(screen.getByText('cami')).toHaveAttribute('lang', 'tr')
    const row = screen.getByRole('group', { name: 'How well did you know it?' })
    expect(within(row).queryByRole('button', { name: 'I didn’t know it' })).not.toBeInTheDocument()
    await user.keyboard('1')
    expect(api.calls.submitReview).toHaveLength(0)

    await user.click(within(row).getByRole('button', { name: 'I knew it' }))
    expect(await screen.findByText('çay')).toBeInTheDocument()
    expect(submitted(api.calls.submitReview).map((c) => ratingFromOutcome(c.outcome))).toEqual(['good'])
  })

  test('a wrong typed answer shows the word and what was typed, and counts as Again', async () => {
    const { api, user } = runReviews({}, undefined, PRODUCE)
    await user.type(await screen.findByRole('textbox', { name: 'Your answer' }), 'cam{Enter}')
    expect(await screen.findByText('Not quite. The answer:')).toBeInTheDocument()
    expect(screen.getByText('cami')).toBeInTheDocument()
    expect(screen.getByText('cam')).toHaveAttribute('lang', 'tr')
    expect(screen.queryByRole('group', { name: 'How well did you know it?' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(await screen.findByText('çay')).toBeInTheDocument()
    expect(screen.getByText('Card 2 of 3')).toBeInTheDocument()
    expect(submitted(api.calls.submitReview).map((c) => ratingFromOutcome(c.outcome))).toEqual(['again'])
  })

  test('“I don’t know” reveals the word and counts as Again', async () => {
    const { api, user } = runReviews({}, undefined, PRODUCE)
    await user.click(await screen.findByRole('button', { name: 'I don’t know' }))
    expect(screen.getByText('cami')).toBeInTheDocument()
    await user.keyboard('{Enter}')
    await waitFor(() => expect(submitted(api.calls.submitReview).map((c) => ratingFromOutcome(c.outcome))).toEqual(['again']))
  })
})
