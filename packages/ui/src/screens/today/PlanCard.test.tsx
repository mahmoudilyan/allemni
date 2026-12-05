import { screen, within } from '@testing-library/react'
import type { PlanDTO, TodayPlanDTO } from '@allemni/contract'
import { describe, expect, test } from 'vitest'
import { createFakeApi, FAKE_USER } from '../../test/fakeApi'
import { renderApp } from '../../test/renderApp'
import { CARD_A, CARD_B, PLAN_A, PLAN_B } from '../../test/today'
import { PlanCard } from './PlanCard'

function open(plan: PlanDTO, today: TodayPlanDTO, primary = true) {
  const api = createFakeApi({}, { plans: [PLAN_A, PLAN_B] })
  const screens = { today: () => <PlanCard plan={plan} today={today} primary={primary} />, session: () => <p data-testid="session" /> }
  return { ...renderApp({ api, screens }), api }
}

describe('PlanCard', () => {
  test('the head: code tile, name, the Guru, minutes and next topic; a chip per step', async () => {
    open(PLAN_A, CARD_A)
    const card = await screen.findByRole('article', { name: 'Turkish' })
    expect(within(card).getByText('TR')).toHaveClass('bg-tile-a')
    expect(card).toHaveTextContent('with Ahmet · 30 min · next: Two-way vowel harmony')
    const next = within(card).getAllByText('Two-way vowel harmony')[0]
    expect(next?.tagName).toBe('BDI')
    expect(next).toHaveAttribute('lang', 'en')
    const chips = within(within(card).getByRole('list', { name: 'Today’s steps' })).getAllByRole('listitem')
    expect(chips.map((c) => c.textContent)).toEqual([
      'Review · 14 due',
      'New topic · Two-way vowel harmony',
      'Practice · 2 topics',
      'Talk · At the café',
      'Task · Order a çay in Turkish',
    ])
  })

  test('a title only in English keeps its own language inside Arabic', async () => {
    const api = createFakeApi({}, { plans: [PLAN_A], user: { ...FAKE_USER, uiLocale: 'ar' } })
    renderApp({ api, screens: { today: () => <PlanCard plan={PLAN_A} today={CARD_A} primary /> } })
    const card = await screen.findByRole('article')
    expect(within(card).getByText('At the café')).toHaveAttribute('lang', 'en')
    expect(within(card).getAllByText('تناغم الحروف الصوتية')[0]).toHaveAttribute('lang', 'ar')
  })

  test('a long step title stays inside the card: each chip is capped at the list width', async () => {
    open(PLAN_A, CARD_A)
    const list = within(await screen.findByRole('article')).getByRole('list', { name: 'Today’s steps' })
    for (const item of within(list).getAllByRole('listitem')) expect(item).toHaveClass('max-w-full')
  })

  test('fractional minutes read as whole minutes', async () => {
    open(PLAN_A, { ...CARD_A, minutes: 16.5 })
    expect(await screen.findByRole('article')).toHaveTextContent('with Ahmet · 17 min · next:')
  })

  test('without a next topic the byline ends after the minutes', async () => {
    open(PLAN_A, { ...CARD_A, next: null })
    expect(await screen.findByRole('article')).toHaveTextContent(/with Ahmet · 30 min(?!.*next)/)
  })

  test('Start makes the plan active only when it is not, then opens its session', async () => {
    const { user, api } = open(PLAN_A, CARD_A)
    await user.click(await screen.findByRole('button', { name: 'Start session' }))
    expect(await screen.findByTestId('session')).toBeInTheDocument()
    expect(api.calls.setActivePlan).toEqual([])
  })

  test('Start on a plan not in progress switches to it first; a plain card has a secondary Start', async () => {
    const { user, api } = open(PLAN_B, CARD_B, false)
    const start = await screen.findByRole('button', { name: 'Start' })
    expect(screen.queryByRole('button', { name: 'Start session' })).not.toBeInTheDocument()
    await user.click(start)
    expect(await screen.findByTestId('session')).toBeInTheDocument()
    expect(api.calls.setActivePlan).toEqual([{ id: PLAN_B.id }])
  })

  test('done today: a Done today chip and Start still there', async () => {
    open(PLAN_A, { ...CARD_A, done: true }, false)
    const card = await screen.findByRole('article')
    expect(within(card).getByText('Done today')).toBeInTheDocument()
    expect(within(card).getByRole('button', { name: 'Start' })).toBeInTheDocument()
  })

  test('a finished plan and a plan with nothing to do have no Start', async () => {
    open(PLAN_A, { ...CARD_A, empty: 'all_mastered', steps: [] })
    expect(await screen.findByText('You’ve finished this plan.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Start/ })).not.toBeInTheDocument()
  })

  test('nothing available: says so, no Start', async () => {
    open(PLAN_A, { ...CARD_A, empty: 'nothing_available', steps: [] })
    expect(await screen.findByText('All done for now. New topics unlock when reviews come due.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Start/ })).not.toBeInTheDocument()
  })

  test('an empty graph is the card’s error line', async () => {
    open(PLAN_A, { ...CARD_A, empty: 'empty_graph', steps: [] })
    expect(await screen.findByText('Couldn’t build this plan’s session.')).toBeInTheDocument()
  })
})
