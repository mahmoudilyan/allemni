import type { GuruDTO } from '@allemni/contract'
import type { ReactNode } from 'react'
import { useLocale, useTranslations } from 'use-intl'
import { useNav } from '../../app/useAppState'
import { Avatar, Chip, Icon, cn } from '../../primitives'

/** The card hovers raised like a hub card; a raised surface keeps a transparent border for forced colors. */
export const GURU_CARD = cn(
  'relative flex w-full flex-col gap-2.5 rounded-lg border border-border bg-card p-4.5 text-start',
  'transition-[box-shadow,border-color] duration-150 ease-ui hover:border-transparent hover:shadow-raised',
)

/** Who made the Guru, as the card's corner chip and the profile's chip say it. */
export function OriginChip({ guru, kind }: { guru: GuruDTO; kind: 'card' | 'profile' }) {
  const t = useTranslations('gurus')
  const card = kind === 'card'
  if (guru.origin === 'preset') return <Chip>{t(card ? 'card.allemni' : 'profile.chip.preset')}</Chip>
  const label =
    guru.origin === 'copy' && guru.copyOf
      ? t(card ? 'card.copyOf' : 'profile.chip.copy', { preset: guru.copyOf })
      : t(card ? 'card.yours' : 'profile.chip.user')
  return <Chip tone="accent">{label}</Chip>
}

/** A Guru in the gallery (prototype C `guruCard`): opens its profile. */
export function GuruCard({ guru }: { guru: GuruDTO }) {
  const t = useTranslations('gurus.card')
  const { openGuru } = useNav()
  const latin = useLocale() !== 'ar'
  const youtube = guru.sources.filter((s) => s.kind === 'youtube_library').length
  const books = guru.sources.filter((s) => s.kind === 'book').length
  return (
    <button type="button" onClick={() => openGuru(guru.id)} className={GURU_CARD}>
      <span className="absolute end-3.5 top-4">
        <OriginChip guru={guru} kind="card" />
      </span>
      <Avatar face={guru.face} color={guru.color} size="lg" />
      <h3 className={cn('text-title font-semibold', latin && 'font-display')}>
        <bdi>{guru.name}</bdi>
      </h3>
      <p className="m-0 text-sm text-muted text-pretty">
        {guru.blurb
          ? t.rich('role', { role: guru.role, blurb: guru.blurb, b: (chunks: ReactNode) => <b className="font-medium text-fg">{chunks}</b> })
          : <b className="font-medium text-fg">{guru.role}</b>}
      </p>
      <span className="flex flex-wrap gap-1">
        {guru.skills.slice(0, 2).map((skill) => (
          <Chip key={skill.id}>{skill.name}</Chip>
        ))}
        {youtube > 0 && <CountChip icon="video" count={youtube} label={t('youtube', { count: youtube })} />}
        {books > 0 && <CountChip icon="book" count={books} label={t('books', { count: books })} />}
      </span>
    </button>
  )
}

function CountChip(p: { icon: 'video' | 'book'; count: number; label: string }) {
  return (
    <Chip role="img" aria-label={p.label} className="tabular-nums">
      <Icon name={p.icon} className="size-3.5" />
      {p.count}
    </Chip>
  )
}
