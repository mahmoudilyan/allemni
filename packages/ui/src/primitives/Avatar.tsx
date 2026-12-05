import type { GuruColor } from '@allemni/core'
import { cn } from '../lib/cn'
import { TILE } from './PageHeader'

export type AvatarSize = 'sm' | 'md' | 'lg' | 'xl'

// 22 / 32 / 64 / 88px with radii 7 / 10 / 18 / 24px (prototype C `.avatar`).
const SIZE: Record<AvatarSize, string> = {
  sm: 'size-5.5 rounded-avatar-sm text-avatar-sm',
  md: 'size-8 rounded-avatar-md text-sm leading-none',
  lg: 'size-16 rounded-avatar-lg text-avatar-lg',
  xl: 'size-22 rounded-avatar-xl text-4xl leading-none',
}

export type AvatarProps = {
  /** One letter of any script. */
  face: string
  color: GuruColor
  size: AvatarSize
  /** Without one the Avatar is decoration beside the Guru's name. */
  label?: string
  className?: string
}

/** A Guru's face: a letter on a tile color. */
export function Avatar({ face, color, size, label, className }: AvatarProps) {
  return (
    <span
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={cn('grid shrink-0 place-items-center font-semibold', SIZE[size], TILE[color], className)}
    >
      {face}
    </span>
  )
}
