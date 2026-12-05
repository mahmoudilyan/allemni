import { useQuery } from '@tanstack/react-query'
import type { RoadmapDTO } from '@allemni/contract'
import type { Locale, NodeStatus, NodeType } from '@allemni/core'
import { useEffect, useId, useRef, useState, type ReactNode, type Ref, type RefObject } from 'react'
import { useTranslations } from 'use-intl'
import { useApi } from '../../app/ApiProvider'
import { ErrorState } from '../../app/ErrorState'
import { usePlanName } from '../../app/Sidebar'
import { useAppState, useLocaleControl, useNav } from '../../app/useAppState'
import { LocalizedText } from '../../i18n/bidi'
import { Icon, PageHeader, Panel, ProgressBar, StatusIcon, cn, type Status } from '../../primitives'
import { PlanGuru } from '../gurus/PlanGuru'
import { QuickCheck } from './QuickCheck'
import { isStage, planTone, useRungText } from '../learning/newplan/rungs'
import { PlanDays } from './PlanDays'
import { PlanLadder } from './PlanLadder'
import { TopicMediaSheet } from './TopicMediaSheet'

type Level = RoadmapDTO['levels'][number]
type RoadmapNode = Level['nodes'][number]

export type UnitKey = 'sounds' | 'grammar' | 'words' | 'phrases' | 'tasks' | 'culture' | 'skills' | 'ideas' | 'howto' | 'facts' | 'builds' | 'other'

// A unit is a kind of topic within a level. Seed node ids carry the same kind as their third segment.
export const UNIT_OF_TYPE: Record<NodeType, UnitKey> = {
  pronunciation: 'sounds',
  grammar: 'grammar',
  vocab_set: 'words',
  phrase_set: 'phrases',
  can_do: 'tasks',
  culture: 'culture',
  listening: 'skills',
  reading: 'skills',
  speaking: 'skills',
  writing: 'skills',
  concept: 'ideas',
  procedure: 'howto',
  fact_set: 'facts',
  project: 'builds',
}

type Unit = { key: UnitKey; nodes: RoadmapNode[] }

// Units in the order their first topic comes up, so the list still reads in learning order.
function unitsOf(nodes: RoadmapNode[]): Unit[] {
  const units = new Map<UnitKey, RoadmapNode[]>()
  for (const node of nodes) {
    const key = UNIT_OF_TYPE[node.type]
    units.set(key, [...(units.get(key) ?? []), node])
  }
  return [...units].map(([key, list]) => ({ key, nodes: list }))
}

const ICON_STATUS: Record<NodeStatus, Status> = {
  mastered: 'mastered',
  learning: 'learning',
  available: 'next',
  locked: 'locked',
}

const LEGEND: Status[] = ['mastered', 'learning', 'next', 'assumed', 'locked']

// Nodes not started yet can be skipped with "I know this" and a quick check.
const CHECKABLE: ReadonlySet<NodeStatus> = new Set(['available', 'locked'])

const mastered = (nodes: RoadmapNode[]) => nodes.filter((n) => n.status === 'mastered').length

type Current = { nextId: string | undefined; nextRef: RefObject<HTMLLIElement | null> }

// What the next session works on: topics in progress and the next new one.
const isCurrent = (node: RoadmapNode, current: Current) => node.status === 'learning' || node.nodeId === current.nextId

