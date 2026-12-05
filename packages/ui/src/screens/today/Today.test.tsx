import { screen, waitFor, within } from '@testing-library/react'
import type { PlanDTO, AllemniApi, TodayDTO } from '@allemni/contract'
import { afterEach, describe, expect, test } from 'vitest'
import { createFakeApi, FAKE_USER } from '../../test/fakeApi'
import { FAKE_GURUS } from '../../test/gurus'
import { renderApp } from '../../test/renderApp'
import { CARD_A, CARD_B, CARD_C, PLAN_A, PLAN_B, PLAN_C, SATURDAY } from '../../test/today'

afterEach(() => {
  document.documentElement.lang = ''
  document.documentElement.dir = ''
})

const markers = { session: () => <p data-testid="session" />, plan: () => <p data-testid="plan" />, progress: () => <p data-testid="progress" /> }

function open(today: TodayDTO = SATURDAY, o: { plans?: PlanDTO[]; overrides?: Partial<AllemniApi>; arabic?: boolean } = {}) {
  const user = o.arabic ? { ...FAKE_USER, uiLocale: 'ar' as const, weekStart: 'sat' as const } : FAKE_USER
  const api = createFakeApi({ getToday: async () => today, ...o.overrides }, { plans: o.plans ?? [PLAN_A, PLAN_B, PLAN_C], user, gurus: FAKE_GURUS })
  return { ...renderApp({ api, screens: markers }), api }
}

const main = () => within(screen.getByRole('main'))
// The whole text of one paragraph, across the <bdi> pieces that isolate numbers.
const whole = (text: string | RegExp) => (_: string, el: Element | null) =>
  el?.tagName === 'P' && (typeof text === 'string' ? el.textContent === text : text.test(el.textContent ?? ''))
const cards = async (name = 'Today') => {
  const list = await main().findByRole('region', { name })
  return within(list).getAllByRole('article')
}

