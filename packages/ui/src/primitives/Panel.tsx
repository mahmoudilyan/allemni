import type { HTMLAttributes } from 'react'
import { cn } from '../lib/cn'

// Flat panels carry a hairline; a raised one (the one thing to act on, like today's session) carries a shadow instead.
export type PanelProps = { raised?: boolean } & HTMLAttributes<HTMLDivElement>

export function Panel({ raised = false, className, ...rest }: PanelProps) {
  return (
    <div
      className={cn(
        'rounded-lg border bg-card text-fg',
        raised ? 'border-transparent shadow-raised' : 'border-border',
        className,
      )}
      {...rest}
    />
  )
}
