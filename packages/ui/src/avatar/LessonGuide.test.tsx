import { screen } from '@testing-library/react'
import { ApiError, type AllemniApi, DEFAULT_AVATAR_FACE, type NewNodeDTO } from '@allemni/contract'
import { describe, expect, test, vi } from 'vitest'
import { createFakeApi } from '../test/fakeApi'
import { renderApp } from '../test/renderApp'
import { LessonGuide } from './LessonGuide'

const node: NewNodeDTO = {
  nodeId: 'tr.a1.phrase_set.introductions',
  title: { en: 'Introductions' },
  type: 'phrase_set',
  level: 'A1',
  verified: true,
  explanation: null,
  examples: [],
  items: [],
}

function show(overrides: Partial<AllemniApi>, enabled = true) {
  const api = createFakeApi({
    getAvatarSettings: async () => ({ keySaved: enabled, enabled, faceId: DEFAULT_AVATAR_FACE }),
    ...overrides,
  })
  // The lesson's own screen is long to reach; Today stands in for it.
  return renderApp({ api, screens: { today: () => <LessonGuide node={node} explanationLocale="en" targetLanguage="tr" /> } }).user
}

describe('LessonGuide', () => {
  test('a question goes to the Guru with the earlier ones, and the answers stay on screen', async () => {
    const askLesson = vi.fn(async ({ question }: { question: string }) => ({ answer: `Answer to ${question}` }))
    const user = show({ askLesson })
    const field = await screen.findByLabelText('Ask your Guru about this topic')

    await user.type(field, 'What is merhaba?')
    await user.click(screen.getByRole('button', { name: 'Ask' }))
    expect(await screen.findByText('Answer to What is merhaba?')).toBeInTheDocument()
    expect(field).toHaveValue('')

    await user.type(field, 'And at night?')
    await user.click(screen.getByRole('button', { name: 'Ask' }))
    expect(await screen.findByText('Answer to And at night?')).toBeInTheDocument()
    expect(askLesson).toHaveBeenLastCalledWith({
      nodeId: node.nodeId,
      question: 'And at night?',
      history: [{ question: 'What is merhaba?', answer: 'Answer to What is merhaba?' }],
    })
  })

  test('without AI it says how to turn it on and keeps the question', async () => {
    const user = show({
      askLesson: async () => {
        throw new ApiError('not_ready', 'ai_off')
      },
    })
    const field = await screen.findByLabelText('Ask your Guru about this topic')
    await user.type(field, 'Why?')
    await user.click(screen.getByRole('button', { name: 'Ask' }))
    expect(await screen.findByText('Questions need AI. Turn it on in Settings → AI for Gurus.')).toBeInTheDocument()
    expect(field).toHaveValue('Why?')
  })

  test('shows nothing while the Video Guru is off', async () => {
    show({}, false)
    await new Promise((r) => setTimeout(r, 0))
    expect(screen.queryByLabelText('Ask your Guru about this topic')).toBeNull()
  })
})