describe('Today', () => {
  test('Saturday: the header sums today’s plans; one card per plan on today, in order; the first is raised with the one primary', async () => {
    open()
    expect(await main().findByRole('heading', { level: 1, name: /^Good (morning|afternoon|evening), Mahmoud$/ })).toBeInTheDocument()
    expect(await main().findByText(whole('Saturday · 2 plans today · about 50 min'))).toBeInTheDocument()

    const [a, b, ...rest] = await cards()
    expect(rest).toEqual([])
    expect(a).toHaveAccessibleName('Turkish')
    expect(b).toHaveAccessibleName('Backend with Go')
    expect(a).toHaveClass('shadow-raised')
    expect(b).not.toHaveClass('shadow-raised')
    expect(within(a as HTMLElement).getByRole('button', { name: 'Start session' })).toBeInTheDocument()
    expect(within(b as HTMLElement).getByRole('button', { name: 'Start' })).toBeInTheDocument()
    expect(main().getAllByRole('button', { name: 'Start session' })).toHaveLength(1)

    const later = main().getByRole('region', { name: 'Not today' })
    expect(later).toHaveTextContent('Turkish for work')
    expect(later).toHaveTextContent('Sun · 6 cards waiting')
    expect(within(later).getByText('Tomorrow')).toBeInTheDocument()
    expect(later).not.toHaveTextContent('Backend with Go')
  })

  test('a plan done today: the next plan is raised with the primary; the done one says so and still offers Start', async () => {
    open({ ...SATURDAY, plans: [{ ...CARD_A, done: true }, CARD_B, CARD_C], minutes: 20 })
    const [a, b] = await cards()
    expect(within(a as HTMLElement).getByText('Done today')).toBeInTheDocument()
    expect(within(a as HTMLElement).getByRole('button', { name: 'Start' })).toBeInTheDocument()
    expect(a).not.toHaveClass('shadow-raised')
    expect(b).toHaveClass('shadow-raised')
    expect(within(b as HTMLElement).getByRole('button', { name: 'Start session' })).toBeInTheDocument()
    expect(main().getByText(whole('Saturday · 1 plan today · about 20 min'))).toBeInTheDocument()
  })

  test('every plan on today done: the header says so, and no card has the primary', async () => {
    open({ ...SATURDAY, plans: [{ ...CARD_A, done: true }, { ...CARD_B, done: true }, CARD_C], minutes: 0, due: 0 })
    expect(await main().findByText('Saturday · all done for today')).toBeInTheDocument()
    expect(main().queryByRole('button', { name: 'Start session' })).not.toBeInTheDocument()
    expect(main().getAllByRole('button', { name: 'Start' })).toHaveLength(2)
  })

  test('over 90 minutes: a gentle note, and Change days opens the last of today’s plans', async () => {
    const { user, api } = open({ ...SATURDAY, minutes: 95 })
    const note = await main().findByText(whole(/^About 95 min today is a lot\./))
    await user.click(within(note.parentElement as HTMLElement).getByRole('button', { name: 'Change days' }))
    expect(await screen.findByTestId('plan')).toBeInTheDocument()
    expect(api.calls.setActivePlan).toEqual([{ id: PLAN_B.id }])
  })

  test('90 minutes or less: no note', async () => {
    open()
    await cards()
    expect(main().queryByText(whole(/is a lot/))).not.toBeInTheDocument()
  })

  test('no plan on today: says so, and Not today lists every plan, each one startable', async () => {
    const off = { ...SATURDAY, plans: [{ ...CARD_A, today: false }, { ...CARD_B, today: false }, CARD_C], minutes: 0, due: 0 }
    const { user, api } = open(off)
    expect(await main().findByText('Nothing scheduled today. Any plan below can still be started.')).toBeInTheDocument()
    expect(main().getByText('Saturday · nothing scheduled today')).toBeInTheDocument()
    const later = main().getByRole('region', { name: 'Not today' })
    expect(within(later).getAllByRole('button', { name: /^Start / }).map((b) => b.getAttribute('aria-label'))).toEqual([
      'Start Turkish',
      'Start Backend with Go',
      'Start Turkish for work',
    ])
    expect(main().queryByRole('button', { name: 'Start session' })).not.toBeInTheDocument()
    await user.click(within(later).getByRole('button', { name: 'Start Backend with Go' }))
    expect(await screen.findByTestId('session')).toBeInTheDocument()
    expect(api.calls.setActivePlan).toEqual([{ id: PLAN_B.id }])
  })

  test('Start on a card makes that plan the one in progress, then opens its session', async () => {
    const { user, api } = open()
    const [, b] = await cards()
    await user.click(within(b as HTMLElement).getByRole('button', { name: 'Start' }))
    expect(await screen.findByTestId('session')).toBeInTheDocument()
    expect(api.calls.setActivePlan).toEqual([{ id: PLAN_B.id }])
  })

  test('the rhythm lists every plan in order', async () => {
    open()
    const rhythm = await main().findByRole('table', { name: 'This week’s rhythm' })
    expect(within(rhythm).getAllByRole('rowheader').map((r) => r.textContent)).toEqual(['TRTurkish', 'GOBackend with Go', 'TRTurkish for work'])
  })

  test('drafts being written stay on Today', async () => {
    const api = createFakeApi({ getToday: async () => SATURDAY }, { plans: [PLAN_A, PLAN_B, PLAN_C], gurus: FAKE_GURUS, ai: 'ready' })
    await api.draftPlan({ kind: 'language', language: 'de', start: { mode: 'new' }, targetLevel: 'B1', explanationLocale: 'en', nativeLanguage: 'en', minutesPerDay: 20 })
    renderApp({ api, screens: markers })
    expect(await main().findByRole('region', { name: 'Lale is writing your German plan' })).toBeInTheDocument()
  })

  test('a plan that is not in progress still shows its setup', async () => {
    const { api } = open(SATURDAY, {
      overrides: {
        getPlanSetup: async (i) => (i?.planId === PLAN_B.id ? { planId: PLAN_B.id, steps: [{ id: 'match', status: 'running', done: 1, total: 4 }] } : null),
      },
    })
    expect(await main().findByRole('region', { name: 'Setting up your plan' })).toBeInTheDocument()
    expect(api.calls.getPlanSetup).toEqual(expect.arrayContaining([{ planId: PLAN_A.id }, { planId: PLAN_B.id }, { planId: PLAN_C.id }]))
  })

  test('the phrase of the day comes from the first language plan on today', async () => {
    const { api } = open({ ...SATURDAY, plans: [CARD_B, CARD_C, CARD_A] }, { plans: [PLAN_B, PLAN_C, PLAN_A] })
    await cards()
    await waitFor(() => expect(api.calls.getPhraseOfTheDay).toEqual([{ planId: PLAN_A.id }]))
  })

  test('a topic-only learner has no phrase of the day', async () => {
    const { api } = open({ ...SATURDAY, plans: [CARD_B], minutes: 20 }, { plans: [PLAN_B] })
    await cards()
    expect(api.calls.getPhraseOfTheDay).toEqual([])
  })

  test('Today composes no session and has no level panel', async () => {
    const { api } = open()
    await cards()
    expect(api.calls.startSession).toEqual([])
    expect(api.calls.getRoadmap).toEqual([])
    expect(main().queryByRole('progressbar')).not.toBeInTheDocument()
  })

  test('with no plan, Today asks for one and never starts a session', async () => {
    const { user } = open({ weekday: 5, plans: [], minutes: 0, due: 0 }, { plans: [] })
    expect(await main().findByRole('heading', { name: 'Create your first plan' })).toBeInTheDocument()
    expect(main().queryByRole('button', { name: 'Start session' })).not.toBeInTheDocument()
    await user.click(main().getByRole('button', { name: 'New plan' }))
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
  })

  test('a ready weekly review is linked from Today', async () => {
    const base = createFakeApi()
    const { user } = open(SATURDAY, {
      overrides: {
        async getWeeklyReview() {
          return { ...(await base.getWeeklyReview()), suggestions: [{ id: 's1', kind: 'minutes', minutesPerDay: 30, reason: 'behind', decision: null }] }
        },
      },
    })
    await user.click(await main().findByRole('button', { name: 'Open weekly review' }))
    expect(await screen.findByTestId('progress')).toBeInTheDocument()
  })

  test('Arabic: the header, the cards and the week from Saturday, Latin digits isolated', async () => {
    open(SATURDAY, { arabic: true })
    expect(await main().findByRole('heading', { level: 1, name: /(صباح|مساء) الخير يا Mahmoud/ })).toBeInTheDocument()
    const header = await main().findByText((_, el) => el?.tagName === 'P' && /^السبت · /.test(el.textContent ?? ''))
    expect(header).toHaveTextContent('السبت · خطتان اليوم · نحو 50 دقيقة')
    expect(within(header).getAllByText('50')[0]?.tagName).toBe('BDI')
    expect(main().getByRole('button', { name: 'ابدأ الجلسة' })).toBeInTheDocument()
    const rhythm = main().getByRole('table', { name: 'إيقاع هذا الأسبوع' })
    expect(within(rhythm).getAllByRole('columnheader')[1]).toHaveTextContent(new Intl.DateTimeFormat('ar', { weekday: 'short', timeZone: 'UTC' }).format(new Date('2026-11-21T12:00:00Z')))
  })

  test('at phone width the rhythm’s names truncate and a card’s Start goes full width', async () => {
    open(SATURDAY, { arabic: true })
    const rhythm = await main().findByRole('table')
    const name = within(rhythm).getAllByRole('rowheader')[0]?.querySelector('.truncate')
    expect(name).not.toBeNull()
    const [a] = await cards('اليوم')
    expect(within(a as HTMLElement).getByRole('button', { name: 'ابدأ الجلسة' })).toHaveClass('max-desk:w-full')
  })
})

