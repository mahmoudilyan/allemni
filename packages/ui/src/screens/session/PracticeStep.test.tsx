import type { ExerciseDTO, ExerciseResultDTO, SessionDTO, SubmitExerciseInput, AllemniApi } from '@allemni/contract'
import { screen, within } from '@testing-library/react'
import { describe, expect, test } from 'vitest'
import { createFakeApi, FAKE_USER } from '../../test/fakeApi'
import { renderApp } from '../../test/renderApp'
import { SessionRunner } from './SessionRunner'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const NODE = 'tr.a1.vocab.drinks'

const choose: ExerciseDTO = { id: 'e-choose', nodeId: NODE, kind: 'choose', prompt: 'çay', options: ['coffee', 'tea', 'water', 'milk'] }
const cloze: ExerciseDTO = { id: 'e-cloze', nodeId: NODE, kind: 'cloze', prompt: 'Bir ____ lütfen.', hint: { en: 'A tea, please.' } }
const translate: ExerciseDTO = { id: 'e-translate', nodeId: NODE, kind: 'translate', prompt: { en: 'Tea with sugar' } }
const reorder: ExerciseDTO = { id: 'e-reorder', nodeId: NODE, kind: 'reorder', tokens: ['lütfen', 'Bir', 'çay'] }

const RESULT: ExerciseResultDTO = { result: 'correct', feedback: null, correctAnswer: '', duplicate: false }

function plan(): SessionDTO {
  return {
    id: 'session-1',
    totalMinutes: 5,
    goalMinutes: 20,
    empty: null,
    steps: [
      {
        kind: 'practice',
        minutes: 5,
        nodes: [{ nodeId: NODE, title: { en: 'Drinks' }, type: 'vocab_set', level: 'A1', verified: true }],
      },
    ],
  }
}

function runPractice(exercises: ExerciseDTO[], overrides: Partial<AllemniApi> = {}, init?: Parameters<typeof createFakeApi>[1]) {
  const api = createFakeApi(
    {
      startSession: async () => plan(),
      getPractice: async () => ({ source: 'fallback', exercises }),
      submitExercise: async () => RESULT,
      ...overrides,
    },
    init,
  )
  return renderApp({ api, screens: { today: SessionRunner } })
}

const submitted = (calls: unknown[]) => calls as SubmitExerciseInput[]
const sessionDone = () => screen.findByRole('heading', { name: 'Today’s session is done' })

