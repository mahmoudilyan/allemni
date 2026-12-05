import { ApiError, type ClipDTO, type MatchedClipDTO, type NodeMediaDTO, type SentenceDTO, SUGGESTED_CHANNELS, type SuggestedChannel, type AllemniApi } from '@allemni/contract'
import { type GraphNode, normalizeTr, prefixQuery, speakableText } from '@allemni/core'
import {
  getActiveGoal, getFirstUser, type GoalRow, type JourneyMediaInput, type LibraryScope, listGoals, listJourneyMedia, listSources, replaceJourneyMedia, textSearch,
} from '@allemni/db'
import type { ServiceContext } from './context'
import { searchSentences, toSentence } from './materials'
import { requireUser } from './user'
import type { JourneyClips } from './watch'
import { padClip, toClip } from './youtube'

type JourneyApi = Pick<AllemniApi, 'getLessonMedia' | 'getTopicMedia'>

/** A lesson shows this many clips; the roadmap's topic sheet searches deeper. */
const NODE_CLIPS = 3
const TOPIC_CLIPS = 8
const NODE_SENTENCES = 5
/** Caption lines per phrase that are ranked again by caption kind, length and channel level. */
const CLIP_CANDIDATES = 50
/** A line this long is easy to repeat after: long enough to be a sentence, short enough to remember. */
const WINDOW_MS = { min: 2_000, max: 8_000 }
const MAX_PHRASE_WORDS = 6
/** Removing several sources in a row matches once, after the last. */
export const REMATCH_MS = 5_000

/** What one plan searches: its topics up to the target level, its sources, and which channels fit its level. */
interface Journey {
  userId: string
  scope: LibraryScope
  nodes: GraphNode[]
  /** False for a suggested channel above the plan's level; a learner's own channel always fits. */
  fits: (sourceId: string) => boolean
}

interface ClipPick {
  chunkId: string
  phrase: string
  clip: ClipDTO
  fits: boolean
  rank: number
}

interface SentencePick {
  chunkId: string
  phrase: string
  sentence: SentenceDTO
}

/** The forms a topic is heard in: each item and example target as a voice would say it, one form at a time, 1-6 words. */
export function nodePhrases(node: Pick<GraphNode, 'items' | 'examples'>): string[] {
  const phrases = new Map<string, string>()
  for (const { target } of [...node.items, ...node.examples]) {
    for (const form of speakableText(target).split('. ')) {
      const phrase = form.replace(/[\s.,;:!?…]+$/u, '')
      const norm = normalizeTr(phrase)
      const words = norm.split(' ').filter(Boolean).length
      if (words >= 1 && words <= MAX_PHRASE_WORDS && !phrases.has(norm)) phrases.set(norm, phrase)
    }
  }
  return [...phrases.values()]
}

const inWindow = ({ clip }: ClipPick) => clip.endMs - clip.startMs >= WINDOW_MS.min && clip.endMs - clip.startMs <= WINDOW_MS.max

/** Captions a person wrote, then lines of 2-8 s, then channels at the plan's level, then shorter; one line per video. */
function pickClips(candidates: ClipPick[], limit: number): ClipPick[] {
  const ranked = [...candidates].sort((a, b) =>
    Number(a.clip.auto) - Number(b.clip.auto)
    || Number(inWindow(b)) - Number(inWindow(a))
    || Number(b.fits) - Number(a.fits)
    || a.clip.endMs - a.clip.startMs - (b.clip.endMs - b.clip.startMs)
    || b.rank - a.rank
    || a.chunkId.localeCompare(b.chunkId))
  const videos = new Set<string>()
  return ranked.filter((c) => !videos.has(c.clip.videoId) && videos.add(c.clip.videoId)).slice(0, limit)
}

/** The best sentences of each phrase in turn, so a topic of eight words isn't five sentences about the first. */
function interleave(lists: SentencePick[][], limit: number): SentencePick[] {
  const picked = new Map<string, SentencePick>()
  for (let i = 0; picked.size < limit && lists.some((l) => i < l.length); i++) {
    for (const list of lists) {
      const pick = list[i]
      if (pick && !picked.has(pick.chunkId) && picked.size < limit) picked.set(pick.chunkId, pick)
    }
  }
  return [...picked.values()]
}

/**
 * Each phrase is searched as whole words, each a prefix (`ev` finds "Evde" and never "devlet"),
 * over the plan's ready sources only.
 */
async function searchNode(ctx: ServiceContext, j: Journey, node: GraphNode, clipLimit: number): Promise<{ clips: ClipPick[]; sentences: SentencePick[] }> {
  const clips = new Map<string, ClipPick>()
  const sentences: SentencePick[][] = []
  for (const phrase of nodePhrases(node)) {
    let tsquery: string
    try {
      tsquery = prefixQuery(phrase)
    } catch {
      continue
    }
    for (const hit of await textSearch(ctx.db, { userId: j.userId, scope: j.scope, tsquery, kinds: ['youtube'], limit: CLIP_CANDIDATES })) {
      const clip = toClip(hit)
      if (clip && !clips.has(hit.chunkId)) clips.set(hit.chunkId, { chunkId: hit.chunkId, phrase, clip, fits: j.fits(hit.sourceId), rank: hit.rank })
    }
    sentences.push((await searchSentences(ctx.db, j.userId, j.scope, phrase)).map((s) => ({ ...s, phrase })))
  }
  return { clips: pickClips([...clips.values()], clipLimit), sentences: interleave(sentences, NODE_SENTENCES) }
}