export function Roadmap() {
  const api = useApi()
  const query = useQuery({ queryKey: ['roadmap'], queryFn: () => api.getRoadmap() })
  const common = useTranslations('common')
  const t = useTranslations('roadmap')
  const { locale } = useLocaleControl()
  const appState = useAppState().data
  const planName = usePlanName()
  const contentLocale = appState?.user?.explanationLocale ?? locale
  const plan = appState?.plans.find((p) => p.active)
  const rung = useRungText()
  const nextRef = useRef<HTMLLIElement>(null)
  const [checking, setChecking] = useState<RoadmapNode | null>(null)
  const [watching, setWatching] = useState<RoadmapNode | null>(null)

  const levels = query.data?.levels ?? []
  const nextId = levels.flatMap((l) => l.nodes).find((n) => n.status === 'available')?.nodeId
  const current: Current = { nextId, nextRef }

  useEffect(() => {
    if (nextId) nextRef.current?.scrollIntoView?.({ block: 'center' })
  }, [nextId])

  if (query.isError) return <ErrorState onRetry={() => void query.refetch()} pending={query.isFetching} />
  if (!query.data) return <div aria-busy="true" className="min-h-48" />

  const target = levels.findIndex((l) => l.level === query.data.targetLevel)
  const inGoal = (i: number) => target === -1 || i <= target
  // The levels holding current topics start open; with none, the first one does.
  const holdsCurrent = levels.map((l, i) => inGoal(i) && l.nodes.some((n) => isCurrent(n, current)))
  const opens = holdsCurrent.some(Boolean) ? holdsCurrent : levels.map((_, i) => i === 0)
  const generated = plan?.origin === 'generated'
  const draft = !generated && levels.some((l) => l.nodes.some((n) => !n.verified))
  const unsourced = levels.reduce((sum, l) => sum + l.nodes.filter((n) => n.unsourced).length, 0)
  const bdi = (chunks: ReactNode) => <bdi>{chunks}</bdi>

  return (
    <div className="flex flex-col gap-7">
      <PageHeader
        icon={plan ? plan.code : <Icon name="language" />}
        tone={plan ? planTone(plan) : undefined}
        title={plan ? planName(plan) : common('nav.plan')}
        subtitle={t('intro', { level: rung.label(query.data.targetLevel) })}
      />
      {plan && plan.ladder.length > 0 && <PlanLadder plan={plan} />}
      {plan && (
        <div className="grid items-start gap-3 wide:grid-cols-2">
          <PlanGuru plan={plan} />
          <PlanDays plan={plan} />
        </div>
      )}
      {plan && generated && (
        <p className="flex gap-2.5 rounded-md bg-sunken px-3.5 py-2.5 text-sm text-muted text-pretty">
          <Icon name="pen" className="mt-0.5" />
          <span>{t.rich('generatedNote', { guru: plan.guru.name, count: unsourced, bdi })}</span>
        </p>
      )}
      <ul aria-label={t('legend')} className="flex flex-wrap gap-x-3.5 gap-y-1.5 text-sm text-muted">
        {LEGEND.map((status) => (
          <li key={status} className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="contents">
              <StatusIcon status={status} />
            </span>
            {common(`statusIcon.${status}`)}
          </li>
        ))}
      </ul>
      {levels.map((level, i) => (
        <LevelPanel
          key={level.level}
          level={level}
          defaultOpen={opens[i] ?? false}
          locale={contentLocale}
          current={current}
          onCheck={setChecking}
          onWatch={setWatching}
        />
      ))}
      {draft && (
        <p className="flex gap-2.5 rounded-md bg-sunken px-3.5 py-2.5 text-sm text-muted text-pretty">
          <Icon name="pen" className="mt-0.5" />
          {t('draftNote')}
        </p>
      )}
      {checking && (
        <QuickCheck nodeId={checking.nodeId} title={checking.title} locale={contentLocale} onClose={() => setChecking(null)} />
      )}
      {watching && plan?.language && (
        <TopicMediaSheet
          nodeId={watching.nodeId}
          title={watching.title}
          locale={contentLocale}
          lang={plan.language}
          onClose={() => setWatching(null)}
        />
      )}
    </div>
  )
}

// Closed, the caret points to the inline end (Icon mirrors it in RTL); open, it points down in both directions.
function Caret({ open, className }: { open: boolean; className?: string }) {
  return (
    <Icon
      name="caret"
      className={cn(
        'size-3.5 text-faint motion-safe:transition-[rotate] motion-safe:duration-150 motion-safe:ease-ui',
        open && 'rotate-90 rtl:-rotate-90',
        className,
      )}
    />
  )
}

function LevelPanel(p: {
  level: Level
  defaultOpen: boolean
  locale: Locale
  current: Current
  onCheck(node: RoadmapNode): void
  onWatch(node: RoadmapNode): void
}) {
  const t = useTranslations('roadmap')
  const rung = useRungText()
  const [open, setOpen] = useState(p.defaultOpen)
  const bodyId = useId()
  const { level, nodes } = p.level
  const label = rung.label(level)
  const headingId = `roadmap-level-${level}`
  const done = mastered(nodes)

  return (
    <Panel role="region" aria-labelledby={headingId} className="overflow-hidden">
      <div className="relative flex items-center gap-3 px-4 py-3.5 hover:bg-hover">
        <h2 id={headingId} className="text-md font-semibold">
          <button
            type="button"
            aria-expanded={open}
            aria-controls={bodyId}
            onClick={() => setOpen(!open)}
            className="rounded-sm after:absolute after:inset-0 max-desk:min-h-11"
          >
            <bdi>{label}</bdi>
          </button>
        </h2>
        <ProgressBar value={nodes.length ? done / nodes.length : 0} label={isStage(level) ? t('stageMeter', { stage: label }) : t('levelMeter', { level: label })} className="max-w-55 flex-1" />
        <span className="text-sm text-muted tabular-nums">
          <span aria-hidden="true" dir="ltr">
            {done} / {nodes.length}
          </span>
          <span className="sr-only">{t('levelSummary', { mastered: done, total: nodes.length })}</span>
        </span>
        <Caret open={open} className="ms-auto" />
      </div>
      <ul id={bodyId} hidden={!open}>
        {open &&
          unitsOf(nodes).map((unit) => (
            <UnitGroup
              key={unit.key}
              level={label}
              unit={unit}
              defaultOpen={unit.nodes.some((n) => isCurrent(n, p.current))}
              locale={p.locale}
              current={p.current}
              onCheck={p.onCheck}
              onWatch={p.onWatch}
            />
          ))}
      </ul>
    </Panel>
  )
}