describe('PracticeStep', () => {
  test('asks for exercises of the step’s topics', async () => {
    const { api } = runPractice([choose])
    expect(await screen.findByText('çay')).toHaveAttribute('lang', 'tr')
    expect(api.calls.getPractice).toEqual([{ nodeIds: [NODE] }])
  })

  test('reorder builds the answer by tapping words and clears it by tapping them again', async () => {
    const { api, user } = runPractice([reorder])
    const words = await screen.findByRole('group', { name: 'Words' })
    const answer = screen.getByRole('group', { name: 'Your answer' })

    await user.click(within(words).getByRole('button', { name: 'Bir' }))
    await user.click(within(words).getByRole('button', { name: 'çay' }))
    expect(within(answer).getAllByRole('button').map((b) => b.textContent)).toEqual(['Bir', 'çay'])
    expect(within(words).queryByRole('button', { name: 'Bir' })).not.toBeInTheDocument()

    await user.click(within(answer).getByRole('button', { name: 'Bir' }))
    expect(within(answer).getAllByRole('button').map((b) => b.textContent)).toEqual(['çay'])
    expect(within(words).getByRole('button', { name: 'Bir' })).toHaveAttribute('lang', 'tr')

    await user.click(within(answer).getByRole('button', { name: 'çay' }))
    expect(within(answer).queryAllByRole('button')).toHaveLength(0)

    for (const word of ['Bir', 'çay', 'lütfen']) await user.click(within(words).getByRole('button', { name: word }))
    await user.click(screen.getByRole('button', { name: 'Check' }))
    expect(submitted(api.calls.submitExercise)[0]).toMatchObject({ exerciseId: 'e-reorder', nodeId: NODE, answer: 'Bir çay lütfen' })
  })

  test('submit is disabled while the answer is being checked, and a double submit sends once', async () => {
    let resolve: () => void = () => {}
    const { api, user } = runPractice([cloze], {
      submitExercise: () => new Promise((r) => (resolve = () => r(RESULT))),
    })
    const field = await screen.findByRole('textbox', { name: 'Missing word' })
    expect(field).toHaveAttribute('lang', 'tr')

    await user.type(field, 'çay{Enter}')
    expect(screen.getByRole('button', { name: 'Check' })).toBeDisabled()
    await user.type(field, '{Enter}')
    await user.dblClick(screen.getByRole('button', { name: 'Check' }))
    expect(api.calls.submitExercise).toHaveLength(1)
    const [call] = submitted(api.calls.submitExercise)
    expect(call?.submissionId).toMatch(UUID)
    expect(call?.answer).toBe('çay')

    resolve()
    expect(await screen.findByText('Correct')).toBeInTheDocument()
  })

  test('an empty answer is not sent; the learner is told what to do', async () => {
    const { api, user } = runPractice([cloze])
    await user.click(await screen.findByRole('button', { name: 'Check' }))
    expect(api.calls.submitExercise).toHaveLength(0)
    expect(screen.getByRole('textbox', { name: 'Missing word' })).toHaveAccessibleDescription('Type an answer first.')
  })

  test('ungraded result says it won’t count against you and shows a correct answer', async () => {
    const { user } = runPractice([translate], {
      submitExercise: async () => ({
        result: 'ungraded',
        feedback: null,
        correctAnswer: 'Şekerli çay',
        duplicate: false,
      }),
    })
    expect(await screen.findByText('Tea with sugar')).toHaveAttribute('lang', 'en')
    await user.type(screen.getByRole('textbox', { name: 'Your translation' }), 'çay şeker')
    await user.click(screen.getByRole('button', { name: 'Check' }))

    expect(await screen.findByText('Couldn’t check this one. It won’t count against you.')).toBeInTheDocument()
    expect(screen.getByText('Şekerli çay')).toHaveAttribute('lang', 'tr')
  })

  test('an incorrect answer shows the feedback and the correct answer in amber, never red', async () => {
    const { user } = runPractice([cloze], {
      submitExercise: async () => ({
        result: 'incorrect',
        feedback: { text: 'Çay is the word for tea.', lang: 'en', fallback: false, source: 'generated' },
        correctAnswer: 'çay',
        duplicate: false,
      }),
    })
    await user.type(await screen.findByRole('textbox', { name: 'Missing word' }), 'su{Enter}')

    const verdict = await screen.findByText('Not quite')
    expect(verdict).toHaveClass('text-warn')
    expect(verdict.closest('[class*="danger"]')).toBeNull()
    expect(screen.getByText('Çay is the word for tea.')).toHaveAttribute('lang', 'en')
    expect(screen.getByText('Correct answer')).toBeInTheDocument()
  })

  test('keyboard only completes a choose exercise', async () => {
    const { api, user } = runPractice([choose])
    await screen.findByText('çay')

    await user.keyboard('2')
    expect(await screen.findByText('Correct')).toBeInTheDocument()
    expect(submitted(api.calls.submitExercise)[0]?.answer).toBe('tea')
    expect(screen.getByRole('button', { name: 'Continue' })).toHaveFocus()

    await user.keyboard('{Enter}')
    expect(await sessionDone()).toBeInTheDocument()
    expect(api.calls.submitExercise).toHaveLength(1)
  })

  test('a failed check keeps the answer and retries with the same submissionId', async () => {
    let attempt = 0
    const { api, user } = runPractice([cloze, choose], {
      submitExercise: async () => {
        attempt++
        if (attempt === 1) throw new Error('offline')
        return RESULT
      },
    })
    await user.type(await screen.findByRole('textbox', { name: 'Missing word' }), 'çay{Enter}')
    expect(await screen.findByText('Couldn’t check your answer. Try again.')).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Missing word' })).toHaveValue('çay')

    await user.click(screen.getByRole('button', { name: 'Check' }))
    await user.click(await screen.findByRole('button', { name: 'Next' }))
    expect(await screen.findByText('Exercise 2 of 2')).toBeInTheDocument()
    const [first, second] = submitted(api.calls.submitExercise)
    expect(second?.submissionId).toBe(first?.submissionId)
  })

  test('no exercises: says so and lets the learner continue', async () => {
    const { user } = runPractice([])
    expect(await screen.findByText('Nothing to practice for these topics yet.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(await sessionDone()).toBeInTheDocument()
  })

  test('Arabic UI keeps Turkish text tagged lang="tr"', async () => {
    runPractice([reorder], {}, { user: { ...FAKE_USER, uiLocale: 'ar', explanationLocale: 'ar' } })
    const words = await screen.findByRole('group', { name: 'الكلمات' })
    for (const button of within(words).getAllByRole('button')) expect(button).toHaveAttribute('lang', 'tr')
    expect(screen.getByRole('button', { name: 'تحقّق' })).toBeInTheDocument()
  })
})
