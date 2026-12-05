import type { GuruDTO } from '@allemni/contract'
import { useId, type ReactNode } from 'react'
import { useTranslations } from 'use-intl'
import { ErrorState } from '../../app/ErrorState'
import { useNav, useSurface } from '../../app/useAppState'
import { Button, Icon, PageHeader, cn } from '../../primitives'
import { GURU_CARD, GuruCard } from './GuruCard'
import { useGurus } from './useGurus'

const GRID = 'm-0 grid list-none gap-3 p-0 wide:grid-cols-3'

/** The Gurus page (prototype C `viewGurus`): the learner's own, then the presets. */
export function Gurus() {
  const t = useTranslations('gurus')
  const { makeGuru } = useNav()
  const onMac = useSurface() === 'desktop'
  const gurus = useGurus()

  let body: ReactNode
  if (gurus.isError) body = <ErrorState onRetry={() => void gurus.refetch()} pending={gurus.isFetching} />
  else if (!gurus.data) body = <div aria-busy="true" className="min-h-48" />
  else {
    const yours = gurus.data.filter((g) => g.origin !== 'preset')
    const presets = gurus.data.filter((g) => g.origin === 'preset')
    body = (
      <>
        {(onMac || yours.length > 0) && (
          <Section title={t('yours')}>
            <Cards gurus={yours}>
              {onMac && (
                <li className="flex">
                  <button
                    type="button"
                    onClick={() => makeGuru()}
                    className={cn(GURU_CARD, 'min-h-45 items-center justify-center border-dashed border-input text-muted')}
                  >
                    <Icon name="plus" />
                    <span className="font-medium">{t('make.action')}</span>
                    <span className="text-sm">{t('make.cardHint')}</span>
                  </button>
                </li>
              )}
            </Cards>
          </Section>
        )}
        <Section title={t('presets.title')} hint={t('presets.hint')}>
          <Cards gurus={presets} />
        </Section>
      </>
    )
  }

  return (
    <div className="flex flex-col gap-7">
      <div className="flex flex-wrap items-end justify-between gap-2.5">
        <PageHeader icon={<Icon name="users" />} title={t('title')} subtitle={t('subtitle')} />
        {onMac ? (
          <Button variant="primary" onClick={() => makeGuru()}>
            <Icon name="plus" />
            {t('make.action')}
          </Button>
        ) : (
          <p className="m-0 text-sm text-muted">{t('phoneOnly')}</p>
        )}
      </div>
      {body}
    </div>
  )
}

function Section(p: { title: string; hint?: string; children: ReactNode }) {
  const headingId = useId()
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
        <h2 id={headingId} className="text-base font-semibold">
          {p.title}
        </h2>
        {p.hint && <p className="m-0 text-sm text-muted">{p.hint}</p>}
      </div>
      {p.children}
    </section>
  )
}

function Cards(p: { gurus: GuruDTO[]; children?: ReactNode }) {
  return (
    <ul className={GRID}>
      {p.gurus.map((guru) => (
        <li key={guru.id} className="flex">
          <GuruCard guru={guru} />
        </li>
      ))}
      {p.children}
    </ul>
  )
}
