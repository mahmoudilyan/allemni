import type { NodeRefDTO, RoadmapDTO } from '@allemni/contract'
import type { NodeStatus, NodeType } from '@allemni/core'
import seed from '@allemni/core/seed/tr-cefr.v1.json'
import { screen, within } from '@testing-library/react'
import { afterEach, describe, expect, test } from 'vitest'
import { createFakeApi, FAKE_TOPIC_PLAN, FAKE_USER } from '../../test/fakeApi'
import { expectNotClipped } from '../../test/clipping'
import { renderApp } from '../../test/renderApp'
import { Roadmap, UNIT_OF_TYPE } from './Roadmap'

afterEach(() => {
  document.documentElement.lang = ''
  document.documentElement.dir = ''
})

function node(id: string, type: NodeType, level: string, status: NodeStatus, extra: Partial<NodeRefDTO & { clips: number; unsourced: boolean }> = {}) {
  return { nodeId: id, title: { en: `Title ${id}` }, type, level, verified: true, status, ...extra }
}

const ROADMAP: RoadmapDTO = {
  targetLevel: 'A2',
  levels: [
    {
      level: 'A1',
      nodes: [
        node('sound-1', 'pronunciation', 'A1', 'mastered'),
        node('sound-2', 'pronunciation', 'A1', 'mastered'),
        node('gram-1', 'grammar', 'A1', 'mastered', { clips: 2 }),
        node('gram-2', 'grammar', 'A1', 'available'),
        node('word-1', 'vocab_set', 'A1', 'locked', { verified: false }),
        node('task-1', 'can_do', 'A1', 'locked'),
      ],
    },
    { level: 'A2', nodes: [node('phrase-1', 'phrase_set', 'A2', 'learning'), node('read-1', 'reading', 'A2', 'locked')] },
    { level: 'B1', nodes: [node('b1-1', 'grammar', 'B1', 'locked')] },
  ],
}

function renderRoadmap(opts: { arabic?: boolean; roadmap?: RoadmapDTO; topic?: boolean } = {}) {
  const user = opts.arabic ? { ...FAKE_USER, uiLocale: 'ar' as const, explanationLocale: 'ar' as const } : FAKE_USER
  const plans = opts.topic ? { plans: [{ ...FAKE_TOPIC_PLAN, active: true }] } : {}
  const api = createFakeApi({ getRoadmap: async () => opts.roadmap ?? ROADMAP }, { user, ...plans })
  return renderApp({ api, screens: { today: Roadmap, session: () => <p>Session screen</p> } })
}

const unit = (name: RegExp) => screen.getByRole('button', { name })
const row = (title: string) => screen.getByText(title).closest('li') as HTMLElement

