import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useReducer, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { useTranslations } from 'use-intl'
import { useApi } from '../../app/ApiProvider'
import { useLocaleControl, useNav } from '../../app/useAppState'
import { Button, Dialog, Icon, Stepper } from '../../primitives'
import { settingsHref } from '../settings/Settings'
import { CallingStep } from './builder/CallingStep'
import { CraftStep } from './builder/CraftStep'
import { draftReducer, emptyDraft, fromGuru, stepErrors, STEPS, toInput, type Draft, type DraftField, type Step } from './builder/draft'
import { MeetStep } from './builder/MeetStep'
import { SourcesStep } from './builder/SourcesStep'
import { VoiceStep } from './builder/VoiceStep'
import { WhoStep } from './builder/WhoStep'
import { GURUS_KEY, invalidateGuruVoice, useGuru, useGurus } from './useGurus'

// Where a discarded draft goes: closed, or on to Settings → Voice.
type Leave = 'close' | 'settings'

const HINTED: ReadonlySet<Step> = new Set(['who', 'calling', 'craft', 'sources'])

/**
 * Make a Guru (prototype C `renderModal`): six steps, Who · Calling · Craft · Sources · Voice · Meet.
 * With `editId` it edits the learner's own Guru (a copy opens on `step: 'calling'`).
 */
