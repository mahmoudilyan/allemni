import type { HTMLAttributes } from 'react'
import { cn } from '../lib/cn'

export type StackGap = 'sm' | 'md' | 'lg'
export type StackDirection = 'block' | 'inline'

const GAP: Record<StackGap, string> = {
  sm: 'gap-2',
  md: 'gap-4',
  lg: 'gap-8',
}

const DIRECTION: Record<StackDirection, string> = {
  block: 'flex-col',
  inline: 'flex-row flex-wrap items-center',
}

export type StackProps = {
  gap?: StackGap
  direction?: StackDirection
} & HTMLAttributes<HTMLDivElement>

export function Stack({ gap = 'md', direction = 'block', className, ...rest }: StackProps) {
  return <div className={cn('flex min-w-0', DIRECTION[direction], GAP[gap], className)} {...rest} />
}
