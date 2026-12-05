import { z } from 'zod'
import type { Localized } from '../graph/schema'
import { LOCALES } from '../i18n/locales'

/** `sourceQuote` is verbatim node text the exercise is built from; `checkExercise` enforces it. */
export type Exercise =
  | { id: string; nodeId: string; kind: 'cloze'; prompt: string; answers: string[]; hint: Localized; sourceQuote: string }
  | { id: string; nodeId: string; kind: 'choose'; prompt: string; options: [string, string, string, string]; correct: 0 | 1 | 2 | 3; sourceQuote: string }
  | { id: string; nodeId: string; kind: 'translate'; prompt: Localized; answers: string[]; sourceQuote: string }
  | { id: string; nodeId: string; kind: 'reorder'; tokens: string[]; answer: string; sourceQuote: string }

const LocalizedSchema = z.partialRecord(z.enum(LOCALES), z.string())

const base = { id: z.string().min(1), nodeId: z.string().min(1), sourceQuote: z.string() }

export const ExerciseSchema: z.ZodType<Exercise> = z.discriminatedUnion('kind', [
  z.strictObject({ ...base, kind: z.literal('cloze'), prompt: z.string(), answers: z.array(z.string()), hint: LocalizedSchema }),
  z.strictObject({
    ...base,
    kind: z.literal('choose'),
    prompt: z.string(),
    options: z.tuple([z.string(), z.string(), z.string(), z.string()]),
    correct: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]),
  }),
  z.strictObject({ ...base, kind: z.literal('translate'), prompt: LocalizedSchema, answers: z.array(z.string()) }),
  z.strictObject({ ...base, kind: z.literal('reorder'), tokens: z.array(z.string()), answer: z.string() }),
])
