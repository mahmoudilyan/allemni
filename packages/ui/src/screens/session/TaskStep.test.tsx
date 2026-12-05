import type { SessionDTO, SubmitTaskReportInput, TaskCheckDTO, TaskReportResultDTO, AllemniApi, VoiceStatusDTO } from '@allemni/contract'
import { screen, waitFor } from '@testing-library/react'
import { describe, expect, test, vi } from 'vitest'
import { recordWav } from '../../audio/recordWav'
import { createFakeApi, FAKE_USER } from '../../test/fakeApi'
import { renderApp } from '../../test/renderApp'
import { SessionRunner } from './SessionRunner'

vi.mock('../../audio/recordWav', async (original) => ({ ...(await original<typeof import('../../audio/recordWav')>()), recordWav: vi.fn() }))

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const NODE = 'tr.a1.can-do.order-drinks'
const CHECK = '00000000-0000-4000-8000-0000000000bb'
const TASK = { en: 'Order a tea in Turkish at a café', ar: 'اطلب شايًا بالتركية في مقهى' }

const NO_QUESTIONS: TaskCheckDTO = { checkId: CHECK, nodeId: NODE, task: TASK, questions: [] }
const WITH_QUESTIONS: TaskCheckDTO = {
  ...NO_QUESTIONS,
  questions: [
    { id: 'q1', question: 'Çayı nasıl istediniz?', gloss: 'How did you ask for the tea?' },
    { id: 'q2', question: 'Garson ne dedi?', gloss: 'What did the waiter say?' },
  ],
}
const SELF_REPORTED: TaskReportResultDTO = { verified: false, feedback: null, duplicate: false }

function plan(): SessionDTO {
  return {
    id: 'session-1',
    totalMinutes: 5,
    goalMinutes: 20,
    empty: null,
    steps: [
      {
        kind: 'task',
        minutes: 5,
        node: { nodeId: NODE, title: { en: 'Order a drink' }, type: 'can_do', level: 'A1', verified: true },
        task: TASK,
      },
    ],
  }
}

function runTask(overrides: Partial<AllemniApi> = {}, init?: Parameters<typeof createFakeApi>[1]) {
  const api = createFakeApi(
    {
      startSession: async () => plan(),
      startTaskCheck: async () => NO_QUESTIONS,
      submitTaskReport: async () => SELF_REPORTED,
      ...overrides,
    },
    init,
  )
  return renderApp({ api, screens: { today: SessionRunner } })
}

const reports = (calls: unknown[]) => calls as SubmitTaskReportInput[]

