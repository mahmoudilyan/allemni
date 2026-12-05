import { useTranslations } from 'use-intl'
import { Button, Stack } from '../primitives'

export function ErrorState({ onRetry, pending = false }: { onRetry(): void; pending?: boolean }) {
  const t = useTranslations('common')
  return (
    <Stack gap="md" className="mx-auto max-w-prose items-start py-16" role="alert">
      <h1 className="text-xl font-semibold text-pretty">{t('loadError.title')}</h1>
      <p className="text-ink-muted text-pretty">{t('loadError.body')}</p>
      <Button variant="primary" pending={pending} onClick={onRetry}>
        {t('action.retry')}
      </Button>
    </Stack>
  )
}
