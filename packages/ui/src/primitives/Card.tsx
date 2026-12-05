import type { HTMLAttributes } from 'react'
import { cn } from '../lib/cn'
import { Panel } from './Panel'

// Plan 2–4 padded raised surface. New code composes Panel with its own padding.
export function Card({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <Panel raised className={cn('p-6', className)} {...rest} />
}