export function MakeGuruDialog({ editId, step: startStep, onClose }: { editId?: string; step?: Step; onClose(): void }) {
  const t = useTranslations('gurus.make')
  const api = useApi()
  const queryClient = useQueryClient()
  const { openGuru, go } = useNav()
  const { locale } = useLocaleControl()
  const editing = useGuru(editId ?? null)
  const gurus = useGurus()
  const presets = gurus.data?.filter((g) => g.origin === 'preset') ?? []

  // The draft as it opened, to know whether closing loses anything; an edit has none until its Guru loads.
  const [base, setBase] = useState<Draft | null>(() => (editId ? null : emptyDraft(locale)))
  const [draft, dispatch] = useReducer(draftReducer, base ?? emptyDraft(locale))
  if (editId && base === null && editing.data) {
    const loaded = fromGuru(editing.data)
    setBase(loaded)
    dispatch({ type: 'reset', draft: loaded })
  }

  const [startId, setStartId] = useState('')
  const [index, setIndex] = useState(() => Math.max(0, STEPS.indexOf(startStep ?? 'who')))
  const [attempted, setAttempted] = useState<ReadonlySet<Step>>(new Set())
  const [save, setSave] = useState<'idle' | 'pending' | 'failed'>('idle')
  const [leaving, setLeaving] = useState<Leave | null>(null)
  const fields = useRef<Partial<Record<DraftField, HTMLElement | null>>>({})
  const step = STEPS[index] ?? 'who'
  const dirty = base !== null && JSON.stringify(draft) !== JSON.stringify(base)
  const shown = attempted.has(step) ? stepErrors(draft, step)[0] : undefined

  // A new step's question takes focus, so it is announced; opening leaves focus on the window.
  const heading = useRef<HTMLHeadingElement>(null)
  const seen = useRef(index)
  useEffect(() => {
    if (seen.current === index) return
    seen.current = index
    heading.current?.focus()
  }, [index])

  const stepProps = {
    draft,
    dispatch,
    error: (field: DraftField) => (shown?.field === field ? t(`errors.${shown.message}`) : undefined),
    fieldRef: (field: DraftField) => (element: HTMLElement | null) => {
      fields.current[field] = element
    },
  }

  function show(next: number) {
    setSave('idle')
    setIndex(next)
  }

  function onContinue() {
    const errors = stepErrors(draft, step)
    if (errors.length === 0) return show(index + 1)
    setAttempted((a) => new Set(a).add(step))
    const first = errors[0]
    if (first) fields.current[first.field]?.focus()
  }

  function leave(then: Leave) {
    onClose()
    if (then === 'settings') {
      history.replaceState(null, '', settingsHref('voice'))
      go('settings')
    }
  }

  function requestLeave(then: Leave = 'close') {
    if (dirty) setLeaving(then)
    else leave(then)
  }

  function startFrom(id: string) {
    setStartId(id)
    dispatch({ type: 'startFrom', guru: presets.find((g) => g.id === id) ?? null, locale })
  }

  async function saveGuru() {
    if (save === 'pending' || base === null) return
    // Every step is checked again: a draft can reach Meet only valid, but Back and the stepper skip nothing.
    const bad = STEPS.find((s) => stepErrors(draft, s).length > 0)
    if (bad) {
      setAttempted(new Set(STEPS))
      return show(STEPS.indexOf(bad))
    }
    setSave('pending')
    try {
      const input = toInput(draft)
      const saved = editId ? await api.updateGuru({ id: editId, ...input }) : await api.createGuru(input)
      // An edit can change who teaches a plan (its name, its voice); a new Guru with a voice is heard only once chosen.
      if (editId || input.voice) await invalidateGuruVoice(queryClient)
      else await queryClient.invalidateQueries({ queryKey: GURUS_KEY })
      onClose()
      openGuru(saved.id)
    } catch {
      setSave('failed')
    }
  }

  const editName = editing.data?.name
  const eyebrow = (
    <>
      <Icon name="users" className="size-3.5" />
      <span>{editId ? t.rich('eyebrowEdit', { name: editName ?? '', bdi: (chunks) => <bdi>{chunks}</bdi> }) : t('eyebrow')}</span>
    </>
  )
  const names = STEPS.map((s) => t(`steps.${s}`))
  const last = index === STEPS.length - 1
  const sources = editing.data?.sources ?? presets.find((g) => g.id === startId)?.sources ?? []

  let body
  if (base === null) {
    body = editing.isError ? (
      <p role="alert" className="m-0 text-sm font-medium text-warn">
        {t('loadError')}
      </p>
    ) : (
      <div aria-busy="true" className="min-h-48" />
    )
  } else {
    body = (
      <>
        <div className="flex flex-col gap-1">
          <h3 ref={heading} tabIndex={-1} className="text-lg font-semibold text-balance focus:outline-none">
            {step === 'meet' ? t.rich('meet.question', { name: draft.name.trim(), bdi: (chunks) => <bdi>{chunks}</bdi> }) : t(`${step}.question`)}
          </h3>
          {HINTED.has(step) && <p className="m-0 text-sm text-muted text-pretty">{t(`${step as 'who'}.hint`)}</p>}
        </div>
        {step === 'who' && (
          <WhoStep {...stepProps} locale={locale} presets={editId ? null : presets} startId={startId} onStartFrom={startFrom} />
        )}
        {step === 'calling' && <CallingStep {...stepProps} />}
        {step === 'craft' && <CraftStep {...stepProps} locale={locale} />}
        {step === 'sources' && <SourcesStep sources={sources} />}
        {step === 'voice' && <VoiceStep draft={draft} dispatch={dispatch} onSettings={() => requestLeave('settings')} />}
        {step === 'meet' && <MeetStep draft={draft} sources={sources.length} locale={locale} />}
        {save === 'failed' && (
          <p role="alert" className="m-0 text-sm font-medium text-warn">
            {t('saveError')}
          </p>
        )}
      </>
    )
  }

  return (
    <Dialog
      title={names[index]}
      eyebrow={eyebrow}
      onClose={() => requestLeave()}
      below={
        <Stepper
          steps={names}
          current={index}
          label={t('stepper')}
          onPick={show}
          compact={t('compact', { n: index + 1, total: STEPS.length, step: names[index] ?? '' })}
        />
      }
      footer={
        <>
          <Button variant="ghost" onClick={index > 0 ? () => show(index - 1) : () => requestLeave()}>
            {index > 0 ? t('back') : t('cancel')}
          </Button>
          {last ? (
            <Button variant="primary" size="lg" pending={save === 'pending'} disabled={base === null} onClick={() => void saveGuru()}>
              {t('save')}
            </Button>
          ) : (
            <Button variant="primary" size="lg" disabled={base === null} onClick={onContinue}>
              {t('continue')}
            </Button>
          )}
        </>
      }
    >
      {body}
      {leaving && (
        <DiscardDialog
          onKeep={() => setLeaving(null)}
          onDiscard={() => {
            // The confirmation closes first, so focus goes back through it to where the learner was, then to the opener.
            flushSync(() => setLeaving(null))
            leave(leaving)
          }}
        />
      )}
    </Dialog>
  )
}

function DiscardDialog({ onKeep, onDiscard }: { onKeep(): void; onDiscard(): void }) {
  const t = useTranslations('gurus.make.discard')
  return (
    <Dialog
      title={t('title')}
      onClose={onKeep}
      footer={
        <>
          <Button variant="ghost" onClick={onKeep}>
            {t('keep')}
          </Button>
          <Button variant="primary" onClick={onDiscard}>
            {t('confirm')}
          </Button>
        </>
      }
    >
      <p className="m-0 text-pretty">{t('body')}</p>
    </Dialog>
  )
}
