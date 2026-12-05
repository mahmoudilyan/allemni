import { useTranslations } from 'use-intl'
import { Button, Icon } from '../../primitives'

// The phone's load error: almost always the Mac is asleep, the app is closed or Tailscale is off.
export function Unreachable({ onRetry, pending }: { onRetry(): void; pending: boolean }) {
  const t = useTranslations('phone.unreachable')
  const common = useTranslations('common')
  return (
    <div role="alert" className="flex flex-col items-center gap-2 px-4 py-16 text-center">
      <div className="mb-2 grid size-13 place-items-center rounded-xl bg-sunken text-muted ring-1 ring-border ring-inset *:size-6.5">
        <Icon name="phone" />
      </div>
      <h1 className="text-2xl font-bold text-balance">{t('title')}</h1>
      <p className="m-0 max-w-prose text-muted text-pretty">{t('body')}</p>
      <Button variant="primary" size="lg" pending={pending} onClick={onRetry} className="mt-3">
        {common('action.retry')}
      </Button>
    </div>
  )
}
