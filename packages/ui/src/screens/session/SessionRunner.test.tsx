import type { NewNodeDTO, ReviewCardDTO, SessionDTO } from '@allemni/contract'
import { fireEvent, screen } from '@testing-library/react'
import { BLANK_INTERVAL_MS, IDLE_RESET_MS } from '@allemni/core'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { FAKE_USER } from '../../test/fakeApi'
import { useNav } from '../../app/useAppState'
import { createFakeApi } from '../../test/fakeApi'
import { renderApp } from '../../test/renderApp'
import { SessionRunner } from './SessionRunner'

const alphabet: NewNodeDTO = {
  nodeId: 'tr.a1.pronunciation.alphabet-letters',
  title: { en: 'Turkish alphabet and letter-sound mapping' },
  type: 'pronunciation',
  level: 'A1',
  verified: false,
  explanation: { text: '29 letters, one sound per letter.', lang: 'en', fallback: false, source: 'node' },
  examples: [
    { target: 'cami', gloss: { en: 'mosque' }, audio: true },
    { target: 'çay', gloss: { en: 'tea' }, audio: true },
  ],
  items: [],
}

const freshPlan: SessionDTO = {
  id: 'session-1',
  totalMinutes: 2.5,
  goalMinutes: 20,
  empty: null,
  steps: [{ kind: 'new', minutes: 2.5, nodes: [alphabet] }],
}

const greetingsRef = {
  nodeId: 'tr.a1.can-do.greetings',
  title: { en: 'Greet people' },
  type: 'can_do' as const,
  level: 'A1',
  verified: true,
}

function runSession(plan: SessionDTO) {
  const api = createFakeApi({ startSession: async () => plan })
  return renderApp({ api, screens: { today: SessionRunner } })
}

