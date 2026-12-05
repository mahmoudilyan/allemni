import type { GetWatchFeedInput, PlanSetupDTO, RoadmapDTO, WatchFeedDTO, WatchItemDTO } from '@allemni/contract'
import { screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, test } from 'vitest'
import { createFakeApi, FAKE_PLAN } from '../../test/fakeApi'
import { renderApp } from '../../test/renderApp'
import { Watch } from './Watch'

afterEach(() => {
  document.documentElement.lang = ''
  document.documentElement.dir = ''
})

const node = (nodeId: string, en: string, level = 'A1') => ({ nodeId, title: { en }, type: 'vocab_set' as const, level, verified: false })

const ROADMAP: RoadmapDTO = {
  targetLevel: 'A2',
  levels: [
    { level: 'A1', nodes: [{ ...node('tr.a1.vocab.ev', 'At home'), status: 'learning' }, { ...node('tr.a1.vocab.cafe', 'At the café'), status: 'available' }] },
    { level: 'A2', nodes: [{ ...node('tr.a2.vocab.is', 'At work', 'A2'), status: 'locked' }] },
  ],
}

const item = (videoId: string, text: string, nodeId = 'tr.a1.vocab.ev', level = 'A1'): WatchItemDTO => ({
  clip: { videoId, title: `Video ${videoId}`, startMs: 1_000, endMs: 4_000, text, auto: false },
  nodeId,
  nodeTitle: { en: ROADMAP.levels.flatMap((l) => l.nodes).find((n) => n.nodeId === nodeId)?.title.en ?? '' },
  level,
})

const PAGE_1: WatchFeedDTO = { items: [item('video000001', 'Evde kimse yok'), item('video000002', 'Ev çok güzel')], next: '2' }
const PAGE_2: WatchFeedDTO = { items: [item('video000003', 'Bir çay lütfen', 'tr.a1.vocab.cafe')], next: null }

const setupOf = (steps: PlanSetupDTO['steps']): PlanSetupDTO => ({ planId: FAKE_PLAN.id, steps })
const DONE_NO_CHANNELS = setupOf([
  { id: 'ytdlp', status: 'done' },
  { id: 'channels', status: 'skipped', error: 'no_channels_for_language' },
  { id: 'tatoeba', status: 'done' },
  { id: 'match', status: 'done', done: 0 },
])

function run(overrides: Parameters<typeof createFakeApi>[0] = {}) {
  const api = createFakeApi({
    getRoadmap: async () => ROADMAP,
    getWatchFeed: async (i: GetWatchFeedInput) => (i.cursor === '2' ? PAGE_2 : PAGE_1),
    ...overrides,
  })
  return renderApp({ api, screens: { today: Watch } })
}

describe('Watch', () => {
  test('lists the plan’s clips as cards, with nothing loaded from YouTube before Play', async () => {
    run()
    const main = screen.getByRole('main')
    expect(await within(main).findByRole('heading', { level: 1, name: 'Watch' })).toBeInTheDocument()
    expect(await within(main).findAllByRole('button', { name: 'Play clip' })).toHaveLength(2)
    expect(document.querySelector('iframe')).toBeNull()
  })

  test('a word in a caption opens its lookup', async () => {
    const { user, api } = run()
    const [caption] = await screen.findAllByRole('group', { name: 'Caption' })
    await user.click(within(caption as HTMLElement).getByRole('button', { name: 'kimse' }))
    expect(api.calls.lookupWord).toEqual([{ word: 'kimse' }])
  })

  test('the level tabs and the topic select change the query', async () => {
    const { user, api } = run()
    await screen.findAllByRole('button', { name: 'Play clip' })
    expect(api.calls.getWatchFeed[0]).toEqual({})

    await user.click(screen.getByRole('radio', { name: 'A2' }))
    await waitFor(() => expect(api.calls.getWatchFeed.at(-1)).toEqual({ level: 'A2' }))

    await user.click(screen.getByRole('radio', { name: 'All levels' }))
    await user.selectOptions(screen.getByRole('combobox', { name: 'Topic' }), 'At the café')
    await waitFor(() => expect(api.calls.getWatchFeed.at(-1)).toEqual({ nodeId: 'tr.a1.vocab.cafe' }))
  })

  test('the topic list follows the chosen level', async () => {
    const { user } = run()
    const topic = await screen.findByRole('combobox', { name: 'Topic' })
    await waitFor(() => expect(within(topic).getAllByRole('option').map((o) => o.textContent)).toEqual(['All topics', 'At home', 'At the café', 'At work']))
    await user.click(screen.getByRole('radio', { name: 'A2' }))
    expect(within(topic).getAllByRole('option').map((o) => o.textContent)).toEqual(['All topics', 'At work'])
  })

  test('Load more fetches the next page by its cursor', async () => {
    const { user, api } = run()
    await user.click(await screen.findByRole('button', { name: 'Load more' }))
    expect(await screen.findByText('Video video000003')).toBeInTheDocument()
    expect(api.calls.getWatchFeed.at(-1)).toEqual({ cursor: '2' })
    expect(screen.getAllByRole('button', { name: 'Play clip' })).toHaveLength(3)
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument()
  })

  describe('with no clips', () => {
    const none = async (): Promise<WatchFeedDTO> => ({ items: [], next: null })

    test('while the plan is still setting up, its setup card says how far it got', async () => {
      run({
        getWatchFeed: none,
        getPlanSetup: async () => setupOf([
          { id: 'ytdlp', status: 'done' },
          { id: 'channels', status: 'running', done: 1, total: 3 },
          { id: 'tatoeba', status: 'pending' },
          { id: 'match', status: 'pending' },
        ]),
      })
      expect(await screen.findByRole('region', { name: 'Setting up your plan' })).toBeInTheDocument()
      expect(screen.queryByRole('heading', { name: 'No clips yet for this plan' })).not.toBeInTheDocument()
    })

    test('once setup is done, it says what is missing and points to the Library', async () => {
      const { user } = run({ getWatchFeed: none, getPlanSetup: async () => DONE_NO_CHANNELS })
      expect(await screen.findByRole('heading', { name: 'No clips yet for this plan' })).toBeInTheDocument()
      expect(screen.getByText(/no suggested channels for this language yet/)).toBeInTheDocument()
      await user.click(screen.getByRole('button', { name: 'Open Library' }))
      expect(await screen.findByRole('heading', { level: 1, name: 'Library' })).toBeInTheDocument()
    })

    test('a filter with no clips offers to show them all', async () => {
      const { user, api } = run({ getWatchFeed: async (i) => (i.level ? { items: [], next: null } : PAGE_1), getPlanSetup: async () => DONE_NO_CHANNELS })
      await user.click(await screen.findByRole('radio', { name: 'A2' }))
      await user.click(await screen.findByRole('button', { name: 'Show all clips' }))
      await waitFor(() => expect(api.calls.getWatchFeed.at(-1)).toEqual({}))
      expect(await screen.findAllByRole('button', { name: 'Play clip' })).toHaveLength(2)
    })
  })
})
