import { screen, waitFor, within } from '@testing-library/react'
import type { DraftPlanInput } from '@allemni/contract'
import { afterEach, describe, expect, test } from 'vitest'
import { createFakeApi, FAKE_USER } from '../../test/fakeApi'
import { FAKE_GURUS } from '../../test/gurus'
import { renderApp } from '../../test/renderApp'
import { Today } from './Today'

afterEach(() => {
  document.documentElement.lang = ''
  document.documentElement.dir = ''
})

const GERMAN: DraftPlanInput = {
  kind: 'language', language: 'de', start: { mode: 'new' }, targetLevel: 'B1', explanationLocale: 'en', nativeLanguage: 'en', minutesPerDay: 20,
}
const GO: DraftPlanInput = { kind: 'topic', topic: 'Backend engineering with Go', depth: 'applied', explanationLocale: 'en', nativeLanguage: 'en', minutesPerDay: 20 }

async function withDraft(input: DraftPlanInput, o: { surface?: 'desktop' | 'phone'; arabic?: boolean; noPlan?: boolean } = {}) {
  const user = o.arabic ? { ...FAKE_USER, uiLocale: 'ar' as const } : FAKE_USER
  const api = createFakeApi({}, { gurus: FAKE_GURUS, ai: 'ready', user, ...(o.noPlan && { plans: [] }) })
  await api.draftPlan(input)
  return { ...renderApp({ api, surface: o.surface, screens: { today: Today } }), api }
}

describe('DraftCard', () => {
  test('Today shows a plan being written, its steps live, and Open reopens it at Draft', async () => {
    const { api, user } = await withDraft(GERMAN)
    const card = within(await screen.findByRole('region', { name: 'Lale is writing your German plan' }))
    expect(card.getByRole('heading', { level: 3, name: 'Reading sources' })).toBeInTheDocument()
    await api.drafts.step()
    expect(await card.findByText('3 sources (2 checked)')).toBeInTheDocument()
    await user.click(card.getByRole('button', { name: 'Open' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByRole('heading', { level: 2, name: 'Draft' })).toBeInTheDocument()
    expect(within(dialog).getByRole('listitem', { current: 'step' })).toHaveTextContent('Draft')
  })

  test('a ready draft says it is ready to review, and a topic is named by its topic', async () => {
    const { api } = await withDraft(GO)
    await api.drafts.finish()
    expect(await screen.findByRole('region', { name: 'Your Backend engineering with Go plan is ready to review' })).toBeInTheDocument()
  })

  test('a first plan being written shows on the empty Today too', async () => {
    await withDraft(GERMAN, { noPlan: true })
    expect(await screen.findByRole('region', { name: 'Lale is writing your German plan' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Create your first plan' })).toBeInTheDocument()
  })

  test('the phone shows no drafts: plans are written on the Mac', async () => {
    const { api } = await withDraft(GERMAN, { surface: 'phone' })
    await screen.findByRole('button', { name: 'Start session' })
    await waitFor(() => expect(api.calls.listPlanDrafts).toEqual([]))
    expect(screen.queryByRole('region', { name: /is writing your/ })).not.toBeInTheDocument()
  })

  test('Arabic', async () => {
    await withDraft(GERMAN, { arabic: true })
    expect(await screen.findByRole('region', { name: 'Lale يكتب خطتك الألمانية' })).toBeInTheDocument()
  })
})
