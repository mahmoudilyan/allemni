import { screen, waitFor, within } from '@testing-library/react'
import { ApiError, type PlanDTO } from '@allemni/contract'
import { afterEach, describe, expect, test } from 'vitest'
import { createFakeApi, FAKE_PLAN, FAKE_TOPIC_PLAN, FAKE_USER } from '../../test/fakeApi'
import { FAKE_GURUS } from '../../test/gurus'
import { renderApp } from '../../test/renderApp'
import { Roadmap } from './Roadmap'

afterEach(() => {
  document.documentElement.lang = ''
  document.documentElement.dir = ''
})

function open(plan: PlanDTO, o: { surface?: 'desktop' | 'phone'; ai?: 'ready'; arabic?: boolean; writeNextRung?: () => Promise<PlanDTO[]> } = {}) {
  const user = o.arabic ? { ...FAKE_USER, uiLocale: 'ar' as const } : FAKE_USER
  const api = createFakeApi(o.writeNextRung ? { writeNextRung: o.writeNextRung } : {}, { gurus: FAKE_GURUS, plans: [{ ...plan, active: true }], user, ...(o.ai && { ai: o.ai }) })
  return { ...renderApp({ api, surface: o.surface, screens: { today: Roadmap } }), api }
}

const ladder = async (name: string) => within(await screen.findByRole('region', { name }))
const rungs = (region: ReturnType<typeof within>, name: string) => within(region.getByRole('list', { name })).getAllByRole('listitem')

describe('PlanLadder', () => {
  test('a seed plan to A2: A1 is where you are, A2 is next; Change target level opens Edit plan', async () => {
    const { user } = open({ ...FAKE_PLAN, ladder: [{ level: 'A1', state: 'now', topics: 30 }, { level: 'A2', state: 'next', topics: 30 }] })
    const region = await ladder('Levels')
    const [a1, a2] = rungs(region, 'Levels')
    expect(a1).toHaveTextContent('A1')
    expect(a1).toHaveTextContent('Beginner')
    expect(a1).toHaveTextContent('You are here')
    expect(a1).toHaveAttribute('aria-current', 'step')
    expect(a2).toHaveTextContent('Elementary')
    expect(a2).not.toHaveTextContent('You are here')
    expect(region.queryByRole('button', { name: /^Write/ })).not.toBeInTheDocument()
    await user.click(region.getByRole('button', { name: 'Change target level' }))
    expect(await screen.findByRole('dialog', { name: 'Edit plan' })).toBeInTheDocument()
  })

  test('done rungs say so', async () => {
    open({ ...FAKE_PLAN, ladder: [{ level: 'A1', state: 'done', topics: 30 }, { level: 'A2', state: 'now', topics: 30 }] })
    const [a1] = rungs(await ladder('Levels'), 'Levels')
    expect(a1).toHaveTextContent('Done')
  })

  test('a topic plan: stage names, Change depth, and Write Applied now writes the next stage, live', async () => {
    const { user, api } = open(FAKE_TOPIC_PLAN, { ai: 'ready' })
    const region = await ladder('Stages')
    expect(rungs(region, 'Stages').map((r) => r.textContent)).toEqual([
      expect.stringMatching(/^Basics.*Words, ideas and the map of the field.*You are here/),
      expect.stringMatching(/^Core/),
      expect.stringMatching(/^Applied.*Written when you get close/),
    ])
    expect(region.getByRole('button', { name: 'Change depth' })).toBeInTheDocument()
    await user.click(region.getByRole('button', { name: 'Write Applied now' }))
    await waitFor(() => expect(api.calls.writeNextRung).toEqual([{ id: FAKE_TOPIC_PLAN.id }]))
    expect((await region.findByText(/is writing Applied…/)).parentElement).toHaveTextContent('Deniz is writing Applied…')
    expect(region.queryByRole('button', { name: 'Write Applied now' })).not.toBeInTheDocument()
    expect(region.getByRole('heading', { level: 3, name: 'Building the graph' })).toBeInTheDocument()
    await api.drafts.step()
    expect(await region.findByText('5 topics')).toBeInTheDocument()
  })

  test('a refusal says why', async () => {
    const { user } = open(FAKE_TOPIC_PLAN, { writeNextRung: () => Promise.reject(new ApiError('invalid_input', 'not_configured')) })
    const region = await ladder('Stages')
    await user.click(region.getByRole('button', { name: 'Write Applied now' }))
    expect(await region.findByText('Writing needs AI. Set it up in Settings → AI for Gurus.')).toBeInTheDocument()
  })

  test('the phone shows the ladder read-only', async () => {
    open(FAKE_TOPIC_PLAN, { surface: 'phone' })
    const region = await ladder('Stages')
    expect(rungs(region, 'Stages')).toHaveLength(3)
    expect(region.queryByRole('button', { name: 'Write Applied now' })).not.toBeInTheDocument()
    expect(region.queryByRole('button', { name: 'Change depth' })).not.toBeInTheDocument()
  })

  test('Arabic: level codes stay in bdi, stage names translated', async () => {
    open(FAKE_TOPIC_PLAN, { arabic: true })
    const region = await ladder('المراحل')
    const [basics] = rungs(region, 'المراحل')
    expect(basics).toHaveTextContent('الأساسيات')
    expect(basics).toHaveTextContent('أنت هنا')
    expect(basics?.querySelector('bdi')).toHaveTextContent('الأساسيات')
  })
})
