import type { HTMLAttributes } from 'react'
import { Chip, type ChipTone } from './Chip'

// Plan 2–4 name for Chip. New code uses Chip; status is a StatusIcon, never a word badge.
export type BadgeTone = 'neutral' | 'success' | 'warning' | 'accent'

const TONE: Record<BadgeTone, ChipTone> = { neutral: 'neutral', success: 'ok', warning: 'warn', accent: 'accent' }

export type BadgeProps = { tone: BadgeTone } & HTMLAttributes<HTMLSpanElement>

export function Badge({ tone, ...rest }: BadgeProps) {
  return <Chip tone={TONE[tone]} {...rest} />
}
