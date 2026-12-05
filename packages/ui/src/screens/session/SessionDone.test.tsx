import type { SessionDTO } from '@allemni/contract'
import { screen, waitFor } from '@testing-library/react'
import { describe, expect, test } from 'vitest'
import { createFakeApi } from '../../test/fakeApi'
import { renderApp } from '../../test/renderApp'
import { SessionRunner } from './SessionRunner'

const emptyPlan: SessionDTO = {
  id: '00000000-0000-4000-8000-0000000000b1',
  totalMinutes: 0,
  goalMinutes: 20,
  empty: null,
  steps: [],
}

describe('SessionDone', () => {
  test('reaching the end calls completeSession once with the session id', async () => {
    const api = createFakeApi({ startSession: async () => emptyPlan })
    renderApp({ api, screens: { today: SessionRunner } })

    expect(await screen.findByRole('heading', { name: 'Today’s session is done' })).toBeInTheDocument()
    expect(api.calls.completeSession).toEqual([{ sessionId: emptyPlan.id }])
  })

  test('once the summary is written, Today is read again, so the plan shows as done', async () => {
    let finish: () => void = () => undefined
    const written = new Promise<void>((resolve) => (finish = resolve))
    const api = createFakeApi({ startSession: async () => emptyPlan, completeSession: () => written.then(() => ({ summarized: true })) })
    renderApp({ api, screens: { today: SessionRunner } })
    await screen.findByRole('heading', { name: 'Today’s session is done' })
    await waitFor(() => expect(api.calls.getToday.length).toBeGreaterThan(0))
    const before = api.calls.getToday.length
    finish()
    await waitFor(() => expect(api.calls.getToday.length).toBeGreaterThan(before))
  })
})
