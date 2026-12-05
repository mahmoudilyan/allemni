import { CEFR_LEVELS, STAGES } from '@allemni/core'
import type { PlanDTO } from '@allemni/contract'
import { useTranslations } from 'use-intl'
import type { TileTone } from '../../../primitives'

/** A topic plan's stage (Basics, Core, Applied, Mastery), not a CEFR level. */
export const isStage = (level: string): level is (typeof STAGES)[number] => STAGES.some((s) => s === level)
const isCefr = (level: string): level is (typeof CEFR_LEVELS)[number] => CEFR_LEVELS.some((l) => l === level)

/**
 * How a rung reads: `label` is what it is called ("A1", or "Basics" for a topic stage) and `line` what it means
 * ("Beginner", or "Words, ideas and the map of the field"). Levels outside both ladders read as themselves.
 */
export function useRungText(): { label(level: string): string; line(level: string): string } {
  const t = useTranslations('common.rung')
  return {
    label: (level) => (isStage(level) ? t(`stage.${level}`) : level),
    line: (level) => (isStage(level) ? t(`line.${level}`) : isCefr(level) ? t(`name.${level}`) : ''),
  }
}

/** A plan's tile color (prototype C): a language plan is tone a, a topic plan tone b. */
export function planTone(plan: Pick<PlanDTO, 'kind'>): TileTone {
  return plan.kind === 'topic' ? 'b' : 'a'
}
