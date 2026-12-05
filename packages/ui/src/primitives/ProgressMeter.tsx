export type ProgressMeterProps = {
  value: number
  max: number
  label: string
}

export function ProgressMeter({ value, max, label }: ProgressMeterProps) {
  return <meter className="progress-meter" min={0} max={max} value={Math.min(Math.max(value, 0), max)} aria-label={label} />
}
