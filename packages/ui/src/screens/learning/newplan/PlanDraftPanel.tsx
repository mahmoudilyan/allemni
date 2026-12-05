import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { CreatePlanInput, CreatePlanResultDTO, DraftPlanInput, DraftStepDTO, GuruRefDTO, PlanDraftDTO, PlanEstimateDTO } from '@allemni/contract'
import { type MouseEvent, type ReactElement, type ReactNode, useEffect, useId, useState } from 'react'
import { useFormatter, useTranslations } from 'use-intl'
import { useApi } from '../../../app/ApiProvider'
import { useNav } from '../../../app/useAppState'
import { Avatar, Button, Chip, cn, Field, Icon, Switch, TILE } from '../../../primitives'
import { settingsHref } from '../../settings/Settings'
import { JobSteps } from '../../today/JobSteps'
import { TEXT_INPUT } from './WhatStep'
import { applyDraft, DRAFTS_KEY, usePlanDraft } from './usePlanDrafts'
import { useRungText } from './rungs'

const LINK = 'font-medium text-accent hover:underline'
const NOTE = 'm-0 flex gap-2.5 rounded-md bg-sunken px-3.5 py-2.5 text-sm text-muted text-pretty'
const bdi = (chunks: ReactNode) => <bdi>{chunks}</bdi>
/** A dollar amount stays left-to-right inside Arabic, so "US$0.15–US$0.40" reads in order. */
const usdTag = (chunks: ReactNode) => <bdi dir="ltr">{chunks}</bdi>

/** The window around the panel: the New plan dialog draws the body and the footer the panel gives it. */
export type DraftFrame = (body: ReactNode, footer: ReactNode) => ReactElement

export type PlanDraftPanelProps = {
  /** What to write; null when the window was opened on a draft (Today's card). */
  input: DraftPlanInput | null
  /** The built-in course's createPlan, for a language with one; null otherwise. */
  builtIn: CreatePlanInput | null
  /** The built-in plan's default name: the language's name. */
  builtInName: string
  draftId: string | null
  onDraft(id: string | null): void
  onWeb(web: boolean): void
  onBack?(): void
  onClose(): void
  /** The plan exists; `ownMaterials`: open the Library next. */
  onMade(result: CreatePlanResultDTO): Promise<void>
  frame: DraftFrame
}

/**
 * The New plan window's Draft step (prototype C `newDraft` + `genPanel`): before (the estimate, with no AI call),
 * writing (the four steps, live), ready (the Guru's plan to name and make) and failed (why, and what next).
 */
export function PlanDraftPanel(p: PlanDraftPanelProps) {
  return p.draftId ? <Drafted {...p} draftId={p.draftId} /> : <Before {...p} />
}

type Request = 'idle' | 'pending' | 'failed'

/** Runs one request at a time; a failure leaves the window open and says so. */
function useRequest(): [Request, (run: () => Promise<unknown>) => Promise<void>] {
  const [request, setRequest] = useState<Request>('idle')
  async function run(task: () => Promise<unknown>) {
    if (request === 'pending') return
    setRequest('pending')
    try {
      await task()
      setRequest('idle')
    } catch {
      setRequest('failed')
    }
  }
  return [request, run]
}

/** "Settings → AI for Gurus" as a link that closes the window and opens that page. */
function useSettingsLink(onClose: () => void) {
  const { go } = useNav()
  const href = settingsHref('ai')
  return (chunks: ReactNode) => (
    <a
      href={href}
      className={LINK}
      onClick={(event: MouseEvent<HTMLAnchorElement>) => {
        event.preventDefault()
        onClose()
        history.replaceState(null, '', href)
        go('settings')
      }}
    >
      {chunks}
    </a>
  )
}