function UnitGroup(p: {
  level: string
  unit: Unit
  defaultOpen: boolean
  locale: Locale
  current: Current
  onCheck(node: RoadmapNode): void
  onWatch(node: RoadmapNode): void
}) {
  const t = useTranslations('roadmap')
  const [open, setOpen] = useState(p.defaultOpen)
  const listId = useId()
  const { key, nodes } = p.unit
  const done = mastered(nodes)

  return (
    <li className="border-t border-border">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen(!open)}
        className="relative flex w-full items-center gap-2.5 px-4 py-2.5 text-start transition-[background-color] duration-150 ease-out hover:bg-hover max-desk:min-h-11"
      >
        <Caret open={open} />
        <span className="min-w-0 flex-1 font-medium text-pretty">{t('unitHeading', { level: p.level, unit: t(`unit.${key}`) })}</span>
        <span className="text-sm text-muted tabular-nums">
          <span aria-hidden="true" dir="ltr">
            {done} / {nodes.length}
          </span>
          <span className="sr-only">{t('unitSummary', { done, total: nodes.length })}</span>
        </span>
        {done === nodes.length ? <StatusIcon status="mastered" /> : <span className="size-4 shrink-0" />}
      </button>
      {open && (
        <ul id={listId} className="pb-1.5">
          {nodes.map((node) => {
            const isNext = node.nodeId === p.current.nextId
            return (
              <TopicRow
                key={node.nodeId}
                node={node}
                locale={p.locale}
                isNext={isNext}
                current={isCurrent(node, p.current)}
                ref={isNext ? p.current.nextRef : undefined}
                onCheck={() => p.onCheck(node)}
                onWatch={() => p.onWatch(node)}
              />
            )
          })}
        </ul>
      )}
    </li>
  )
}

// Row actions appear on hover or focus where there is a pointer; touch screens always show them.
const ACTION = cn(
  'inline-flex min-h-11 items-center rounded-md px-2.5 text-sm font-medium whitespace-nowrap text-muted desk:min-h-7',
  'transition-[background-color,color] duration-150 ease-out hover:bg-press hover:text-fg',
)

// With a pointer the hidden actions float over the row's end, so they never reserve a blank line
// under a title that wrapped (narrow windows); on touch they sit in the row and wrap below it.
const ACTIONS = cn(
  'flex gap-1',
  'pointer-fine:absolute pointer-fine:inset-y-0 pointer-fine:end-2 pointer-fine:items-center pointer-fine:ps-2',
  // Opaque card under the translucent hover tint, so a long title never shows through the buttons.
  'pointer-fine:isolate pointer-fine:bg-card pointer-fine:before:absolute pointer-fine:before:inset-0 pointer-fine:before:-z-10 pointer-fine:before:bg-hover',
  'pointer-fine:opacity-0 pointer-fine:transition-opacity pointer-fine:duration-150 pointer-fine:ease-out',
  'pointer-fine:group-hover:opacity-100 pointer-fine:group-focus-within:opacity-100',
)

function TopicRow(p: {
  node: RoadmapNode
  locale: Locale
  isNext: boolean
  current: boolean
  ref?: Ref<HTMLLIElement>
  onCheck(): void
  onWatch(): void
}) {
  const t = useTranslations('roadmap')
  const { go } = useNav()
  const titleId = useId()
  const { node } = p
  const actions: ReactNode[] = []
  if (p.current) {
    actions.push(
      <button key="learn" type="button" aria-describedby={titleId} onClick={() => go('session')} className={ACTION}>
        {t('learnNow')}
      </button>,
    )
  }
  if (CHECKABLE.has(node.status)) {
    actions.push(
      <button key="check" type="button" aria-describedby={titleId} onClick={p.onCheck} className={ACTION}>
        {t('quickCheck.open')}
      </button>,
    )
  }

  // Only a topic the plan matched clips to offers them; one with none shows nothing rather than an empty sheet.
  const watch = (node.clips ?? 0) > 0

  return (
    <li
      ref={p.ref}
      aria-current={p.isNext ? 'step' : undefined}
      className={cn(
        'group relative flex items-center gap-2.5 py-1.75 ps-10.5 pe-4 hover:bg-hover',
        node.status === 'locked' ? 'text-muted' : 'text-fg',
      )}
    >
      <span className="grid w-4.5 shrink-0 place-items-center">
        <StatusIcon status={ICON_STATUS[node.status]} />
      </span>
      <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2.5 gap-y-1">
        <span id={titleId} className="min-w-0 flex-1 basis-48 text-pretty">
          <LocalizedText value={node.title} locale={p.locale} />
        </span>
        {actions.length > 0 && <span className={cn(ACTIONS, watch && 'pointer-fine:end-10')}>{actions}</span>}
      </span>
      {watch && (
        <button
          type="button"
          aria-label={t('media.open')}
          aria-describedby={titleId}
          title={t('media.open')}
          onClick={p.onWatch}
          // Pulled into the line on the Mac, so a topic with clips is no taller than one without.
          className={cn(ACTION, 'w-11 shrink-0 justify-center px-0 desk:-my-1 desk:w-7')}
        >
          <Icon name="video" className="size-4" />
        </button>
      )}
    </li>
  )
}