describe('SessionRunner', () => {
  test('fresh plan with one new step renders the node title and examples as left-to-right Turkish', async () => {
    runSession(freshPlan)

    expect(await screen.findByRole('heading', { name: 'Turkish alphabet and letter-sound mapping' })).toBeInTheDocument()
    expect(screen.getByText('New topic · step 1 of 1')).toBeInTheDocument()
    expect(screen.getByRole('progressbar', { name: 'Session progress' })).toHaveAttribute('aria-valuetext', 'Step 1 of 1')
    for (const word of ['cami', 'çay']) {
      const target = screen.getByText(word)
      expect(target).toHaveAttribute('lang', 'tr')
      expect(target).toHaveAttribute('dir', 'ltr')
    }
    expect(screen.getByText('mosque')).toHaveAttribute('lang', 'en')
  })

  test('Got it calls completeNewNode once and shows SessionDone with the short-session line when totalMinutes < goalMinutes', async () => {
    const { api, user } = runSession(freshPlan)

    await user.dblClick(await screen.findByRole('button', { name: 'Got it, continue' }))

    expect(await screen.findByRole('heading', { name: 'Today’s session is done' })).toBeInTheDocument()
    expect(api.calls.completeNewNode).toEqual([{ nodeId: alphabet.nodeId }])
    expect(
      screen.getByText('Today’s session was short because the app only knows your starting point so far.'),
    ).toBeInTheDocument()
    expect(screen.getByText('New topics').nextElementSibling).toHaveTextContent('1')
    expect(screen.getByText('Cards reviewed').nextElementSibling).toHaveTextContent('0')
  })

  test('practice, talk and task steps advance without AI', async () => {
    const { user } = runSession({
      id: 'session-2',
      totalMinutes: 20,
      goalMinutes: 20,
      empty: null,
      steps: [
        { kind: 'practice', minutes: 5, nodes: [greetingsRef] },
        { kind: 'talk', minutes: 5, nodes: [greetingsRef] },
        { kind: 'task', minutes: 5, node: greetingsRef, task: { en: 'Say hello to a neighbour in Turkish' } },
      ],
    })

    expect(await screen.findByRole('heading', { name: 'Practice' })).toBeInTheDocument()
    expect(screen.getByText('Step 1 of 3')).toBeInTheDocument()
    expect(screen.getByText('Greet people')).toBeInTheDocument()

    // Practice with no exercises offers Continue once getPractice resolves.
    await user.click(await screen.findByRole('button', { name: 'Continue' }))
    expect(await screen.findByRole('heading', { name: 'Conversation' })).toBeInTheDocument()
    expect(screen.getByText('Step 2 of 3')).toBeInTheDocument()

    // The fake api's AI is off, so the conversation offers Skip.
    await user.click(await screen.findByRole('button', { name: 'Skip conversation' }))
    expect(await screen.findByRole('heading', { name: 'Task of the day' })).toBeInTheDocument()
    expect(await screen.findByText('Say hello to a neighbour in Turkish')).toHaveAttribute('lang', 'en')

    await user.click(screen.getByRole('button', { name: 'Mark as done' }))
    await user.click(await screen.findByRole('button', { name: 'Continue' }))
    expect(await screen.findByRole('heading', { name: 'Today’s session is done' })).toBeInTheDocument()
    expect(screen.queryByText(/session was short/)).not.toBeInTheDocument()
  })

  test('Back to Today leaves the finished session', async () => {
    function Start() {
      const { go } = useNav()
      return <button onClick={() => go('session')}>start</button>
    }
    const api = createFakeApi({ startSession: async () => ({ ...freshPlan, steps: [] }) })
    const { user } = renderApp({ api, screens: { today: Start, session: SessionRunner } })

    await user.click(await screen.findByRole('button', { name: 'start' }))
    await user.click(await screen.findByRole('button', { name: 'Back to Today' }))
    expect(await screen.findByRole('button', { name: 'start' })).toBeInTheDocument()
  })

  describe('blank breaks', () => {
    const twoSteps: SessionDTO = {
      id: 'session-3',
      totalMinutes: 10,
      goalMinutes: 20,
      empty: null,
      steps: [
        { kind: 'practice', minutes: 5, nodes: [greetingsRef] },
        { kind: 'talk', minutes: 5, nodes: [greetingsRef] },
      ],
    }

    function run(blankBreaks: boolean) {
      const api = createFakeApi({ startSession: async () => twoSteps }, { user: { ...FAKE_USER, blankBreaks } })
      return renderApp({ api, screens: { today: SessionRunner } })
    }

    afterEach(() => vi.restoreAllMocks())

    // Moves the clock on by `ms` with the learner active every 30 seconds, as during real practice.
    function practise(ms: number): void {
      const start = Date.now()
      const clock = vi.spyOn(Date, 'now')
      for (let at = 30_000; at <= ms; at += 30_000) {
        clock.mockReturnValue(start + at)
        fireEvent.pointerDown(document.body)
      }
      clock.mockReturnValue(start + ms)
    }

    test('the first step offers the choice, off by default, and turning it on saves it', async () => {
      const { api, user } = run(false)
      const toggle = await screen.findByRole('switch', { name: 'Blank breaks' })
      expect(toggle).toHaveAttribute('aria-checked', 'false')

      await user.click(toggle)
      expect(await screen.findByRole('switch', { name: 'Blank breaks' })).toHaveAttribute('aria-checked', 'true')
      expect(api.calls.updateSettings).toEqual([{ blankBreaks: true }])

      // The choice is made before starting: it leaves with the first step.
      await user.click(await screen.findByRole('button', { name: 'Continue' }))
      expect(await screen.findByRole('heading', { name: 'Conversation' })).toBeInTheDocument()
      expect(screen.queryByRole('switch', { name: 'Blank breaks' })).not.toBeInTheDocument()
    })

    test('once the interval has passed, a break runs between steps and Skip opens the next one', async () => {
      const { user } = run(true)
      await screen.findByRole('heading', { name: 'Practice' })
      practise(BLANK_INTERVAL_MS + 1000)

      await user.click(await screen.findByRole('button', { name: 'Continue' }))
      const rest = await screen.findByRole('dialog', { name: 'Blank break' })
      expect(rest).toHaveTextContent('Don’t reach for your phone.')
      expect(screen.queryByRole('heading', { name: 'Conversation' })).not.toBeInTheDocument()

      await user.click(screen.getByRole('button', { name: 'Skip break' }))
      expect(await screen.findByRole('heading', { name: 'Conversation' })).toBeInTheDocument()
      expect(screen.queryByRole('dialog', { name: 'Blank break' })).not.toBeInTheDocument()
    })

    test('time away with no interaction is not practice: no break after an idle gap', async () => {
      const { user } = run(true)
      const start = Date.now()
      await screen.findByRole('heading', { name: 'Practice' })
      // Away for longer than the interval, then back: the clock starts again at the click.
      vi.spyOn(Date, 'now').mockReturnValue(start + Math.max(BLANK_INTERVAL_MS, IDLE_RESET_MS) + 1000)
      await user.click(await screen.findByRole('button', { name: 'Continue' }))
      expect(await screen.findByRole('heading', { name: 'Conversation' })).toBeInTheDocument()
      expect(screen.queryByRole('dialog', { name: 'Blank break' })).not.toBeInTheDocument()
    })

    test('a due break also runs between two review cards, then the next card opens', async () => {
      const cards: ReviewCardDTO[] = ['cami', 'çay', 'şeker'].map((target, i) => ({
        cardId: `${i + 1}${i + 1}${i + 1}${i + 1}${i + 1}${i + 1}${i + 1}${i + 1}-1111-4111-8111-111111111111`,
        nodeId: 'tr.a1.x',
        target,
        gloss: { en: target },
        audio: false,
        mode: 'recall',
      }))
      const reviews: SessionDTO = { ...twoSteps, steps: [{ kind: 'reviews', minutes: 5, cards }] }
      const api = createFakeApi({ startSession: async () => reviews }, { user: { ...FAKE_USER, blankBreaks: true } })
      const { user } = renderApp({ api, screens: { today: SessionRunner } })

      await user.click(await screen.findByRole('button', { name: 'Show answer' }))
      await user.click(screen.getByRole('button', { name: 'I knew it' }))
      expect(await screen.findByText('Card 2 of 3')).toBeInTheDocument()

      await user.click(screen.getByRole('button', { name: 'Show answer' }))
      practise(BLANK_INTERVAL_MS + 1000)
      await user.click(screen.getByRole('button', { name: 'I knew it' }))
      expect(await screen.findByRole('dialog', { name: 'Blank break' })).toBeInTheDocument()
      expect(api.calls.submitReview).toHaveLength(2)

      await user.click(screen.getByRole('button', { name: 'Skip break' }))
      expect(await screen.findByText('Card 3 of 3')).toBeInTheDocument()
      expect(screen.queryByRole('dialog', { name: 'Blank break' })).not.toBeInTheDocument()
    })

    test('before the interval, or with breaks off, the next step opens straight away', async () => {
      const { user } = run(true)
      await user.click(await screen.findByRole('button', { name: 'Continue' }))
      expect(await screen.findByRole('heading', { name: 'Conversation' })).toBeInTheDocument()
      expect(screen.queryByRole('dialog', { name: 'Blank break' })).not.toBeInTheDocument()
    })
  })
})
