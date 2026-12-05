import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslations } from 'use-intl'
import { useApi } from '../../app/ApiProvider'
import { useSurface } from '../../app/useAppState'
import { Icon, PageHeader, TILE, cn, type IconName, type TileTone } from '../../primitives'
import { AddSourceDialog } from './AddSourceDialog'
import { FreeSources } from './FreeSources'
import { LibrarySearch } from './LibrarySearch'
import { Notebook } from './Notebook'
import { LIBRARY_KEY, Sources } from './Sources'

type Tile = 'files' | 'web' | 'youtube' | 'free'

const TILES: { id: Tile; icon: IconName; tone: TileTone }[] = [
  { id: 'files', icon: 'file', tone: 'a' },
  { id: 'web', icon: 'link', tone: 'c' },
  { id: 'youtube', icon: 'video', tone: 'd' },
  { id: 'free', icon: 'quote', tone: 'b' },
]

export function Library() {
  const t = useTranslations('library')
  const common = useTranslations('common')
  // Adding, removing and downloading run on the Mac only; the phone searches and reads.
  const onMac = useSurface() === 'desktop'
  return (
    <div className="flex flex-col gap-7">
      <PageHeader icon={<Icon name="library" />} title={common('nav.library')} subtitle={t('subtitle')} />
      {onMac && <AddTiles />}
      <Sources onMac={onMac} />
      <LibrarySearch />
      <Notebook />
    </div>
  )
}

function AddTiles() {
  const t = useTranslations('library')
  const api = useApi()
  const queryClient = useQueryClient()
  const [open, setOpen] = useState<Exclude<Tile, 'files'> | null>(null)
  // Files go straight to the Mac's file dialog; an empty list means it was cancelled.
  const addFiles = useMutation({
    mutationFn: () => api.addFiles(),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: LIBRARY_KEY }),
  })

  return (
    <div className="flex flex-col gap-2">
      <ul aria-label={t('sources')} className="m-0 grid list-none grid-cols-2 gap-2.5 p-0 wide:grid-cols-4">
        {TILES.map(({ id, icon, tone }) => (
          <li key={id} className="flex">
            <button
              type="button"
              aria-busy={(id === 'files' && addFiles.isPending) || undefined}
              onClick={() => (id === 'files' ? addFiles.mutate() : setOpen(id))}
              className="flex w-full flex-col items-start gap-1 rounded-lg border border-dashed border-input p-3.5 text-start transition-[background-color] duration-150 ease-ui hover:border-solid hover:bg-hover aria-busy:cursor-progress"
            >
              <span className="flex items-center gap-2">
                <span className={cn('grid size-6.5 shrink-0 place-items-center rounded-md *:size-3.75', TILE[tone])}>
                  <Icon name={icon} />
                </span>
                <span className="font-medium">{t(`source.${id}.title`)}</span>
              </span>
              <span className="text-xs text-muted">{t(`source.${id}.body`)}</span>
            </button>
          </li>
        ))}
      </ul>
      <p role="alert" className="m-0 text-sm font-medium text-warn empty:hidden">
        {addFiles.isError ? t('addFailed') : ''}
      </p>
      {(open === 'web' || open === 'youtube') && <AddSourceDialog kind={open} onClose={() => setOpen(null)} />}
      {open === 'free' && <FreeSources onClose={() => setOpen(null)} />}
    </div>
  )
}
