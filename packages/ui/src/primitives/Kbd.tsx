import type { HTMLAttributes } from 'react'
import { cn } from '../lib/cn'

export function Kbd({ className, ...rest }: HTMLAttributes<HTMLElement>) {
  return (
    <kbd
      className={cn(
        'inline-flex items-center rounded-xs border border-border px-1.25 py-0.75 font-sans text-2xs font-medium text-muted',
        className,
      )}
      {...rest}
    />
  )
}
