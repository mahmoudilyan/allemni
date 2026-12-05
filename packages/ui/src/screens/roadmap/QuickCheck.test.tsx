import type { QuickCheckResultDTO, RoadmapDTO, AllemniApi } from '@allemni/contract'
import type { NodeStatus } from '@allemni/core'
import { screen, within } from '@testing-library/react'
import { afterEach, describe, expect, test } from 'vitest'
import enRoadmap from '../../../messages/en/roadmap.json'
import { createFakeApi } from '../../test/fakeApi'
import { renderApp } from '../../test/renderApp'
import { Roadmap } from './Roadmap'

afterEach(() => {
  document.documentElement.lang = ''
  document.documentElement.dir = ''
})

const CHECK_ID = '00000000-0000-4000-8000-0000000000cc'

function node(id: string, status: NodeStatus) {
  return { nodeId: id, title: { en: `Title ${id}` }, type: 'vocab_set' as const, level: 'A1', verified: true, status }
}

const ROADMAP: RoadmapDTO = {
  targetLevel: 'A1',
  levels: [{ level: 'A1', nodes: [node('done', 'mastered'), node('next', 'available'), node('later', 'locked'), node('now', 'learning')] }],
}

const ITEMS = [
  { id: 'q1', nodeId: 'next', level: 'A1', mode: 'recognize' as const, prompt: 'su', options: ['bread', 'tea', 'water', 'yes'] },
  { id: 'q2', nodeId: 'next', level: 'A1', mode: 'produce' as const, prompt: 'water' },
]

function renderRoadmap(result: QuickCheckResultDTO, overrides: Partial<AllemniApi> = {}) {
  const api = createFakeApi({
    getRoadmap: async () => ROADMAP,
    startQuickCheck: async ({ nodeId }) => ({ checkId: CHECK_ID, nodeId, items: ITEMS }),
    answerQuickCheck: async () => result,
    ...overrides,
  })
  return renderApp({ api, screens: { today: Roadmap } })
}

async function row(title: string) {
  return (await screen.findByText(title)).closest('li') as HTMLElement
}

describe('QuickCheck', () => {
  test('"I know this" shows only on available and locked nodes, described by the node title', async () => {
    renderRoadmap({ correct: 2, total: 2, assumed: true })
    const next = within(await row('Title next')).getByRole('button', { name: 'I know this' })
    expect(next).toHaveAccessibleDescription('Title next')
    expect(within(await row('Title later')).getByRole('button', { name: 'I know this' })).toBeInTheDocument()
    expect(within(await row('Title done')).queryByRole('button', { name: 'I know this' })).not.toBeInTheDocument()
    expect(within(await row('Title now')).queryByRole('button', { name: 'I know this' })).not.toBeInTheDocument()
  })

  test('all right: answers go in one call, the topic moves to review and the roadmap refreshes', async () => {
    const { user, api } = renderRoadmap({ correct: 2, total: 2, assumed: true })
    const trigger = within(await row('Title next')).getByRole('button', { name: 'I know this' })
    await user.click(trigger)

    const dialog = await screen.findByRole('dialog', { name: 'Check what you know' })
    expect(api.calls.startQuickCheck).toEqual([{ nodeId: 'next' }])
    expect(await within(dialog).findByText('1 of 2')).toBeInTheDocument()
    expect(within(dialog).getByText('su')).toHaveAttribute('lang', 'tr')
    await user.click(within(dialog).getByRole('button', { name: /water/ }))
    await user.type(await within(dialog).findByRole('textbox'), 'su{Enter}')

    expect(await within(dialog).findByText(/This topic is marked to review/)).toBeInTheDocument()
    expect(api.calls.answerQuickCheck).toEqual([{ checkId: CHECK_ID, answers: { q1: 'water', q2: 'su' } }])
    expect(api.calls.getRoadmap.length).toBeGreaterThan(1)

    await user.click(within(dialog).getByRole('button', { name: 'Done' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()
  })

  test('not all right: the count shows and the topic stays', async () => {
    const { user } = renderRoadmap({ correct: 1, total: 2, assumed: false })
    await user.click(within(await row('Title next')).getByRole('button', { name: 'I know this' }))
    const dialog = await screen.findByRole('dialog')
    await user.click(await within(dialog).findByRole('button', { name: /bread/ }))
    await user.type(await within(dialog).findByRole('textbox'), 'ekmek{Enter}')

    expect(await within(dialog).findByText('You got 1 of 2 right.')).toBeInTheDocument()
    expect(within(dialog).getByText(/stays on your roadmap/)).toBeInTheDocument()
  })

  test('the result copy never says "mastered"', () => {
    for (const text of Object.values(enRoadmap.quickCheck)) expect(text).not.toMatch(/master/i)
  })
})
