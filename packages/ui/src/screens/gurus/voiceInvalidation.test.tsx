import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import { screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, test } from 'vitest'
import { createFakeApi, FAKE_AHMET, FAKE_PLAN } from '../../test/fakeApi'
import { FAKE_GURUS, FAKE_NERMIN } from '../../test/gurus'
import { renderApp } from '../../test/renderApp'
import { CopyGuruDialog } from './CopyGuruDialog'
import { ChangeGuruDialog } from './PlanGuru'

// Review Focus 4: a kept ['speak', …] url is in the old Guru's voice, so every write that changes who speaks drops them
// (setActivePlan: Sidebar.test; a voice updateGuru: GuruVoiceTab.test).

const SPEAK = ['speak', 'tr', 'Merhaba'] as const

function withClient(children: ReactNode) {
  let client: QueryClient | null = null
  function Probe() {
    client = useQueryClient()
    return <>{children}</>
  }
  const kept = () => {
    if (!client) throw new Error('the probe has not rendered')
    return client
  }
  return { Probe, kept }
}

describe('a Guru change drops the kept clips', () => {
  test('setPlanGuru', async () => {
    const api = createFakeApi({}, { gurus: FAKE_GURUS })
    const { Probe, kept } = withClient(<ChangeGuruDialog plan={FAKE_PLAN} onClose={() => {}} />)
    const { user } = renderApp({ api, screens: { today: Probe } })
    const dialog = within(await screen.findByRole('dialog', { name: 'Who teaches Turkish?' }))
    kept().setQueryData(SPEAK, { url: 'blob:ahmet' })
    await user.click(await dialog.findByRole('radio', { name: /Nermin Teyze/ }))
    await user.click(dialog.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(api.calls.setPlanGuru).toEqual([{ planId: FAKE_PLAN.id, guruId: FAKE_NERMIN.id }]))
    await waitFor(() => expect(kept().getQueryData(SPEAK)).toBeUndefined())
  })

  test('copyGuru', async () => {
    const api = createFakeApi({}, { gurus: FAKE_GURUS })
    const { Probe, kept } = withClient(<CopyGuruDialog guru={FAKE_AHMET} onClose={() => {}} />)
    const { user } = renderApp({ api, screens: { today: Probe } })
    const dialog = within(await screen.findByRole('dialog', { name: 'Make your own copy of Ahmet?' }))
    kept().setQueryData(SPEAK, { url: 'blob:ahmet' })
    await user.click(dialog.getByRole('button', { name: 'Make a copy' }))
    await waitFor(() => expect(api.calls.copyGuru).toHaveLength(1))
    await waitFor(() => expect(kept().getQueryData(SPEAK)).toBeUndefined())
  })
})
