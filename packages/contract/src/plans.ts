import { TOPIC_METHODS } from '@allemni/core'

/** What `canTeach` reads of a Guru: a `GuruDTO`, or a stored Guru with its skills mapped to `{ id, kind }`. */
export interface TeachingGuru {
  speaks: readonly string[]
  explainsIn: readonly string[]
  skills: readonly { id: string; kind: 'method' | 'helper' }[]
}

/** What `canTeach` reads of a plan; `language` is null for a topic plan. */
export interface TaughtPlan {
  kind: 'language' | 'topic'
  language: string | null
  explanationLocale: string
}

/**
 * Whether a Guru may write and teach a plan. A language plan needs a Guru who speaks its language. A topic plan
 * needs a topic method skill and a Guru who speaks or explains in the plan's explanation language. Main checks every
 * choice with this, and the interface offers only the Gurus it allows.
 */
export function canTeach(guru: TeachingGuru, plan: TaughtPlan): boolean {
  if (plan.kind === 'language') return plan.language !== null && guru.speaks.includes(plan.language)
  const method = guru.skills.find((s) => s.kind === 'method')?.id
  const topicMethod = (TOPIC_METHODS as readonly string[]).includes(method ?? '')
  return topicMethod && (guru.speaks.includes(plan.explanationLocale) || guru.explainsIn.includes(plan.explanationLocale))
}
