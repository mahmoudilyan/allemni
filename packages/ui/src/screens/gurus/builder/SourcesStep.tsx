import type { GuruSourceDTO } from '@allemni/contract'
import { useId } from 'react'
import { useTranslations } from 'use-intl'
import { Chip, Icon, Panel } from '../../../primitives'
import { sourceTitle, useSources } from '../../library/Sources'
import { Row, SOURCE_ORDER, SOURCE_ROW } from '../GuruProfile'

const LIBRARY_SHOWN = 5

/** Step 4, read-only for now: the start preset's declared sources, and the Library every Guru uses. */
export function SourcesStep({ sources }: { sources: GuruSourceDTO[] }) {
  const t = useTranslations('gurus.make.sources')
  const ts = useTranslations('gurus.sources')
  const library = useSources()
  const libraryId = useId()
  const sorted = SOURCE_ORDER.flatMap((kind) => sources.filter((s) => s.kind === kind))
  const titles = library.data?.map(sourceTitle) ?? []
  const more = titles.length - LIBRARY_SHOWN

  return (
    <>
      {sorted.length > 0 && (
        <Panel>
          <ul className="m-0 list-none p-0">
            {sorted.map((source) => (
              <Row
                key={`${source.kind}:${source.title}`}
                {...SOURCE_ROW[source.kind]}
                title={<bdi>{source.title}</bdi>}
                line={ts(source.kind)}
                end={<Chip>{ts('later')}</Chip>}
              />
            ))}
          </ul>
        </Panel>
      )}
      <section aria-labelledby={libraryId} className="flex flex-col gap-2">
        <h4 id={libraryId} className="flex items-center gap-2 text-sm font-medium">
          <Icon name="library" className="size-4 text-muted" />
          {t('library')}
        </h4>
        {library.data === undefined ? (
          <div aria-busy="true" className="min-h-10" />
        ) : titles.length === 0 ? (
          <p className="m-0 text-sm text-muted">{t('libraryEmpty')}</p>
        ) : (
          <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
            {titles.slice(0, LIBRARY_SHOWN).map((title, i) => (
              <li key={`${i}:${title}`}>
                <Chip className="max-w-60">
                  <bdi className="truncate">{title}</bdi>
                </Chip>
              </li>
            ))}
            {more > 0 && (
              <li>
                <Chip>{t('more', { count: more })}</Chip>
              </li>
            )}
          </ul>
        )}
      </section>
    </>
  )
}