async function journeyOf(ctx: ServiceContext, goal: GoalRow, channels: readonly SuggestedChannel[]): Promise<Journey> {
  const { graph } = await ctx.graphOf(goal)
  const top = graph.levels.indexOf(goal.targetLevel)
  const scope = { goalId: goal.id, language: graph.targetLanguage }
  const channelLevel = new Map(channels.map((c) => [c.url, graph.levels.indexOf(c.level)]))
  const fits = new Map((await listSources(ctx.db, goal.userId, scope)).map((s) => [s.id, (channelLevel.get(s.uri ?? '') ?? -1) <= top]))
  return {
    userId: goal.userId,
    scope,
    nodes: graph.nodes.filter((n) => graph.levels.indexOf(n.level) <= top),
    fits: (sourceId) => fits.get(sourceId) ?? true,
  }
}

/**
 * Matches every topic of the plan, up to its target level, to its best clips and sentences, and stores
 * them in place of the last match. `report` counts topics. A plan that no longer exists matches nothing.
 */
export async function matchJourney(
  ctx: ServiceContext,
  goalId: string,
  o: { report?: (done: number, total: number) => void; channels?: readonly SuggestedChannel[] } = {},
): Promise<{ nodes: number; clips: number; sentences: number }> {
  const user = await getFirstUser(ctx.db)
  const goal = user && (await listGoals(ctx.db, user.id, { includeArchived: true })).find((g) => g.id === goalId)
  if (!goal) return { nodes: 0, clips: 0, sentences: 0 }
  const j = await journeyOf(ctx, goal, o.channels ?? SUGGESTED_CHANNELS)
  const rows: JourneyMediaInput[] = []
  for (const [i, node] of j.nodes.entries()) {
    o.report?.(i, j.nodes.length)
    const { clips, sentences } = await searchNode(ctx, j, node, NODE_CLIPS)
    rows.push(
      ...clips.map((c, rank) => ({ nodeId: node.id, kind: 'clip' as const, chunkId: c.chunkId, phrase: c.phrase, rank })),
      ...sentences.map((s, rank) => ({ nodeId: node.id, kind: 'sentence' as const, chunkId: s.chunkId, phrase: s.phrase, rank })),
    )
  }
  o.report?.(j.nodes.length, j.nodes.length)
  await replaceJourneyMedia(ctx.db, goal.id, rows)
  const count = (kind: JourneyMediaInput['kind']) => rows.filter((r) => r.kind === kind).length
  return { nodes: j.nodes.length, clips: count('clip'), sentences: count('sentence') }
}

const toMatched = (c: { clip: ClipDTO; phrase: string }): MatchedClipDTO => ({ ...padClip(c.clip), phrase: c.phrase })

export interface JourneyService {
  api: JourneyApi
  /** For plan setup's `match` step. */
  match: (goalId: string, report: (done: number, total: number) => void) => Promise<{ nodes: number; clips: number; sentences: number }>
  /** Matches every plan again once sources stop changing for `rematchMs`. */
  schedule: () => void
  /** A plan's stored clips, for the Watch page. */
  clips: JourneyClips
}

export function createJourney(ctx: ServiceContext, o: { channels?: readonly SuggestedChannel[]; rematchMs?: number } = {}): JourneyService {
  const channels = o.channels ?? SUGGESTED_CHANNELS
  const match: JourneyService['match'] = (goalId, report) => matchJourney(ctx, goalId, { report, channels })
  let timer: ReturnType<typeof setTimeout> | undefined
  // One re-match at a time; a change during one starts another after it.
  let rematching = Promise.resolve()

  async function rematchAll(): Promise<void> {
    const user = await getFirstUser(ctx.db)
    if (!user) return
    for (const goal of await listGoals(ctx.db, user.id)) await matchJourney(ctx, goal.id, { channels })
    ctx.emit({ type: 'data.changed', scope: 'library' })
  }

  return {
    match,

    schedule() {
      clearTimeout(timer)
      timer = setTimeout(() => {
        rematching = rematching.then(rematchAll).catch((error: unknown) => console.error('[journey] re-match failed', error))
      }, o.rematchMs ?? REMATCH_MS)
      timer.unref?.()
    },

    async clips(goalId) {
      return (await listJourneyMedia(ctx.db, goalId)).flatMap((row) => {
        const clip = row.kind === 'clip' ? toClip(row) : null
        return clip ? [{ nodeId: row.nodeId, rank: row.rank, clip: padClip(clip) }] : []
      })
    },

    api: {
      async getLessonMedia({ nodeId }) {
        const user = await requireUser(ctx)
        const goal = await getActiveGoal(ctx.db, user.id)
        const media: NodeMediaDTO = { clips: [], sentences: [] }
        for (const row of goal ? await listJourneyMedia(ctx.db, goal.id, nodeId) : []) {
          const clip = row.kind === 'clip' ? toClip(row) : null
          if (clip) media.clips.push(toMatched({ clip, phrase: row.phrase }))
          if (row.kind === 'sentence') media.sentences.push(toSentence(row))
        }
        return media
      },

      async getTopicMedia({ nodeId }) {
        const user = await requireUser(ctx)
        const goal = await getActiveGoal(ctx.db, user.id)
        if (!goal) throw new ApiError('not_found', 'No active plan')
        const node = (await ctx.graphOf(goal)).graph.nodes.find((n) => n.id === nodeId)
        if (!node) throw new ApiError('not_found', `Topic ${nodeId} not found`)
        const { clips, sentences } = await searchNode(ctx, await journeyOf(ctx, goal, channels), node, TOPIC_CLIPS)
        return { clips: clips.map(toMatched), sentences: sentences.map((s) => s.sentence) }
      },
    },
  }
}
