import type { ReactNode } from 'react'

export type EmptyStateProps = {
  icon: ReactNode
  title: ReactNode
  body?: ReactNode
  action?: ReactNode
}

export function EmptyState({ icon, title, body, action }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center gap-2 px-4 py-12 text-center">
      <div className="mb-2 grid size-13 place-items-center rounded-xl bg-sunken text-muted ring-1 ring-border ring-inset *:size-6.5">
        {icon}
      </div>
      <h2 className="text-lg font-semibold text-balance">{title}</h2>
      {body ? <p className="m-0 max-w-prose text-muted text-pretty">{body}</p> : null}
      {action ? <div className="mt-3">{action}</div> : null}
    </div>
  )
}
