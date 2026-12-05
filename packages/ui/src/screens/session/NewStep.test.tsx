import type { NewNodeDTO, SessionDTO, VoiceStatusDTO } from '@allemni/contract'
import { screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { expectNotClipped } from '../../test/clipping'
import { createFakeApi, FAKE_USER } from '../../test/fakeApi'
import { renderApp } from '../../test/renderApp'
import { SessionRunner } from './SessionRunner'

const VOICE: VoiceStatusDTO = { tts: { lang: 'tr', voice: 'Yelda', provider: 'mac' }, stt: 'not_installed', sttReady: false, download: null, autoplay: true, rate: 1 }

const node: NewNodeDTO = {
  nodeId: 'tr.a1.greetings',
  title: { en: 'Greetings' },
  type: 'can_do',
  level: 'A1',
  verified: true,
  explanation: null,
  examples: [
    { target: 'Merhaba', gloss: { en: 'Hello' }, audio: true },
    { target: 'MHP', gloss: { en: 'an abbreviation' }, audio: false },
  ],
  items: [],
}

const plan: SessionDTO = { id: 'session-1', totalMinutes: 3, goalMinutes: 20, empty: null, steps: [{ kind: 'new', minutes: 3, nodes: [node] }] }

describe('NewStep audio', () => {
  test('examples marked for audio get a play button that speaks the example, and nothing autoplays', async () => {
    const api = createFakeApi({ startSession: async () => plan, getVoiceStatus: async () => VOICE, speak: async () => ({ url: null, reason: 'failed' }) })
    const { user } = renderApp({ api, screens: { today: SessionRunner } })

    const row = (text: string) => screen.getByText(text).closest('li') as HTMLElement
    await screen.findByText('Merhaba')
    const hello = row('Merhaba')
    const play = await within(hello).findByRole('button', { name: 'Play pronunciation' })
    expect(within(row('MHP')).queryByRole('button')).not.toBeInTheDocument()
    expect(api.calls.speak).toHaveLength(0)

    await user.click(play)
    await waitFor(() => expect(api.calls.speak).toEqual([{ text: 'Merhaba', lang: 'tr' }]))
  })
})

const harmony: NewNodeDTO = {
  nodeId: 'tr.a1.grammar.vowel-harmony-2',
  title: { en: 'Two-way vowel harmony', ar: 'التناغم الصوتي الثنائي' },
  type: 'grammar',
  level: 'A1',
  verified: false,
  explanation: { text: 'Suffixes match the last vowel of the word.', lang: 'en', fallback: false, source: 'node' },
  examples: [
    { target: 'evler', gloss: { en: 'houses', ar: 'بيوت' }, audio: true },
    { target: 'kitaplar', gloss: { en: 'books', ar: 'كتب' }, audio: true },
    { target: 'evde', gloss: { en: 'at home', ar: 'في البيت' }, audio: true },
  ],
  items: [],
}

function runLesson(nodes: NewNodeDTO[], init?: Parameters<typeof createFakeApi>[1], quickChecks = false) {
  const lesson: SessionDTO = {
    id: 'session-3',
    totalMinutes: 20,
    goalMinutes: 20,
    empty: null,
    steps: [
      { kind: 'new', minutes: 3, nodes },
      { kind: 'practice', minutes: 5, nodes: [] },
    ],
  }
  const api = createFakeApi(
    {
      startSession: async () => lesson,
      getVoiceStatus: async () => ({ ...VOICE, autoplay: false }),
      speak: async ({ text }) => ({ url: `allemni-audio://clip/${encodeURIComponent(text)}.m4a` }),
    },
    init,
  )
  return renderApp({ api, screens: { today: SessionRunner }, quickChecks })
}

describe('NewStep lesson', () => {
  afterEach(() => vi.restoreAllMocks())

  test('the eyebrow names the step, and every example row shows its voice as the source', async () => {
    runLesson([harmony])
    expect(await screen.findByText('New topic · step 1 of 2')).toBeInTheDocument()
    const examples = screen.getByRole('region', { name: 'Examples' })
    expect(await within(examples).findAllByText('Yelda voice')).toHaveLength(3)
    // With no YouTube source yet, the clips section offers the next step instead of clips.
    expect(await screen.findByRole('button', { name: 'Add suggested channels' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Play clip' })).not.toBeInTheDocument()
  })

  test('in the Arabic UI, Turkish examples are marked left-to-right Turkish and glosses are Arabic', async () => {
    runLesson([harmony], { user: { ...FAKE_USER, uiLocale: 'ar', explanationLocale: 'ar' } })
    const example = await screen.findByText('kitaplar')
    expect(example).toHaveAttribute('lang', 'tr')
    expect(example).toHaveAttribute('dir', 'ltr')
    expect(screen.getByText('كتب')).toHaveAttribute('lang', 'ar')
    expect(screen.getByText(/^موضوع جديد · الخطوة (1|١) من (2|٢)$/)).toBeInTheDocument()
  })

  // Review Focus 4: a 400-word explanation and a long Arabic gloss show in full.
  test('a 400-word explanation and a long Arabic gloss are shown whole, never clipped', async () => {
    const words = Array.from({ length: 400 }, (_, i) => `word${i}`).join(' ')
    const gloss = 'هذا شرح عربي طويل جدًا لمثال تركي يمتد على عدة أسطر حتى نتأكد من أنه يلتف ولا يُقص أبدًا. '.repeat(6).trim()
    const long: NewNodeDTO = {
      ...harmony,
      explanation: { text: words, lang: 'en', fallback: false, source: 'node' },
      examples: [{ target: 'evler', gloss: { en: 'houses', ar: gloss }, audio: true }],
    }
    runLesson([long], { user: { ...FAKE_USER, uiLocale: 'ar', explanationLocale: 'ar' } })
    const explanation = await screen.findByText(words)
    expect(explanation.textContent?.split(' ')).toHaveLength(400)
    expectNotClipped(explanation)
    const arabic = screen.getByText(gloss)
    expect(arabic).toHaveAttribute('lang', 'ar')
    expectNotClipped(arabic)
  })

  test('playing three examples asks for three texts and plays three different clips', async () => {
    const played: string[] = []
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (this: HTMLMediaElement) {
      played.push(decodeURIComponent(this.src))
      return Promise.resolve()
    })
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined)
    const { api, user } = runLesson([harmony])

    for (const word of ['evler', 'kitaplar', 'evde']) {
      const row = (await screen.findByText(word)).closest('li') as HTMLElement
      await user.click(await within(row).findByRole('button', { name: 'Play pronunciation' }))
      await waitFor(() => expect(played.at(-1)).toBe(`allemni-audio://clip/${word}.m4a`))
    }
    expect(api.calls.speak).toEqual(['evler', 'kitaplar', 'evde'].map((text) => ({ text, lang: 'tr' })))
    expect(new Set(played).size).toBe(3)
  })

  test('Back revisits the previous topic without saving it twice', async () => {
    const second: NewNodeDTO = { ...node, nodeId: 'tr.a1.can-do.thanks', title: { en: 'Thank people' }, examples: [] }
    const { api, user } = runLesson([harmony, second])
    expect(screen.queryByRole('button', { name: 'Back' })).not.toBeInTheDocument()

    await user.click(await screen.findByRole('button', { name: 'Got it, continue' }))
    expect(await screen.findByRole('heading', { name: 'Thank people' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Back' }))
    expect(await screen.findByRole('heading', { name: 'Two-way vowel harmony' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Got it, continue' }))
    expect(await screen.findByRole('heading', { name: 'Thank people' })).toBeInTheDocument()
    expect(api.calls.completeNewNode).toEqual([{ nodeId: harmony.nodeId }])
  })
})

describe('NewStep quick checks', () => {
  // The guess cue is one of the topic's targets; its options are glosses.
  function shownGuess(region: HTMLElement) {
    const entry = harmony.examples.find((e) => within(region).queryByText(e.target))
    if (!entry) throw new Error('no guess cue')
    return entry
  }

  test('a quick guess comes before the lesson; a wrong guess shows the meaning, then the lesson opens', async () => {
    const { api, user } = runLesson([harmony], undefined, true)
    const guess = await screen.findByRole('region', { name: 'Quick guess' })
    expect(within(guess).getByText('Before you read: what do you think this means?')).toBeInTheDocument()
    expect(screen.queryByText('Suffixes match the last vowel of the word.')).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Examples' })).not.toBeInTheDocument()
    // Still optional: the topic can be closed at any time.
    expect(screen.getByRole('button', { name: 'Got it, continue' })).toBeInTheDocument()

    const entry = shownGuess(guess)
    expect(within(guess).getByText(entry.target)).toHaveAttribute('lang', 'tr')
    const wrong = harmony.examples.find((e) => e !== entry && within(guess).queryByRole('button', { name: e.gloss.en }))
    if (!wrong) throw new Error('no wrong option')
    await user.click(within(guess).getByRole('button', { name: wrong.gloss.en }))

    const feedback = (await screen.findByText('Not quite. It means:')).closest('[role="status"]')
    expect(feedback).toHaveTextContent(`${entry.target} · ${entry.gloss.en}`)
    expect(screen.getByText('Suffixes match the last vowel of the word.')).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Examples' })).toBeInTheDocument()
    expect(api.calls.completeNewNode).toEqual([])
  })

  test('Skip opens the lesson; the recall check hides it, asks for one word, and the answer shows before Got it', async () => {
    const { api, user } = runLesson([harmony], undefined, true)
    await user.click(await screen.findByRole('button', { name: 'Skip the guess' }))
    expect(await screen.findByRole('region', { name: 'Examples' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Check myself' }))
    const check = await screen.findByRole('region', { name: 'Quick check' })
    expect(screen.queryByRole('region', { name: 'Examples' })).not.toBeInTheDocument()
    const entry = harmony.examples.find((e) => within(check).queryByText(e.gloss.en ?? ''))
    if (!entry) throw new Error('no check cue')
    await user.click(within(check).getByRole('button', { name: entry.target }))

    expect((await screen.findByText('Yes, that’s it.')).closest('[role="status"]')).toHaveTextContent(`${entry.target} · ${entry.gloss.en}`)
    expect(screen.getByRole('region', { name: 'Examples' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Check myself' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Got it, continue' }))
    await waitFor(() => expect(api.calls.completeNewNode).toEqual([{ nodeId: harmony.nodeId }]))
  })

  test('a topic with fewer than two words to tell apart opens straight on the lesson', async () => {
    const single: NewNodeDTO = { ...harmony, examples: harmony.examples.slice(0, 1) }
    runLesson([single], undefined, true)
    expect(await screen.findByRole('region', { name: 'Examples' })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Quick guess' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Check myself' })).not.toBeInTheDocument()
  })
})
