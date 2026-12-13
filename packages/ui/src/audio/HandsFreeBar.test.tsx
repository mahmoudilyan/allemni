import { screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { createFakeApi, FAKE_PLAN, FAKE_USER } from '../test/fakeApi'
import { FAKE_GURUS, FAKE_NERMIN } from '../test/gurus'
import { renderApp } from '../test/renderApp'
import { HandsFreeBar } from './HandsFreeBar'
import type { HandsFree, HandsFreeState } from './useHandsFree'

afterEach(() => {
  document.documentElement.lang = ''
  document.documentElement.dir = ''
})

const findBar = async (name = 'Hands-free speaking') => within(await screen.findByRole('region', { name }))

function fake(state: HandsFreeState, more: Partial<HandsFree> = {}): HandsFree {
  return { state, error: null, heard: null, start: vi.fn(), pause: vi.fn(), resume: vi.fn(), stop: vi.fn(), ...more }
}

function run(handsFree: HandsFree, init?: Parameters<typeof createFakeApi>[1]) {
  const onTypeInstead = vi.fn()
  const onPushToTalk = vi.fn()
  const rendered = renderApp({
    api: createFakeApi({}, init),
    screens: { today: () => <HandsFreeBar handsFree={handsFree} lang="tr" onTypeInstead={onTypeInstead} onPushToTalk={onPushToTalk} /> },
  })
  return { ...rendered, onTypeInstead, onPushToTalk }
}

describe('HandsFreeBar', () => {
  test('announces the state politely, with a pulsing dot while the microphone is open', async () => {
    run(fake('listening'))
    const status = (await findBar()).getByRole('status')
    expect(status).toHaveTextContent('Listening')
    expect(status).toHaveAttribute('aria-live', 'polite')
    expect(document.querySelector('[data-mic]')).toHaveAttribute('data-open', 'true')
  })

  test('the dot is still while the Guru speaks, named', async () => {
    run(fake('speaking'))
    expect((await findBar()).getByRole('status')).toHaveTextContent('Ahmet speaking')
    expect(document.querySelector('[data-mic]')).toHaveAttribute('data-open', 'false')
  })

  test('on a call the mic stays open while the Guru speaks, and says so', async () => {
    run(fake('speaking', { bargeIn: true }))
    const bar = await findBar()
    expect(bar.getByText('Speak any time to cut in.')).toBeInTheDocument()
    expect(document.querySelector('[data-mic]')).toHaveAttribute('data-open', 'true')
  })

  test('while waiting it names the active plan’s Guru', async () => {
    const api = createFakeApi({}, { gurus: FAKE_GURUS })
    await api.setPlanGuru({ planId: FAKE_PLAN.id, guruId: FAKE_NERMIN.id })
    renderApp({
      api,
      screens: { today: () => <HandsFreeBar handsFree={fake('waiting')} lang="tr" onTypeInstead={vi.fn()} onPushToTalk={vi.fn()} /> },
    })
    const status = (await findBar()).getByRole('status')
    await waitFor(() => expect(status).toHaveTextContent('Nermin Teyze is replying…'))
    expect(within(status).getByText('Nermin Teyze').tagName).toBe('BDI')
  })

  test('Space pauses while listening and Escape stops', async () => {
    const handsFree = fake('hearing')
    const { user } = run(handsFree)
    await findBar()
    await user.keyboard(' ')
    expect(handsFree.pause).toHaveBeenCalledTimes(1)
    await user.keyboard('{Escape}')
    expect(handsFree.stop).toHaveBeenCalledTimes(1)
  })

  test('Space resumes when paused, and the button says so', async () => {
    const handsFree = fake('paused')
    const { user } = run(handsFree)
    expect(await screen.findByRole('button', { name: /Resume/ })).toHaveAttribute('aria-keyshortcuts', 'Space')
    await user.keyboard(' ')
    expect(handsFree.resume).toHaveBeenCalledTimes(1)
    expect(handsFree.pause).not.toHaveBeenCalled()
  })

  test('Type instead and Push-to-talk hand over to the composer', async () => {
    const { user, onTypeInstead, onPushToTalk } = run(fake('listening'))
    await user.click(await screen.findByRole('button', { name: 'Type instead' }))
    expect(onTypeInstead).toHaveBeenCalledTimes(1)
    await user.click(screen.getByRole('button', { name: 'Push-to-talk' }))
    expect(onPushToTalk).toHaveBeenCalledTimes(1)
  })

  test('an error says what went wrong, and Try again resumes', async () => {
    const handsFree = fake('error', { error: 'quota' })
    const { user } = run(handsFree)
    expect((await findBar()).getByRole('alert')).toHaveTextContent('Speech input is over its ElevenLabs limit.')
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(handsFree.resume).toHaveBeenCalledTimes(1)
  })

  test('Arabic: the bar reads in Arabic, and the heard Turkish stays left to right', async () => {
    run(fake('listening', { heard: 'Bir çay lütfen' }), { user: { ...FAKE_USER, uiLocale: 'ar' } })
    expect((await findBar('التحدّث دون استخدام اليدين')).getByRole('status')).toHaveTextContent('أستمع إليك')
    expect(screen.getByRole('button', { name: /إيقاف مؤقت/ })).toBeInTheDocument()
    const heard = screen.getByText('Bir çay lütfen')
    expect(heard).toHaveAttribute('lang', 'tr')
    expect(heard).toHaveAttribute('dir', 'ltr')
  })
})
