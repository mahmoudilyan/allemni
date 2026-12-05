import { screen, within } from '@testing-library/react'
import type { SuggestionDTO, AllemniApi, WeeklyReviewDTO } from '@allemni/contract'
import { describe, expect, test } from 'vitest'
import { createFakeApi } from '../../test/fakeApi'
import { renderApp } from '../../test/renderApp'

const SUGGESTION: SuggestionDTO = { id: 'minutes-30', kind: 'minutes', minutesPerDay: 30, reason: 'You are behind your deadline.', decision: null }

const REVIEW: WeeklyReviewDTO = {
  week: '2026-W46',
  pace: { status: 'behind', requiredPerWeek: 4, actualPerWeek: 2.5, remaining: 18, projectedFinish: null },
  summary: { text: 'You kept a steady review habit this week.', lang: 'en', fallback: false, source: 'generated' },
  suggestions: [SUGGESTION],
}

async function openWeekly(overrides: Partial<AllemniApi> = {}) {
  const api = createFakeApi({ getWeeklyReview: async () => REVIEW, ...overrides })
  const rendered = renderApp({ api })
  const nav = await screen.findByRole('navigation')
  await rendered.user.click(within(nav).getByRole('button', { name: 'Progress' }))
  const region = within(await screen.findByRole('region', { name: 'This week' }))
  return { ...rendered, api, region }
}

describe('Weekly review', () => {
  test('Accept calls decideSuggestion once, even on a double click', async () => {
    const { region, user, api } = await openWeekly({
      decideSuggestion: async ({ accept }) => ({
        ...REVIEW,
        suggestions: [{ ...SUGGESTION, decision: accept ? 'accepted' : 'dismissed' }],
      }),
    })
    await user.dblClick(await region.findByRole('button', { name: 'Accept' }))

    expect(api.calls.decideSuggestion).toEqual([{ week: '2026-W46', id: 'minutes-30', accept: true }])
    expect(await region.findByText('Accepted')).toBeInTheDocument()
    expect(region.queryByRole('button', { name: 'Accept' })).toBeNull()
  })

  test('Dismiss sends accept: false', async () => {
    const { region, user, api } = await openWeekly()
    await user.click(await region.findByRole('button', { name: 'Dismiss' }))
    expect(api.calls.decideSuggestion).toEqual([{ week: '2026-W46', id: 'minutes-30', accept: false }])
  })

  test('shows pace numbers and the AI summary in its language', async () => {
    const { region } = await openWeekly()
    expect(await region.findByText('You kept a steady review habit this week.')).toHaveAttribute('lang', 'en')
    expect(region.getByText('2.5')).toBeInTheDocument()
    expect(region.getByText('4')).toBeInTheDocument()
    expect(region.getByText('18')).toBeInTheDocument()
    expect(region.getByText('Practice 30 minutes a day')).toBeInTheDocument()
  })

  test('without AI, pace numbers still show and there is no summary', async () => {
    const { region } = await openWeekly({ getWeeklyReview: async () => ({ ...REVIEW, summary: null, suggestions: [] }) })
    expect(await region.findByText('18')).toBeInTheDocument()
    expect(region.queryByText('You kept a steady review habit this week.')).toBeNull()
    expect(region.queryByRole('button', { name: 'Accept' })).toBeNull()
  })
})
