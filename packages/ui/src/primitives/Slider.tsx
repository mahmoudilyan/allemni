import type { InputHTMLAttributes } from 'react'
import { cn } from '../lib/cn'

export type SliderProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>

export function Slider({ className, ...rest }: SliderProps) {
  return <input type="range" className={cn('min-h-11 w-full accent-accent disabled:opacity-45 desk:min-h-8', className)} {...rest} />
}
