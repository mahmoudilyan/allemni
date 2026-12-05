import type { AppEvent, PlanSetupDTO, SetupStepDTO, AllemniApi } from '@allemni/contract'
import { act, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, test } from 'vitest'
import { createFakeApi, FAKE_PLAN, FAKE_USER } from '../../test/fakeApi'
import { renderApp } from '../../test/renderApp'

const PLAN = FAKE_PLAN.id
const YTDLP_DONE: SetupStepDTO = { id: 'ytdlp', status: 'done' }
const YTDLP_FAILED: SetupStepDTO = { id: 'ytdlp', status: 'failed', error: 'network' }
const CHANNELS_DONE: SetupStepDTO = { id: 'channels', status: 'done', done: 4, total: 4 }
const TATOEBA_DONE: SetupStepDTO = { id: 'tatoeba', status: 'done' }
const TATOEBA_OFF: SetupStepDTO = { id: 'tatoeba', status: 'skipped', error: 'off' }
const MATCH_PENDING: SetupStepDTO = { id: 'match', status: 'pending' }
const RUNNING: SetupStepDTO[] = [YTDLP_DONE, { id: 'channels', status: 'running', done: 1, total: 4 }, { id: 'tatoeba', status: 'pending' }, MATCH_PENDING]
const FAILED: SetupStepDTO[] = [
  YTDLP_FAILED,
  { id: 'channels', status: 'failed', error: 'yt_dlp_missing' },
  TATOEBA_DONE,
  { id: 'match', status: 'done', done: 57, total: 57 },
]
const DONE: SetupStepDTO[] = [YTDLP_DONE, CHANNELS_DONE, TATOEBA_OFF, { id: 'match', status: 'done', done: 57, total: 57 }]

function open(overrides: Partial<AllemniApi>, o: { arabic?: boolean; surface?: 'desktop' | 'phone' } = {}) {
  const listeners = new Set<(e: AppEvent) => void>()
  const user = o.arabic ? { ...FAKE_USER, uiLocale: 'ar' as const } : FAKE_USER
  const api = Object.assign(createFakeApi(overrides, { user }), {
    onEvent(listener: (e: AppEvent) => void) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
  })
  /** React Query hands the new data to the card on a timer, so this waits a tick. */
  const emit = (steps: SetupStepDTO[], goalId = PLAN) =>
    act(async () => {
      for (const listener of listeners) listener({ type: 'plan.setup', goalId, steps })
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
  return { ...renderApp({ api, surface: o.surface }), api, emit }
}

const setup = (steps: SetupStepDTO[]): PlanSetupDTO => ({ planId: PLAN, steps })
const card = () => screen.findByRole('region', { name: 'Setting up your plan' })
const rows = (region: HTMLElement) => within(region).getAllByRole('listitem').map((li) => li.textContent)

describe('SetupCard', () => {
  test('lists every step with its state, and progress for the running one', async () => {
    open({ getPlanSetup: async () => setup(RUNNING) })
    const region = await card()
    expect(rows(region)).toEqual([
      'YouTube toolDoneReady',
      'Suggested channelsIn progressIndexing 4 channels · 1 of 4 ready',
      'Example sentencesWaitingWaiting to start',
      'Clips for your lessonsWaitingWaiting to start',
    ])
    expect(within(region).getByRole('progressbar', { name: 'Suggested channels' })).toHaveAttribute('aria-valuenow', '25')
    expect(within(region).queryByRole('button', { name: 'Try again' })).toBeNull()
  })

  test('a failed step says why, and Try again asks the Mac to retry', async () => {
    let current = setup(FAILED)
    const { api, user } = open({
      getPlanSetup: async () => current,
      retryPlanSetup: async () => (current = setup([{ id: 'ytdlp', status: 'pending' }, { id: 'channels', status: 'pending' }, TATOEBA_DONE, { id: 'match', status: 'pending' }])),
    })
    const region = await card()
    expect(within(region).getByText('Couldn’t get the YouTube tool (network)')).toBeInTheDocument()
    expect(within(region).getByText('Couldn’t index the channels (no YouTube tool)')).toBeInTheDocument()
    expect(within(region).getByText('Matched clips to 57 lessons')).toBeInTheDocument()

    await user.click(within(region).getByRole('button', { name: 'Try again' }))
    expect(api.calls.retryPlanSetup).toEqual([{ planId: PLAN }])
    expect(api.calls.getPlanSetup).toContainEqual({ planId: PLAN })
    expect(await within(region).findAllByText('Waiting to start')).toHaveLength(3)
    expect(within(region).queryByRole('button', { name: 'Try again' })).toBeNull()
  })

  test('updates live from the Mac, then hides with a note once everything is done', async () => {
    const { emit } = open({ getPlanSetup: async () => setup(RUNNING) })
    const region = await card()
    await emit([YTDLP_DONE, CHANNELS_DONE, { id: 'tatoeba', status: 'running' }, MATCH_PENDING])
    expect(rows(region)[1]).toBe('Suggested channelsDone4 channels ready')
    // Another plan's progress is not this card's.
    await emit(DONE, '00000000-0000-4000-8000-0000000000ff')
    expect(rows(region)[2]).toBe('Example sentencesIn progressDownloading Tatoeba sentences')
    await emit([YTDLP_DONE, CHANNELS_DONE, TATOEBA_OFF, { id: 'match', status: 'running', total: 57 }])
    expect(rows(region)[3]).toBe('Clips for your lessonsIn progressMatching clips to 57 lessons')

    await emit(DONE)
    expect(screen.queryByRole('region', { name: 'Setting up your plan' })).toBeNull()
    expect(screen.getByText('Your lessons now include real clips').closest('[role="status"]')).not.toBeNull()
  })

  test('a setup already done shows nothing', async () => {
    const { api } = open({ getPlanSetup: async () => setup(DONE) })
    await screen.findByRole('heading', { level: 1 })
    await waitFor(() => expect(api.calls.getPlanSetup.length).toBeGreaterThan(0))
    await act(async () => undefined)
    expect(screen.queryByRole('region', { name: 'Setting up your plan' })).toBeNull()
    expect(screen.queryByText('Your lessons now include real clips')).toBeNull()
  })

  test('skipped steps say why; the phone shows the setup but cannot retry it', async () => {
    open({
      getPlanSetup: async () => setup([YTDLP_FAILED, { id: 'channels', status: 'skipped', error: 'no_channels_for_language' }, TATOEBA_OFF, MATCH_PENDING]),
    }, { surface: 'phone' })
    const region = await card()
    expect(within(region).getByText('No suggested channels for this language yet')).toBeInTheDocument()
    expect(within(region).getByText('Off for this plan')).toBeInTheDocument()
    expect(within(region).queryByRole('button', { name: 'Try again' })).toBeNull()
  })

  test('reads in Arabic', async () => {
    open({ getPlanSetup: async () => setup(RUNNING) }, { arabic: true })
    const region = await screen.findByRole('region', { name: 'تجهيز خطتك' })
    expect(within(region).getByText('فهرسة 4 قنوات · 1 من 4 جاهزة')).toBeInTheDocument()
  })
})