describe('Roadmap', () => {
  test('every seed node belongs to exactly one unit, the one its id names', () => {
    const nodes = (seed as { nodes: { id: string; type: NodeType }[] }).nodes
    expect(nodes.length).toBeGreaterThan(300)
    for (const n of nodes) {
      expect(UNIT_OF_TYPE[n.type], n.id).toBeDefined()
      expect(UNIT_OF_TYPE[n.id.split('.')[2] as NodeType], n.id).toBe(UNIT_OF_TYPE[n.type])
    }
  })

  test('the header names the plan and shows the status legend once', async () => {
    renderRoadmap()
    expect(await screen.findByRole('heading', { level: 1, name: 'Turkish' })).toBeInTheDocument()
    expect(screen.getByText('Everything up to A2, in the order you’ll learn it.')).toBeInTheDocument()
    const legend = screen.getByRole('list', { name: 'Status key' })
    expect(within(legend).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Mastered',
      'Learning',
      'Up next',
      'Known (placement)',
      'Later',
    ])
    const main = screen.getByRole('main')
    for (const word of ['Mastered', 'Learning', 'Up next', 'Later']) expect(within(main).getAllByText(word)).toHaveLength(1)
  })

  test('one panel per level with mastered / total; levels above the target start collapsed', async () => {
    const { user } = renderRoadmap()
    const headings = await screen.findAllByRole('heading', { level: 2 })
    // The plan's ladder heads the page; then one heading per level.
    expect(headings.map((h) => h.textContent)).toEqual(['Levels', 'A1', 'A2', 'B1'])
    expect(screen.getByText('3 / 6')).toBeInTheDocument()
    expect(screen.getByText('3 of 6 mastered')).toBeInTheDocument()
    expect(screen.getByRole('progressbar', { name: 'Level A1 progress' })).toHaveAttribute('aria-valuenow', '50')

    const b1 = screen.getByRole('button', { name: 'B1' })
    expect(b1).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryAllByRole('button', { name: /· Grammar/ })).toHaveLength(1)
    await user.click(b1)
    expect(b1).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getAllByRole('button', { name: /· Grammar/ })).toHaveLength(2)
  })

  test('topics group into units by type, and only units holding the current topics open', async () => {
    const { user } = renderRoadmap()
    await screen.findByRole('heading', { level: 1 })
    const sounds = unit(/· Sounds/)
    const grammar = unit(/· Grammar/)

    expect(sounds).toHaveAttribute('aria-expanded', 'false')
    expect(grammar).toHaveAttribute('aria-expanded', 'true')
    expect(unit(/· Words/)).toHaveAttribute('aria-expanded', 'false')
    expect(unit(/· Real-life tasks/)).toHaveAttribute('aria-expanded', 'false')
    expect(unit(/· Phrases/)).toHaveAttribute('aria-expanded', 'true')
    expect(unit(/· Skills/)).toHaveAttribute('aria-expanded', 'false')

    expect(within(sounds).getByText('2 / 2')).toBeInTheDocument()
    expect(within(sounds).getByRole('img', { name: 'Mastered' })).toBeInTheDocument()
    expect(within(grammar).getByText('1 / 2')).toBeInTheDocument()
    expect(within(grammar).queryByRole('img')).not.toBeInTheDocument()

    expect(screen.queryByText('Title sound-1')).not.toBeInTheDocument()
    await user.click(sounds)
    expect(sounds).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('Title sound-1')).toBeInTheDocument()
  })

  test('status is an icon with a name per topic, and the next topic is the current step', async () => {
    renderRoadmap()
    await screen.findByText('Title gram-2')
    expect(within(row('Title gram-1')).getByRole('img', { name: 'Mastered' })).toBeInTheDocument()
    expect(within(row('Title gram-2')).getByRole('img', { name: 'Up next' })).toBeInTheDocument()
    expect(within(row('Title phrase-1')).getByRole('img', { name: 'Learning' })).toBeInTheDocument()
    expect(row('Title gram-2')).toHaveAttribute('aria-current', 'step')
    expect(row('Title phrase-1')).not.toHaveAttribute('aria-current')
  })

  test('"Learn now" on the current topics starts the session', async () => {
    const { user } = renderRoadmap()
    await screen.findByText('Title phrase-1')
    const learn = within(row('Title phrase-1')).getByRole('button', { name: 'Learn now' })
    expect(learn).toHaveAccessibleDescription('Title phrase-1')
    expect(within(row('Title gram-2')).getByRole('button', { name: 'Learn now' })).toBeInTheDocument()
    expect(within(row('Title gram-1')).queryByRole('button', { name: /Learn now|I know this/ })).not.toBeInTheDocument()
    await user.click(learn)
    expect(await screen.findByText('Session screen')).toBeInTheDocument()
  })

  test('"I know this" on a later topic opens the quick check', async () => {
    const { user, api } = renderRoadmap()
    await screen.findByRole('heading', { level: 1 })
    await user.click(unit(/· Real-life tasks/))
    await user.click(within(row('Title task-1')).getByRole('button', { name: 'I know this' }))
    expect(await screen.findByRole('dialog', { name: 'Check what you know' })).toBeInTheDocument()
    expect(api.calls.startQuickCheck).toEqual([{ nodeId: 'task-1' }])
  })

  test('unverified content gets one note at the bottom, never a badge per row', async () => {
    const { user } = renderRoadmap()
    await screen.findByRole('heading', { level: 1 })
    await user.click(unit(/· Words/))
    expect(screen.getByText('Title word-1')).toBeInTheDocument()
    expect(screen.queryByText('Unverified')).not.toBeInTheDocument()
    expect(screen.getAllByText(/first draft/)).toHaveLength(1)
  })

  test('no note when every topic is verified', async () => {
    const levels = ROADMAP.levels.map((l) => ({ ...l, nodes: l.nodes.map((n) => ({ ...n, verified: true })) }))
    renderRoadmap({ roadmap: { ...ROADMAP, levels } })
    await screen.findByRole('heading', { level: 1 })
    expect(screen.queryByText(/first draft/)).not.toBeInTheDocument()
  })

  test('a long title wraps instead of clipping', async () => {
    const long = 'A very long topic title that keeps going and going '.repeat(8).trim()
    const roadmap = { ...ROADMAP, levels: [{ level: 'A1', nodes: [node('long', 'grammar', 'A1', 'available', { title: { en: long } })] }] }
    renderRoadmap({ roadmap })
    const title = await screen.findByText(long)
    for (let el: HTMLElement | null = title; el && el.tagName !== 'UL'; el = el.parentElement) {
      expect(el.className).not.toMatch(/truncate|nowrap/)
    }
  })

  // Review Focus 4: a 60-node level lists every topic, none clipped.
  test('a 60-topic level shows all 60 topics and counts them', async () => {
    const nodes = Array.from({ length: 60 }, (_, i) => node(`g-${i}`, 'grammar', 'A1', i === 0 ? 'learning' : 'locked'))
    renderRoadmap({ roadmap: { targetLevel: 'A1', levels: [{ level: 'A1', nodes }] } })
    await screen.findByText('Title g-0')
    expect(unit(/· Grammar/)).toHaveAttribute('aria-expanded', 'true')
    for (let i = 0; i < 60; i++) expectNotClipped(row(`Title g-${i}`))
    expect(screen.getAllByText(/\b0\s*\/\s*60\b/).length).toBeGreaterThan(0)
  })

  test('in Arabic, units are translated and English-only titles render with lang=en', async () => {
    renderRoadmap({ arabic: true })
    const title = await screen.findByText('Title gram-1')
    expect(title).toHaveAttribute('lang', 'en')
    expect(title).toHaveAttribute('dir', 'auto')
    expect(screen.getByRole('button', { name: /· القواعد/ })).toHaveAttribute('aria-expanded', 'true')
    expect(within(row('Title gram-2')).getByRole('button', { name: 'تعلّمه الآن' })).toBeInTheDocument()
    expect(screen.getByRole('list', { name: 'دليل الحالات' })).toBeInTheDocument()
  })
})

