import type { Exercise, PlacementItem } from '@allemni/core'
import { describe, expect, expectTypeOf, test, vi } from 'vitest'
import {
  AiConnectionInput,
  AnswerPlacementInput,
  apiFromBridge,
  DecideSuggestionInput,
  INPUT_SCHEMAS,
  METHODS,
  SendTalkInput,
  SubmitExerciseInput,
  SubmitTaskReportInput,
  toExerciseDTO,
  toPlacementItemDTO,
  UpdateNoteInput,
  type AppEvent,
  type ExerciseDTO,
  type Method,
  type AllemniApi,
  type AllemniBridge,
} from './index'

const uuid = '6f1c2b0e-8a4d-4c3e-9b7a-1d2e3f4a5b6c'
const otherUuid = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'
const nodeId = 'tr.a1.pronunciation.alphabet-letters'
const sourceQuote = 'Merhaba, nasılsın?'

const cloze: Exercise = { id: 'e1', nodeId, kind: 'cloze', prompt: '___, nasılsın?', answers: ['Merhaba'], hint: { en: 'Hello' }, sourceQuote }
const choose: Exercise = { id: 'e2', nodeId, kind: 'choose', prompt: 'Merhaba', options: ['Hello', 'Bye', 'Yes', 'No'], correct: 0, sourceQuote }
const translate: Exercise = { id: 'e3', nodeId, kind: 'translate', prompt: { en: 'Hello' }, answers: ['Merhaba'], sourceQuote }
const reorder: Exercise = { id: 'e4', nodeId, kind: 'reorder', tokens: ['nasılsın?', 'Merhaba,'], answer: 'Merhaba, nasılsın?', sourceQuote }
const exercises = [cloze, choose, translate, reorder]

describe('toExerciseDTO', () => {
  test('a choose exercise has no correct key', () => {
    const dto = toExerciseDTO(choose)
    expect(dto).toEqual({ id: 'e2', nodeId, kind: 'choose', prompt: 'Merhaba', options: ['Hello', 'Bye', 'Yes', 'No'] })
    expect(dto).not.toHaveProperty('correct')
    expectTypeOf<Extract<ExerciseDTO, { kind: 'choose' }>>().not.toHaveProperty('correct')
  })

  test.each(exercises)('$kind keeps no answer or source quote', (exercise) => {
    const dto = toExerciseDTO(exercise)
    for (const key of ['answers', 'answer', 'correct', 'sourceQuote']) expect(dto).not.toHaveProperty(key)
  })

  test('the learner still gets what they need to answer', () => {
    expect(toExerciseDTO(cloze)).toMatchObject({ prompt: '___, nasılsın?', hint: { en: 'Hello' } })
    expect(toExerciseDTO(translate)).toMatchObject({ prompt: { en: 'Hello' } })
    expect(toExerciseDTO(reorder)).toMatchObject({ tokens: ['nasılsın?', 'Merhaba,'] })
  })
})

test('toPlacementItemDTO drops the answer', () => {
  const item: PlacementItem = {
    id: `A1:${nodeId}:0`, nodeId, level: 'A1', mode: 'recognize', prompt: 'Merhaba', options: ['Bye', 'Hello', 'No', 'Yes'], answer: 'Hello',
  }
  const dto = toPlacementItemDTO(item)
  expect(dto).not.toHaveProperty('answer')
  expect(dto).toEqual({ id: item.id, nodeId, level: 'A1', mode: 'recognize', prompt: 'Merhaba', options: item.options })
})

describe('configureAi', () => {
  const apiKey = 'sk-ant-api03-abcdefghijklmnopqrstuvwxyz'

  test('accepts each mode and an optional budget', () => {
    expect(AiConnectionInput.safeParse({ mode: 'none' }).success).toBe(true)
    expect(AiConnectionInput.safeParse({ mode: 'claude_code', dailyBudgetUsd: 2 }).success).toBe(true)
    expect(AiConnectionInput.safeParse({ mode: 'api_key', apiKey }).success).toBe(true)
  })

  test('the old Claude login mode is gone', () => {
    expect(AiConnectionInput.safeParse({ mode: 'claude_login' }).success).toBe(false)
  })

  test('an apiKey not matching /^sk-ant-/ is an issue', () => {
    const parsed = AiConnectionInput.safeParse({ mode: 'api_key', apiKey: 'sk-proj-abcdefghijklmnopqrstuvwxyz' })
    expect(parsed.success).toBe(false)
    expect(parsed.error?.issues.map((i) => i.path.join('.'))).toEqual(['apiKey'])
  })

  test.each([
    ['too short', { mode: 'api_key', apiKey: 'sk-ant-x' }],
    ['too long', { mode: 'api_key', apiKey: `sk-ant-${'a'.repeat(300)}` }],
    ['budget below 0.1', { mode: 'none', dailyBudgetUsd: 0.05 }],
    ['budget above 50', { mode: 'none', dailyBudgetUsd: 51 }],
    ['unknown mode', { mode: 'openai' }],
  ])('rejects %s', (_, input) => {
    expect(AiConnectionInput.safeParse(input).success).toBe(false)
  })

  test('api_key without a key is a budget change that keeps the stored key', () => {
    expect(AiConnectionInput.parse({ mode: 'api_key', dailyBudgetUsd: 2 })).toEqual({ mode: 'api_key', dailyBudgetUsd: 2 })
  })

  test('a pasted key keeps no surrounding whitespace', () => {
    expect(AiConnectionInput.parse({ mode: 'api_key', apiKey: ` ${apiKey}\n` })).toEqual({ mode: 'api_key', apiKey })
  })
})

