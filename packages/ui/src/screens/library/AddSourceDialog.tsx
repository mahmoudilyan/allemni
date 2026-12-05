import { useMutation, useQueryClient } from '@tanstack/react-query'
import { AddWebPageInput, AddYouTubeInput, ApiError, SUGGESTED_CHANNELS, type SuggestedChannel, type AllemniApi } from '@allemni/contract'
import { useId, useState, type FormEvent } from 'react'
import { useTranslations } from 'use-intl'
import { useApi } from '../../app/ApiProvider'
import { useLocaleControl } from '../../app/useAppState'
import { Button, Chip, Dialog, Field, Switch } from '../../primitives'
import { LIBRARY_KEY, useSources } from './Sources'

export type LinkKind = 'web' | 'youtube'

const INPUT = 'min-h-11 w-full rounded-md border border-input bg-card px-3 text-base text-fg desk:min-h-9 aria-invalid:border-warn'
const BREW_COMMAND = 'brew install yt-dlp'

type Failure = 'invalid' | 'yt_dlp_missing' | 'failed'

// The contract's own rule, so a link the Mac would refuse never leaves the form. Null when it is refused.
function addCall(kind: LinkKind, url: string, autoCaptions: boolean): ((api: AllemniApi) => Promise<unknown>) | null {
  if (kind === 'youtube') {
    const parsed = AddYouTubeInput.safeParse({ url, autoCaptions })
    return parsed.success ? (api) => api.addYouTube(parsed.data) : null
  }
  const parsed = AddWebPageInput.safeParse({ url })
  return parsed.success ? (api) => api.addWebPage(parsed.data) : null
}

export function AddSourceDialog({ kind, onClose }: { kind: LinkKind; onClose(): void }) {
  const t = useTranslations('library.add')
  const library = useTranslations('library')
  const api = useApi()
  const queryClient = useQueryClient()
  const formId = useId()
  const [url, setUrl] = useState('')
  const [autoCaptions, setAutoCaptions] = useState(false)
  const [failure, setFailure] = useState<Failure | null>(null)
  const [pending, setPending] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    const add = addCall(kind, url.trim(), autoCaptions)
    if (!add) return setFailure('invalid')
    setFailure(null)
    setPending(true)
    try {
      await add(api)
      void queryClient.invalidateQueries({ queryKey: LIBRARY_KEY })
      onClose()
    } catch (error) {
      setFailure(error instanceof ApiError && error.message === 'yt_dlp_missing' ? 'yt_dlp_missing' : 'failed')
      setPending(false)
    }
  }

  const footer = (
    <>
      <Button variant="ghost" onClick={onClose}>
        {t('cancel')}
      </Button>
      <Button type="submit" form={formId} variant="primary" pending={pending}>
        {t('submit')}
      </Button>
    </>
  )

  return (
    <Dialog title={t(`${kind}.title`)} onClose={onClose} footer={footer}>
      {kind === 'youtube' && <SuggestedChannels onFailure={setFailure} />}
      <form id={formId} noValidate onSubmit={(e) => void submit(e)} className="flex flex-col gap-4">
        <Field
          label={t(`${kind}.label`)}
          description={kind === 'web' ? t('web.hint') : undefined}
          error={failure === 'invalid' ? t(`${kind}.invalid`) : undefined}
        >
          {(control) => (
            <input
              {...control}
              type="url"
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              dir="ltr"
              value={url}
              onChange={(e) => setUrl(e.currentTarget.value)}
              className={INPUT}
            />
          )}
        </Field>
        {kind === 'youtube' && (
          <>
            <div className="flex items-start gap-3">
              <Switch checked={autoCaptions} onChange={setAutoCaptions} label={t('youtube.auto')} className="mt-0.5" />
              <div aria-hidden="true" className="flex flex-col gap-0.5">
                <span className="font-medium">{t('youtube.auto')}</span>
                <span className="text-sm text-muted text-pretty">{t('youtube.autoHint')}</span>
              </div>
            </div>
            <p className="m-0 rounded-md bg-sunken px-3 py-2.5 text-sm text-muted text-pretty">{t('youtube.personal')}</p>
          </>
        )}
      </form>
      {failure === 'yt_dlp_missing' && (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-sm">
          <span className="font-medium text-warn">{t('youtube.ytDlp')}</span>
          <code dir="ltr" className="rounded-sm bg-sunken px-2 py-1 font-mono select-all">
            {BREW_COMMAND}
          </code>
        </div>
      )}
      <p role="alert" className="m-0 text-sm font-medium text-warn empty:hidden">
        {failure === 'failed' ? library('addFailed') : ''}
      </p>
    </Dialog>
  )
}

/** The suggested learner channels, each added on its own; a failed one can be tried again. */
function SuggestedChannels({ onFailure }: { onFailure(failure: Failure | null): void }) {
  const t = useTranslations('library.add.suggested')
  const titleId = useId()
  const sources = useSources()
  if (!sources.data) return <div aria-busy="true" className="min-h-24" />
  const statusOf = (channel: SuggestedChannel) => {
    const rows = sources.data.filter((s) => s.kind === 'youtube' && s.uri === channel.url)
    return rows.length === 0 ? 'new' : rows.every((s) => s.status === 'failed') ? 'failed' : 'added'
  }
  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-1.5">
      <h3 id={titleId} className="text-sm font-medium text-muted">
        {t('title')}
      </h3>
      <ul aria-labelledby={titleId} className="m-0 flex list-none flex-col p-0">
        {SUGGESTED_CHANNELS.map((channel) => (
          <ChannelRow key={channel.id} channel={channel} status={statusOf(channel)} onFailure={onFailure} />
        ))}
      </ul>
    </section>
  )
}

function ChannelRow(p: { channel: SuggestedChannel; status: 'new' | 'failed' | 'added'; onFailure(failure: Failure | null): void }) {
  const t = useTranslations('library.add.suggested')
  const { locale } = useLocaleControl()
  const api = useApi()
  const queryClient = useQueryClient()
  const { channel } = p
  const add = useMutation({
    mutationFn: () => api.addSuggestedChannels({ id: channel.id }),
    onMutate: () => p.onFailure(null),
    onError: (error) => p.onFailure(error instanceof ApiError && error.message === 'yt_dlp_missing' ? 'yt_dlp_missing' : 'failed'),
    onSettled: () => queryClient.invalidateQueries({ queryKey: LIBRARY_KEY }),
  })
  return (
    <li className="flex items-center gap-3 border-t border-border py-2.5 first:border-t-0">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex flex-wrap items-center gap-2">
          <span dir="ltr" className="font-medium">
            {channel.title}
          </span>
          <Chip>{channel.level}</Chip>
        </span>
        <span className="text-sm text-muted text-pretty">{channel.why[locale]}</span>
      </div>
      {p.status === 'added' ? (
        <span className="text-sm text-muted">{t('added')}</span>
      ) : (
        <Button
          variant="secondary"
          pending={add.isPending}
          aria-label={t(p.status === 'failed' ? 'retryLabel' : 'addLabel', { title: channel.title })}
          onClick={() => add.mutate()}
        >
          {t(p.status === 'failed' ? 'retry' : 'add')}
        </Button>
      )}
    </li>
  )
}
