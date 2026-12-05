import { useQuery } from '@tanstack/react-query'
import { useEffect, useId, useRef } from 'react'
import { useFormatter, useTranslations } from 'use-intl'
import { useApi } from '../../app/ApiProvider'
import { Button, Icon, PageHeader } from '../../primitives'
import { AI_STATUS_KEY, AiSection } from '../settings/AiSection'

const USES = ['plans', 'talk', 'checks'] as const

// First run, after Welcome and before New plan: what AI does in Allemni, the same connection choices as
// Settings → AI for Gurus (the very same component), and "Not now". Skipping it leaves AI off.
export function WelcomeAi({ onDone }: { onDone(): void }) {
  const t = useTranslations('welcome.ai')
  const format = useFormatter()
  const api = useApi()
  const status = useQuery({ queryKey: AI_STATUS_KEY, queryFn: () => api.getAiStatus() })
  const usesId = useId()
  // The budget a new learner starts with, as stored; Settings can change it.
  const budget = format.number(status.data?.dailyBudgetUsd ?? 1, { style: 'currency', currency: 'USD' })
  const connected = status.data !== undefined && status.data.mode !== 'none'
  // The step replaces Welcome in place, so focus follows it.
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => root.current?.focus(), [])

  return (
    <div ref={root} tabIndex={-1} className="mx-auto flex w-full max-w-120 flex-col gap-7 outline-none desk:pt-6">
      <PageHeader icon={<Icon name="brain" />} title={t('title')} subtitle={t('body')} />

      <section aria-labelledby={usesId} className="flex flex-col gap-2">
        <h2 id={usesId} className="text-base font-semibold">
          {t('uses.title')}
        </h2>
        <ul className="flex list-disc flex-col gap-1 ps-5 text-pretty marker:text-muted">
          {USES.map((use) => (
            <li key={use}>{t(`uses.${use}`)}</li>
          ))}
        </ul>
        <p className="text-sm text-muted text-pretty">{t('privacy')}</p>
      </section>

      <div className="flex flex-col gap-4">
        <p className="text-pretty">{t('choose')}</p>
        <AiSection suggest="api_key" />
        <p className="text-sm text-muted text-pretty">{t('cost', { budget })}</p>
      </div>

      <div className="flex flex-col gap-3">
        <p className="text-sm text-muted text-pretty">{t('notNowNote')}</p>
        <Button variant={connected ? 'primary' : 'secondary'} size="lg" onClick={onDone} className="self-start">
          {connected ? t('continue') : t('notNow')}
        </Button>
      </div>
    </div>
  )
}
