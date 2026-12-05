import type { ButtonHTMLAttributes, Ref } from 'react'
import { cn } from '../lib/cn'
import { Icon, type IconName } from './icons'

// `quiet` is the Plan 2–4 accent text button; screens move to `ghost` as Tasks 4–8 restyle them.
export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'quiet'
export type ButtonSize = 'md' | 'lg'

export type ButtonProps = {
  variant: ButtonVariant
  size?: ButtonSize
  pending?: boolean
} & ButtonHTMLAttributes<HTMLButtonElement>

const VARIANT: Record<ButtonVariant, string> = {
  primary: 'border-transparent bg-accent text-accent-ink enabled:hover:brightness-95',
  secondary: 'border-input bg-card text-fg enabled:hover:bg-hover',
  ghost: 'border-transparent bg-transparent text-muted enabled:hover:bg-hover enabled:hover:text-fg',
  quiet: 'border-transparent bg-transparent text-accent enabled:hover:bg-accent-soft',
}

// 44px tall below the desk breakpoint, where fingers replace the pointer.
const SIZE: Record<ButtonSize, string> = {
  md: 'min-h-11 px-3 text-control desk:min-h-8.5',
  lg: 'min-h-11 px-4 text-base desk:min-h-10',
}

export function buttonClass(variant: ButtonVariant, size: ButtonSize = 'md'): string {
  return cn(
    'inline-flex items-center justify-center gap-1.75 whitespace-nowrap rounded-md border font-medium',
    'transition-[scale,background-color,color,filter] duration-150 ease-out motion-safe:enabled:active:scale-96',
    'disabled:cursor-not-allowed disabled:opacity-45 aria-busy:cursor-progress',
    VARIANT[variant],
    SIZE[size],
  )
}

export function Button({ variant, size = 'md', pending = false, disabled, type = 'button', className, ...rest }: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || pending}
      aria-busy={pending || undefined}
      className={cn(buttonClass(variant, size), className)}
      {...rest}
    />
  )
}

export type IconButtonProps = {
  icon: IconName
  label: string
  variant?: Exclude<ButtonVariant, 'quiet'>
  ref?: Ref<HTMLButtonElement>
} & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children' | 'aria-label'>

export function IconButton({ icon, label, variant = 'ghost', type = 'button', className, ...rest }: IconButtonProps) {
  return (
    <button type={type} aria-label={label} className={cn(buttonClass(variant), 'w-11 px-0 desk:w-8.5', className)} {...rest}>
      <Icon name={icon} />
    </button>
  )
}
