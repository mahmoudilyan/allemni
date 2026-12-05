import { cn } from '../lib/cn'

/**
 * The Switch look for a native `<input type="checkbox" role="switch">`, where a `<label for>` and
 * `aria-describedby` hint sit beside it (Settings). Same track, knob and colours as `Switch`.
 */
export const SWITCH_INPUT = cn(
  'relative mt-0.5 h-5 w-8.5 shrink-0 cursor-pointer appearance-none rounded-full bg-press transition-[background-color] duration-150 ease-ui checked:bg-accent',
  "before:absolute before:top-px before:start-px before:size-4 before:rounded-full before:bg-card before:shadow-raised before:content-['']",
  'before:transition-[inset-inline-start] before:duration-150 before:ease-ui checked:before:start-3.75',
  'disabled:cursor-progress disabled:opacity-45',
)

export type SwitchProps = {
  checked: boolean
  onChange(checked: boolean): void
  label: string
  disabled?: boolean
  className?: string
}

// A native button, so Space and Enter toggle it without a key handler.
export function Switch({ checked, onChange, label, disabled, className }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative h-5 w-8.5 shrink-0 rounded-full border border-transparent transition-[background-color] duration-150 ease-ui',
        'before:absolute before:-inset-3 disabled:cursor-not-allowed disabled:opacity-45',
        checked ? 'bg-accent' : 'bg-press',
        className,
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          'absolute top-px size-4 rounded-full bg-card shadow-raised transition-[inset-inline-start] duration-150 ease-ui',
          checked ? 'start-3.75' : 'start-px',
        )}
      />
    </button>
  )
}
