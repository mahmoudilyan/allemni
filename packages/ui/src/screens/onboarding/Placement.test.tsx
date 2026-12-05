import type { PlacementStepDTO, AllemniApi } from '@allemni/contract'
import { fireEvent, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import arOnboarding from '../../../messages/ar/onboarding.json'
import enOnboarding from '../../../messages/en/onboarding.json'
import { createFakeApi, FAKE_USER } from '../../test/fakeApi'
import { renderApp } from '../../test/renderApp'
import { Placement } from './Placement'

afterEach(() => {
  document.documentElement.lang = ''
  document.documentElement.dir = ''
})

const PLACEMENT_ID = '00000000-0000-4000-8000-0000000000aa'

const A1: PlacementStepDTO = {
  kind: 'level',
  placementId: PLACEMENT_ID,
  level: 'A1',
  levelIndex: 0,
  levelCount: 2,
  items: [
    { id: 'A1:greet:0', nodeId: 'greet', level: 'A1', mode: 'recognize', prompt: 'merhaba', options: ['goodbye', 'hello', 'thanks', 'yes'] },
    { id: 'A1:thanks:0', nodeId: 'thanks', level: 'A1', mode: 'produce', prompt: 'thank you' },
  ],
}

const DONE: PlacementStepDTO = { kind: 'done', placementId: PLACEMENT_ID, assumedCount: 5, stoppedAt: 'A2' }

function renderPlacement(overrides: Partial<AllemniApi> = {}, opts: { arabic?: boolean } = {}) {
  const onSkip = vi.fn()
  const onDone = vi.fn()
  const user = opts.arabic ? { ...FAKE_USER, uiLocale: 'ar' as const, explanationLocale: 'ar' as const } : FAKE_USER
  const api = createFakeApi({ startPlacement: async () => A1, answerPlacement: async () => DONE, ...overrides }, { user })
  const rendered = renderApp({ api, screens: { today: () => <Placement onSkip={onSkip} onDone={onDone} /> } })
  return { ...rendered, onSkip, onDone }
}

function flatten(value: unknown, prefix = ''): [string, string][] {
  if (typeof value === 'string') return [[prefix, value]]
  return Object.entries(value as Record<string, unknown>).flatMap(([k, v]) => flatten(v, prefix ? `${prefix}.${k}` : k))
}

describe('Placement', () => {
  test('one item per screen with a level progress line; Enter submits a produce answer', async () => {
    const { user, api } = renderPlacement()
    await user.click(await screen.findByRole('button', { name: 'Take the check' }))

    expect(await screen.findByText('A1 · 1 of 2')).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /hello/ }))

    expect(await screen.findByText('A1 · 2 of 2')).toBeInTheDocument()
    const answer = screen.getByRole('textbox', { name: 'Your answer in Turkish' })
    expect(answer).toHaveFocus()
    await user.type(answer, '  teşekkürler{Enter}')

    expect(api.calls.answerPlacement).toEqual([{ placementId: PLACEMENT_ID, answers: { 'A1:greet:0': 'hello', 'A1:thanks:0': 'teşekkürler' } }])
  })

  test('keys 1–4 choose an option', async () => {
    const { user } = renderPlacement()
    await user.click(await screen.findByRole('button', { name: 'Take the check' }))
    await screen.findByText('A1 · 1 of 2')

    await user.keyboard('2')

    expect(await screen.findByText('A1 · 2 of 2')).toBeInTheDocument()
  })

  test('an Arabic keyboard layout picks options by the physical digit key', async () => {
    const { user, api } = renderPlacement()
    await user.click(await screen.findByRole('button', { name: 'Take the check' }))
    await screen.findByText('A1 · 1 of 2')

    // The Arabic layout types ٢ on the Digit2 key.
    fireEvent.keyDown(document.body, { key: '٢', code: 'Digit2' })

    expect(await screen.findByText('A1 · 2 of 2')).toBeInTheDocument()
    await user.type(screen.getByRole('textbox'), 'x{Enter}')
    expect(api.calls.answerPlacement).toEqual([{ placementId: PLACEMENT_ID, answers: { 'A1:greet:0': 'hello', 'A1:thanks:0': 'x' } }])
  })

  test('skip calls onSkip, before and during the check', async () => {
    const { user, onSkip, api } = renderPlacement()
    await user.click(await screen.findByRole('button', { name: 'Start from the beginning' }))
    expect(onSkip).toHaveBeenCalledTimes(1)

    await user.click(screen.getByRole('button', { name: 'Take the check' }))
    await screen.findByText('A1 · 1 of 2')
    await user.click(screen.getByRole('button', { name: 'Start from the beginning' }))
    expect(onSkip).toHaveBeenCalledTimes(2)
    expect(api.calls.answerPlacement).toEqual([])
  })

  test('the result says where you start and counts topics to review, never "mastered"', async () => {
    for (const [key, text] of flatten(enOnboarding.placement)) {
      if (key.startsWith('result')) expect(text, key).not.toMatch(/master/i)
    }
    const { user, onDone } = renderPlacement({ startPlacement: async () => DONE })
    await user.click(await screen.findByRole('button', { name: 'Take the check' }))

    expect(await screen.findByRole('heading', { level: 1, name: 'Your starting point' })).toBeInTheDocument()
    expect(screen.getByText('You start at level A2.')).toBeInTheDocument()
    expect(screen.getByText(/5 topics you already know are marked to review/)).toBeInTheDocument()
    expect(document.body).not.toHaveTextContent(/master/i)

    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  test('in Arabic, Turkish text carries lang="tr" and dir="ltr"; glosses carry lang="ar"', async () => {
    const ar = arOnboarding.placement
    const { user } = renderPlacement({}, { arabic: true })
    await user.click(await screen.findByRole('button', { name: ar.take }))

    const prompt = await screen.findByText('merhaba')
    expect(prompt).toHaveAttribute('lang', 'tr')
    expect(prompt).toHaveAttribute('dir', 'ltr')
    const options = within(screen.getByRole('group', { name: ar.item.options }))
    expect(options.getByText('hello')).toHaveAttribute('lang', 'ar')

    await user.click(options.getByRole('button', { name: /hello/ }))
    const answer = await screen.findByRole('textbox')
    expect(answer).toHaveAttribute('lang', 'tr')
    expect(answer).toHaveAttribute('dir', 'ltr')
  })

  test('a double Enter on the last item submits once', async () => {
    let finish: (s: PlacementStepDTO) => void = () => {}
    const { user, api } = renderPlacement({ answerPlacement: () => new Promise<PlacementStepDTO>((resolve) => (finish = resolve)) })
    await user.click(await screen.findByRole('button', { name: 'Take the check' }))
    await user.click(await screen.findByRole('button', { name: /hello/ }))

    await user.type(await screen.findByRole('textbox'), 'teşekkürler{Enter}{Enter}')

    expect(api.calls.answerPlacement).toHaveLength(1)
    finish(DONE)
    expect(await screen.findByRole('heading', { level: 1, name: 'Your starting point' })).toBeInTheDocument()
  })

  test('an empty answer asks for one instead of moving on', async () => {
    const { user } = renderPlacement()
    await user.click(await screen.findByRole('button', { name: 'Take the check' }))
    await user.click(await screen.findByRole('button', { name: 'I don’t know' }))

    const answer = await screen.findByRole('textbox')
    await user.type(answer, '{Enter}')

    expect(answer).toHaveAttribute('aria-invalid', 'true')
    expect(answer).toHaveAccessibleDescription('Write an answer, or choose I don’t know.')
    expect(screen.getByText('A1 · 2 of 2')).toBeInTheDocument()
  })

  test('a failed save keeps the answers and retries them', async () => {
    let fail = true
    const { user, api } = renderPlacement({
      answerPlacement: async () => {
        if (fail) throw new Error('offline')
        return DONE
      },
    })
    await user.click(await screen.findByRole('button', { name: 'Take the check' }))
    await user.click(await screen.findByRole('button', { name: 'I don’t know' }))
    await user.type(await screen.findByRole('textbox'), 'teşekkürler{Enter}')

    expect(await screen.findByText('Couldn’t save your answers. Try again.')).toBeInTheDocument()
    fail = false
    await user.click(screen.getByRole('button', { name: 'Try again' }))

    expect(await screen.findByRole('heading', { level: 1, name: 'Your starting point' })).toBeInTheDocument()
    expect(api.calls.answerPlacement).toEqual([
      { placementId: PLACEMENT_ID, answers: { 'A1:greet:0': '', 'A1:thanks:0': 'teşekkürler' } },
      { placementId: PLACEMENT_ID, answers: { 'A1:greet:0': '', 'A1:thanks:0': 'teşekkürler' } },
    ])
  })
})
