import type { SelectHTMLAttributes } from 'react'
import { cn } from '../lib/cn'

export function Select({ className, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={cn(
        'min-h-11 w-full rounded-md border border-input bg-card px-2.5 text-base text-fg aria-invalid:border-warn disabled:opacity-45 desk:min-h-9',
        className,
      )}
      {...rest}
    />
  )
}