describe('free text limits', () => {
  test('sendTalk text of 1001 chars is an issue; 1000 is fine', () => {
    const input = { threadId: uuid, submissionId: otherUuid, text: 'a'.repeat(1001) }
    expect(SendTalkInput.safeParse(input).success).toBe(false)
    expect(SendTalkInput.safeParse({ ...input, text: 'a'.repeat(1000) }).success).toBe(true)
    expect(SendTalkInput.safeParse({ ...input, text: '   ' }).success).toBe(false)
  })

  test('a task report caps at 1000 chars and each answer at 200', () => {
    const input = { submissionId: uuid, checkId: otherUuid, report: 'Ordered çay.', answers: { q1: 'Bir çay lütfen.' } }
    expect(SubmitTaskReportInput.safeParse(input).success).toBe(true)
    expect(SubmitTaskReportInput.safeParse({ ...input, report: 'a'.repeat(1001) }).success).toBe(false)
    expect(SubmitTaskReportInput.safeParse({ ...input, answers: { q1: 'a'.repeat(201) } }).success).toBe(false)
  })

  test('placement answers cap each value at 200', () => {
    const input = { placementId: uuid, answers: { [`A1:${nodeId}:0`]: 'Hello' } }
    expect(AnswerPlacementInput.safeParse(input).success).toBe(true)
    expect(AnswerPlacementInput.safeParse({ ...input, answers: { x: 'a'.repeat(201) } }).success).toBe(false)
  })

  test('a note is 1 to 240 chars', () => {
    expect(UpdateNoteInput.safeParse({ id: uuid, text: 'Prefers grammar explained with Arabic comparisons' }).success).toBe(true)
    expect(UpdateNoteInput.safeParse({ id: uuid, text: 'a'.repeat(241) }).success).toBe(false)
    expect(UpdateNoteInput.safeParse({ id: uuid, text: ' ' }).success).toBe(false)
  })
})

test('every submit needs a uuid submissionId', () => {
  const exercise = { submissionId: uuid, exerciseId: 'e1', nodeId, answer: 'Merhaba' }
  expect(SubmitExerciseInput.safeParse(exercise).success).toBe(true)
  expect(SubmitExerciseInput.safeParse({ ...exercise, submissionId: 'abc' }).success).toBe(false)
  expect(SendTalkInput.safeParse({ threadId: uuid, text: 'Merhaba' }).success).toBe(false)
  expect(SubmitTaskReportInput.safeParse({ checkId: uuid, report: '', answers: {} }).success).toBe(false)
})

test('decideSuggestion takes an ISO week', () => {
  expect(DecideSuggestionInput.safeParse({ week: '2026-W46', id: 's1', accept: true }).success).toBe(true)
  expect(DecideSuggestionInput.safeParse({ week: '2026-46', id: 's1', accept: true }).success).toBe(false)
})

describe('methods', () => {
  const aiMethods = [
    'getAiStatus', 'configureAi', 'testAi',
    'startPlacement', 'answerPlacement', 'startQuickCheck', 'answerQuickCheck',
    'getPractice', 'submitExercise',
    'startTalk', 'sendTalk', 'endTalk',
    'startTaskCheck', 'submitTaskReport',
    'completeSession', 'getWeeklyReview', 'decideSuggestion',
    'listNotes', 'updateNote', 'archiveNote', 'getTutorContextPreview',
  ]

  test('METHODS covers every AllemniApi key', () => {
    expectTypeOf<Exclude<keyof AllemniApi, Method>>().toBeNever()
    expect(METHODS).toEqual(expect.arrayContaining(aiMethods))
    expect(new Set(METHODS).size).toBe(METHODS.length)
  })

  test('methods without input reject any input', () => {
    for (const m of ['getAiStatus', 'testAi', 'startPlacement', 'getWeeklyReview', 'listNotes', 'getTutorContextPreview'] as const) {
      expect(INPUT_SCHEMAS[m].safeParse(undefined).success).toBe(true)
      expect(INPUT_SCHEMAS[m].safeParse({}).success).toBe(false)
    }
  })
})

test('apiFromBridge passes onEvent through to the bridge', () => {
  const unsubscribe = vi.fn()
  const onEvent = vi.fn(() => unsubscribe)
  const api = apiFromBridge({ onEvent } as unknown as AllemniBridge)

  const listener = vi.fn<(e: AppEvent) => void>()
  expect(api.onEvent(listener)).toBe(unsubscribe)
  expect(onEvent).toHaveBeenCalledWith(listener)
})