describe('TaskStep', () => {
  test('a task without questions still completes on the self-report alone', async () => {
    const { api, user } = runTask()

    expect(await screen.findByText('Order a tea in Turkish at a café')).toHaveAttribute('lang', 'en')
    expect(api.calls.startTaskCheck).toEqual([{ nodeId: NODE }])
    expect(screen.getByText('Telling us you did it marks the task as done, but it doesn’t prove the skill.')).toBeInTheDocument()

    await user.type(screen.getByRole('textbox', { name: 'How did it go?' }), 'I ordered one!')
    await user.dblClick(screen.getByRole('button', { name: 'Mark as done' }))

    expect(await screen.findByText('Task marked as done.')).toBeInTheDocument()
    expect(api.calls.submitTaskReport).toHaveLength(1)
    const [call] = reports(api.calls.submitTaskReport)
    expect(call).toEqual({ submissionId: expect.stringMatching(UUID), checkId: CHECK, report: 'I ordered one!', answers: {} })

    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(await screen.findByRole('heading', { name: 'Today’s session is done' })).toBeInTheDocument()
  })

  test('the report is optional', async () => {
    const { api, user } = runTask()
    await user.click(await screen.findByRole('button', { name: 'Mark as done' }))
    expect(await screen.findByText('Task marked as done.')).toBeInTheDocument()
    expect(reports(api.calls.submitTaskReport)[0]?.report).toBe('')
  })

  test('follow-up questions are in Turkish, their answers go out by id, and correct answers prove the skill', async () => {
    const { api, user } = runTask({
      startTaskCheck: async () => WITH_QUESTIONS,
      submitTaskReport: async () => ({
        verified: true,
        feedback: { text: 'Nice: “Bir çay lütfen” is exactly right.', lang: 'en', fallback: false, source: 'generated' },
        duplicate: false,
      }),
    })

    expect(await screen.findByText('Telling us you did it marks the task as done, but it doesn’t prove the skill. Answering the questions does.')).toBeInTheDocument()
    const q1 = screen.getByRole('textbox', { name: 'Çayı nasıl istediniz?' })
    expect(q1).toHaveAttribute('lang', 'tr')
    expect(q1).toHaveAccessibleDescription('How did you ask for the tea?')
    expect(screen.getByText('Çayı nasıl istediniz?')).toHaveAttribute('lang', 'tr')

    await user.type(q1, 'Bir çay lütfen dedim')
    await user.click(screen.getByRole('button', { name: 'Mark as done' }))

    expect(await screen.findByText('Your answers show you can do this.')).toBeInTheDocument()
    expect(screen.getByText('Nice: “Bir çay lütfen” is exactly right.')).toHaveAttribute('lang', 'en')
    expect(reports(api.calls.submitTaskReport)[0]?.answers).toEqual({ q1: 'Bir çay lütfen dedim' })
  })

  test('a failed save keeps the report and retries with the same submissionId', async () => {
    let fail = true
    const { api, user } = runTask({
      submitTaskReport: async () => {
        if (fail) throw new Error('offline')
        return SELF_REPORTED
      },
    })
    await user.type(await screen.findByRole('textbox', { name: 'How did it go?' }), 'Done')
    await user.click(screen.getByRole('button', { name: 'Mark as done' }))
    expect(await screen.findByText('Couldn’t save your report. Try again.')).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'How did it go?' })).toHaveValue('Done')

    fail = false
    await user.click(screen.getByRole('button', { name: 'Mark as done' }))
    expect(await screen.findByText('Task marked as done.')).toBeInTheDocument()
    const [first, retry] = reports(api.calls.submitTaskReport)
    expect(retry?.submissionId).toBe(first?.submissionId)
  })

  test('a load error offers retry and skip', async () => {
    const { user } = runTask({ startTaskCheck: async () => Promise.reject(new Error('offline')) })
    await user.click(await screen.findByRole('button', { name: 'Skip the task' }, { timeout: 3000 }))
    expect(await screen.findByRole('heading', { name: 'Today’s session is done' })).toBeInTheDocument()
  })

  test('Arabic UI shows the task in Arabic and keeps the questions tagged lang="tr"', async () => {
    runTask({ startTaskCheck: async () => WITH_QUESTIONS }, { user: { ...FAKE_USER, uiLocale: 'ar', explanationLocale: 'ar' } })
    expect(await screen.findByText('اطلب شايًا بالتركية في مقهى')).toHaveAttribute('lang', 'ar')
    expect(screen.getByRole('textbox', { name: 'Garson ne dedi?' })).toHaveAttribute('dir', 'ltr')
  })
})

describe('TaskStep voice', () => {
  test('the mic adds the transcript to the report without submitting it', async () => {
    const voice: VoiceStatusDTO = { tts: { lang: 'tr', voice: 'Yelda', provider: 'mac' }, stt: 'ready', sttReady: true, download: null, autoplay: false, rate: 1 }
    vi.mocked(recordWav).mockResolvedValue({ stop: async () => new Uint8Array(46) }) // a WAV header plus one sample
    const { api, user } = runTask({ getVoiceStatus: async () => voice, transcribe: async () => ({ text: 'Bir çay istedim' }) })
    const report = await screen.findByRole('textbox', { name: 'How did it go?' })
    await user.type(report, 'Done.')
    const mic = await screen.findByRole('button', { name: /Speak/ })
    mic.focus()
    await user.keyboard('{Enter}')
    await waitFor(() => expect(mic).toHaveAttribute('aria-pressed', 'true'))
    await user.keyboard('{Enter}')

    await waitFor(() => expect(report).toHaveValue('Done. Bir çay istedim'))
    expect(api.calls.submitTaskReport).toHaveLength(0)
  })

  test('without speech input set up, the mic is a link to set it up', async () => {
    runTask()
    await screen.findByRole('textbox', { name: 'How did it go?' })
    expect(await screen.findByRole('link', { name: 'Set up speech input' })).toHaveAttribute('href', '#settings/voice')
  })
})