function useUsd(): (usd: number) => string {
  const format = useFormatter()
  return (usd) => format.number(usd, { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function Before(p: PlanDraftPanelProps) {
  const t = useTranslations('learning.newPlan')
  const api = useApi()
  const queryClient = useQueryClient()
  const link = useSettingsLink(p.onClose)
  const [name, setName] = useState(p.builtInName)
  const [request, run] = useRequest()
  const [refusal, setRefusal] = useState<string | null>(null)
  const input = p.input
  // No AI call: only the price and time of writing, and what is left of today's budget.
  const estimate = useQuery({ queryKey: ['planEstimate', input], queryFn: () => api.estimatePlan(input as DraftPlanInput), enabled: input !== null })
  const e = estimate.data
  const ready = e?.ai === 'ready'
  const builtIn = p.builtIn !== null && e?.fallback === 'seed'

  function makeBuiltIn() {
    if (!p.builtIn) return
    const plan = p.builtIn
    const custom = name.trim()
    return run(async () => p.onMade(await api.createPlan({ ...plan, ...(custom && custom !== p.builtInName && { name: custom }) })))
  }

  function draft() {
    if (!input) return
    setRefusal(null)
    return run(async () => {
      try {
        const created = await api.draftPlan(input)
        applyDraft(queryClient, created)
        await queryClient.invalidateQueries({ queryKey: DRAFTS_KEY })
        p.onDraft(created.id)
      } catch (error) {
        setRefusal(error instanceof Error ? error.message : null)
        throw error
      }
    })
  }

  // Back on the start side always, so the one primary stays on the end side.
  const back = p.onBack ? (
    <Button variant="ghost" onClick={p.onBack}>
      {t('back')}
    </Button>
  ) : (
    <span />
  )

  if (!e) return p.frame(<div aria-busy="true" className="min-h-36" />, back)

  // Without AI: Turkish falls back to the bundled course and says so; anything else cannot be written.
  if (!ready) {
    const why = e.ai === 'not_configured' ? 'needsAi' : e.ai === 'budget_exceeded' ? 'overBudget' : 'aiNotReady'
    const body = builtIn ? (
      <>
        <p className={NOTE}>
          <Icon name="book" className="mt-0.5" />
          {e.ai === 'not_configured' ? t('draft.builtInNote') : t.rich('draft.aiNotReady', { link })}
        </p>
        <PlanNameField value={name} onChange={setName} />
        <Failed request={request} message={t('draft.createError')} />
      </>
    ) : (
      <p className={NOTE}>
        <Icon name="spark" className="mt-0.5" />
        <span>{t.rich(`draft.${why}`, { link })}</span>
      </p>
    )
    const footer = (
      <>
        {back}
        {builtIn && (
          <Button variant="primary" size="lg" pending={request === 'pending'} onClick={() => void makeBuiltIn()}>
            {t('draft.make')}
          </Button>
        )}
      </>
    )
    return p.frame(body, footer)
  }

  const body = (
    <>
      <EstimateCard estimate={e} />
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <span className="block font-semibold">{t('draft.web')}</span>
          <span className="block text-sm text-muted text-pretty">{t('draft.webHint')}</span>
        </div>
        <Switch checked={input?.web !== false} label={t('draft.web')} onChange={p.onWeb} className="mt-0.5" />
      </div>
      {!e.fits && (
        <p role="status" className="m-0 text-sm font-medium text-warn text-pretty">
          {t.rich('draft.overBudget', { link })}
        </p>
      )}
      {builtIn && (
        <button type="button" onClick={() => void makeBuiltIn()} className={cn(LINK, 'self-start text-sm')}>
          {t('draft.useBuiltIn')}
        </button>
      )}
      <Failed request={request} message={refusal === 'over_budget' ? t.rich('draft.overBudget', { link }) : refusal === 'not_configured' ? t.rich('draft.needsAi', { link }) : t('draft.error')} />
    </>
  )
  const footer = (
    <>
      {back}
      <Button variant="primary" size="lg" disabled={!e.fits} pending={request === 'pending'} onClick={() => void draft()}>
        {t('draft.start')}
      </Button>
    </>
  )
  return p.frame(body, footer)
}

function Failed({ request, message }: { request: Request; message: ReactNode }) {
  return (
    <p role="alert" className="m-0 text-sm font-medium text-warn empty:hidden">
      {request === 'failed' ? message : null}
    </p>
  )
}

function EstimateCard({ estimate }: { estimate: PlanEstimateDTO }) {
  const t = useTranslations('learning.newPlan.draft')
  const usd = useUsd()
  return (
    <div className="flex items-start gap-2.5 rounded-md bg-sunken px-3.5 py-2.5 text-sm text-muted">
      <Icon name="spark" aria-hidden="true" className="mt-0.5" />
      <div className="flex flex-col gap-1">
        <p className="m-0 font-medium text-fg tabular-nums">
          {t.rich('estimate', { low: usd(estimate.usd.low), high: usd(estimate.usd.high), min: estimate.minutes.low, max: estimate.minutes.high, usd: usdTag })}
        </p>
        <p className="m-0 tabular-nums">{t.rich('budget', { remaining: usd(estimate.remainingUsd), budget: usd(estimate.dailyBudgetUsd), usd: usdTag })}</p>
      </div>
    </div>
  )
}

function PlanNameField({ value, onChange, code, tone }: { value: string; onChange(name: string): void; code?: string | null; tone?: 'a' | 'b' }) {
  const t = useTranslations('learning.newPlan.draft')
  return (
    <div className="flex items-end gap-3">
      {code && (
        <span aria-hidden="true" className={cn('grid size-10 shrink-0 place-items-center rounded-lg text-xs font-semibold', TILE[tone ?? 'a'])}>
          {code}
        </span>
      )}
      <div className="min-w-0 flex-1">
        <Field label={t('name')}>
          {(control) => (
            <input {...control} type="text" dir="auto" maxLength={60} value={value} onChange={(e) => onChange(e.currentTarget.value)} className={cn(TEXT_INPUT, 'font-semibold')} />
          )}
        </Field>
      </div>
    </div>
  )
}

/** One of the Guru's turns (prototype `.turn`): the face, the name, and a bubble. */
function GuruTurn({ guru, children }: { guru: GuruRefDTO; children: ReactNode }) {
  return (
    <div className="flex items-start gap-2.5">
      <Avatar face={guru.face} color={guru.color} size="sm" className="mt-5" />
      <div className="min-w-0 flex-1">
        <bdi className="mb-1 block text-xs font-medium text-muted">{guru.name}</bdi>
        <div className="rounded-xl rounded-ss-xs bg-sunken px-3.5 py-2.5 text-md text-pretty break-words">{children}</div>
      </div>
    </div>
  )
}

/** The four rows of writing a plan, with their prototype lines, reasons and count chips. */
export function DraftSteps({ draft, className }: { draft: PlanDraftDTO; className?: string }) {
  const t = useTranslations('learning.newPlan.draft')
  const rung = useRungText()
  const level = draft.ladder.find((r) => r.state === 'now')?.level ?? draft.ladder[0]?.level ?? ''
  const line = (step: DraftStepDTO): string => {
    if (step.status === 'skipped' && step.id === 'clips') return t('steps.clips.skipped')
    if (step.status === 'failed') {
      const failure = step.error === 'missing_core' ? 'missing_core' : (draft.failure ?? 'failed')
      if (failure === 'missing_core') {
        return t('failure.missing_core', { count: draft.missingCore.length, level: rung.label(level), list: draft.missingCore.join(', ') })
      }
      return t(`failure.${(['budget', 'invalid_output', 'unavailable', 'not_configured', 'cancelled'] as const).find((f) => f === step.error) ?? failure}`)
    }
    if (step.id === 'sources' || step.id === 'graph') return t(`steps.${step.id}.${draft.kind}`)
    return t(`steps.${step.id}.line`)
  }
  const chip = (step: DraftStepDTO): ReactNode => {
    if (step.status !== 'done') return null
    const { counts } = draft
    // Green only for what went well: sources opened, topics written, every topic sourced. Zeros say nothing.
    const chips: Record<DraftStepDTO['id'], { text: string; ok: boolean } | null> = {
      sources:
        counts.checked > 0
          ? { text: t('counts.sources', { count: counts.sources, checked: counts.checked }), ok: true }
          : counts.sources > 0
            ? { text: t('counts.sourcesCited', { count: counts.sources }), ok: false }
            : null,
      graph: counts.topics > 0 ? { text: t('counts.topics', { count: counts.topics }), ok: true } : null,
      critic: counts.unverified > 0 ? { text: t('counts.unverified', { count: counts.unverified }), ok: false } : null,
      clips: counts.clips > 0 ? { text: t('counts.clips', { count: counts.clips }), ok: true } : null,
    }
    const chip = chips[step.id]
    return chip && <Chip tone={chip.ok ? 'ok' : 'neutral'}>{chip.text}</Chip>
  }
  return <JobSteps steps={draft.steps} label={(s) => t(`steps.${s.id}.title`)} detail={line} aside={chip} className={className} />
}

function Drafted(p: PlanDraftPanelProps & { draftId: string }) {
  const t = useTranslations('learning.newPlan')
  const api = useApi()
  const queryClient = useQueryClient()
  const usd = useUsd()
  const rung = useRungText()
  const query = usePlanDraft(p.draftId)
  const draft = query.data
  const [name, setName] = useState<string | null>(null)
  const [request, run] = useRequest()
  const headingId = useId()

  // A draft the learner discarded elsewhere (or one already made) is gone: back to the start of the step.
  useEffect(() => {
    if (query.isError) p.onDraft(null)
  }, [query.isError, p])

  if (!draft) return p.frame(<div aria-busy="true" className="min-h-36" />, null)

  async function act(task: () => Promise<PlanDraftDTO>) {
    await run(async () => {
      const next = await task()
      applyDraft(queryClient, next)
      await queryClient.invalidateQueries({ queryKey: DRAFTS_KEY })
    })
  }

  const discard = (
    <Button
      variant="ghost"
      onClick={() =>
        void run(async () => {
          await api.discardPlanDraft({ id: draft.id })
          await queryClient.invalidateQueries({ queryKey: DRAFTS_KEY })
          p.onDraft(null)
          p.onClose()
        })
      }
    >
      {t('draft.discard')}
    </Button>
  )
  const error = <Failed request={request} message={t('draft.error')} />

  if (draft.status === 'writing') {
    const body = (
      <>
        <GuruTurn guru={draft.guru}>{t.rich('draft.writing', { guru: draft.guru.name, bdi })}</GuruTurn>
        <DraftSteps draft={draft} />
        <p className="m-0 text-sm text-muted text-pretty">{t.rich('draft.closeNote', { guru: draft.guru.name, bdi })}</p>
        {error}
      </>
    )
    const footer = (
      <>
        <Button variant="ghost" onClick={p.onClose}>
          {t('close')}
        </Button>
        <Button variant="secondary" pending={request === 'pending'} onClick={() => void act(() => api.cancelPlanDraft({ id: draft.id }))}>
          {t('draft.stop')}
        </Button>
      </>
    )
    return p.frame(body, footer)
  }

  if (draft.status === 'failed' || draft.status === 'cancelled') {
    const turkishCore = draft.failure === 'missing_core' && p.builtIn !== null
    const body = (
      <>
        <DraftSteps draft={draft} />
        {error}
      </>
    )
    const footer = (
      <>
        {discard}
        <div className="flex flex-wrap gap-2.5">
          {turkishCore && p.builtIn && (
            <Button variant="secondary" onClick={() => void run(async () => p.onMade(await api.createPlan(p.builtIn as CreatePlanInput)))}>
              {t('draft.useBuiltInButton')}
            </Button>
          )}
          <Button variant="primary" size="lg" pending={request === 'pending'} onClick={() => void act(() => api.rewritePlanDraft({ id: draft.id }))}>
            {t('draft.continue')}
          </Button>
        </div>
      </>
    )
    return p.frame(body, footer)
  }

  // Ready: the Guru's plan, to name and make.
  const value = name ?? draft.name ?? ''
  const language = draft.kind === 'language'
  const written = draft.ladder
  const make = () =>
    run(async () => {
      const result = await api.makePlanFromDraft({ draftId: draft.id, ...(value.trim() && { name: value.trim() }) })
      await queryClient.invalidateQueries({ queryKey: DRAFTS_KEY })
      await p.onMade(result)
    })
  const body = (
    <>
      <section aria-labelledby={headingId} className="flex flex-col gap-3 rounded-lg border border-border p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 id={headingId} className="text-base font-semibold">
            {t.rich('draft.written', { guru: draft.guru.name, bdi })}
          </h3>
          <button type="button" onClick={() => void act(() => api.rewritePlanDraft({ id: draft.id }))} className={cn(LINK, 'text-sm')}>
            {t('draft.again')}
          </button>
        </div>
        <DraftSteps draft={draft} />
      </section>
      {draft.intro && (
        <GuruTurn guru={draft.guru}>
          <span dir="auto">{draft.intro}</span>
        </GuruTurn>
      )}
      <section className="flex flex-col gap-3.5 rounded-lg border border-border p-4">
        <PlanNameField value={value} onChange={setName} code={draft.code} tone={language ? 'a' : 'b'} />
        <div className="flex flex-wrap gap-1.5">
          <Chip>{t(`type.${draft.kind}.title`)}</Chip>
          <Chip>{t('draft.minutes', { minutes: p.input?.minutesPerDay ?? 20 })}</Chip>
          {/* What it cost is a fact, not a success; nothing spent (the built-in course) shows nothing. */}
          {draft.spentUsd > 0 && <Chip className="tabular-nums">{t.rich('draft.cost', { spent: usd(draft.spentUsd), usd: usdTag })}</Chip>}
        </div>
        <div className="flex flex-col">
          <h4 className="mb-1 text-sm font-semibold">{t(language ? 'draft.levels' : 'draft.stages')}</h4>
          <ol aria-label={t(language ? 'draft.levels' : 'draft.stages')} className="m-0 flex list-none flex-col p-0">
            {written.map((r, i) => (
              <li key={r.level} className="flex items-start gap-2.5 border-t border-border py-2 first:border-t-0">
                <bdi aria-hidden="true" className="grid h-5.5 min-w-5.5 shrink-0 place-items-center rounded-full bg-hover px-1 text-2xs font-semibold">
                  {language ? r.level : i + 1}
                </bdi>
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">
                    {language ? (
                      <>
                        <bdi>{r.level}</bdi> · {rung.line(r.level)}
                      </>
                    ) : (
                      rung.label(r.level)
                    )}
                  </span>
                  {!language && <span className="block text-sm text-muted text-pretty">{rung.line(r.level)}</span>}
                </span>
                <Chip className="shrink-0">{r.state === 'unwritten' ? t('draft.later') : t('draft.topics', { count: r.topics })}</Chip>
              </li>
            ))}
          </ol>
        </div>
        {draft.sources.length > 0 && <Sources draft={draft} />}
        <p className={NOTE}>
          <Icon name="spark" className="mt-0.5" />
          <span>
            {t('draft.note', { unverified: draft.counts.unverified })}
            {draft.kind === 'language' && draft.language === 'tr' && ` ${t('draft.noteTurkish')}`}
          </span>
        </p>
      </section>
      {error}
    </>
  )
  const footer = (
    <>
      {discard}
      <Button variant="primary" size="lg" pending={request === 'pending'} onClick={() => void make()}>
        {t('draft.make')}
      </Button>
    </>
  )
  return p.frame(body, footer)
}

/** What the plan was written from: each source opens in the browser, marked checked (its page was opened) or cited. */
function Sources({ draft }: { draft: PlanDraftDTO }) {
  const t = useTranslations('learning.newPlan.draft')
  return (
    <details className="group rounded-md border border-border">
      <summary className="flex min-h-11 cursor-pointer items-center gap-2 px-3 text-sm font-medium desk:min-h-9">
        <Icon name="caret" className="size-3.5 text-faint motion-safe:transition-[rotate] motion-safe:duration-150 group-open:rotate-90 rtl:group-open:-rotate-90" />
        {t('sources', { count: draft.sources.length })}
      </summary>
      <div className="flex flex-col gap-2 border-t border-border px-3 py-2.5">
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {draft.sources.map((s, i) => (
            <li key={`${s.title}-${i}`} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-sm">
              <span className="min-w-0 flex-1">
                {s.url ? (
                  <a href={s.url} target="_blank" rel="noreferrer" dir="auto" className={LINK}>
                    {s.title}
                  </a>
                ) : (
                  <span dir="auto" className="font-medium">
                    {s.title}
                  </span>
                )}
                {s.publisher && (
                  <span dir="auto" className="text-muted">
                    {' · '}
                    {s.publisher}
                  </span>
                )}
              </span>
              <Chip tone={s.checked ? 'ok' : 'neutral'}>{s.checked ? t('checked') : t('cited')}</Chip>
            </li>
          ))}
        </ul>
        <p className="m-0 text-sm text-muted text-pretty">{t('sourcesNote')}</p>
      </div>
    </details>
  )
}