describe('Roadmap real videos', () => {
  const matched = { videoId: 'vidA0000001', title: 'Easy Turkish 12', startMs: 1_000, endMs: 3_000, text: 'Evde kimse yok.', auto: false, phrase: 'ev' }

  test('only topics with matched clips offer "See it in real videos"; it opens the topic’s sheet, and Escape closes it back to the button', async () => {
    const api = createFakeApi({ getRoadmap: async () => ROADMAP, getTopicMedia: async () => ({ clips: [matched], sentences: [] }) })
    const { user } = renderApp({ api, screens: { today: Roadmap } })
    await screen.findByText('Title gram-1')
    const see = within(row('Title gram-1')).getByRole('button', { name: 'See it in real videos' })
    expect(within(row('Title gram-2')).queryByRole('button', { name: 'See it in real videos' })).toBeNull()
    expect(screen.getAllByRole('button', { name: 'See it in real videos' })).toHaveLength(1)

    await user.click(see)
    const sheet = await screen.findByRole('dialog', { name: 'Title gram-1' })
    expect(api.calls.getTopicMedia).toEqual([{ nodeId: 'gram-1' }])
    await within(sheet).findByRole('button', { name: 'Play clip' })
    expect(within(sheet).getByText('Evde kimse yok.')).toBeInTheDocument()

    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(see).toHaveFocus()
  })

  test('a topic plan: stage-named levels, topic units, and one note naming the Guru and the unsourced topics', async () => {
    const roadmap: RoadmapDTO = {
      targetLevel: 'applied',
      levels: [
        { level: 'basics', nodes: [node('go-1', 'concept', 'basics', 'available', { verified: false }), node('go-2', 'procedure', 'basics', 'locked', { verified: false, unsourced: true })] },
        { level: 'core', nodes: [node('go-3', 'project', 'core', 'locked', { verified: false })] },
      ],
    }
    renderRoadmap({ roadmap, topic: true })
    expect(await screen.findByRole('heading', { level: 2, name: 'Basics' })).toBeInTheDocument()
    expect(screen.getByText('Everything up to Applied, in the order you’ll learn it.')).toBeInTheDocument()
    expect(unit(/^Basics · Ideas/)).toHaveAttribute('aria-expanded', 'true')
    expect(unit(/^Basics · How-tos/)).toBeInTheDocument()
    expect(screen.getByText(/with AI and checked by a critic/)).toHaveTextContent('Written by Deniz with AI and checked by a critic. 1 topic cites no source, so treat it as unverified.')
    expect(screen.queryByText(/draft/i)).not.toBeInTheDocument()
    // A stage's meter says stage, not level.
    expect(screen.getByRole('progressbar', { name: 'Basics stage progress' })).toBeInTheDocument()
    expect(screen.queryByRole('progressbar', { name: /^Level/ })).not.toBeInTheDocument()
  })
})
