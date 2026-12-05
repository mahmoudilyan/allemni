import { ApiError, type ClipDTO, type AllemniApi, type WatchItemDTO } from '@allemni/contract'
import { localDayKey, type NodeStatus } from '@allemni/core'
import { type GoalRow, listGoals, type UserRow } from '@allemni/db'
import type { ServiceContext } from './context'
import { snapshot, snapshotOf } from './learning'
import { requireUser } from './user'

type WatchApi = Pick<AllemniApi, 'getWatchFeed' | 'getPhraseOfTheDay'>

/** One of the journey matcher's stored picks: a clip for a roadmap topic, best first by `rank`. */
export interface JourneyClip {
  nodeId: string
  rank: number
  clip: ClipDTO
}

/** A plan's stored picks, from `journey_media`. */
export type JourneyClips = (goalId: string) => Promise<JourneyClip[]>

/** Topics being learned now, then mastered ones to review, then what comes next. */
const GROUP: Record<NodeStatus, number> = { learning: 0, mastered: 1, available: 2, locked: 2 }
const DAY_MS = 86_400_000

type Ranked = WatchItemDTO & { group: number }

export function watchApi(ctx: ServiceContext, clips: JourneyClips): WatchApi {
  /** Every stored clip of a plan's roadmap (the active plan's when `planId` is left out), in feed order. */
  async function ranked(planId?: string): Promise<{ items: Ranked[]; day: string }> {
    const user = await requireUser(ctx)
    const { goal, graph, roadmap, now } = planId === undefined
      ? await snapshot(ctx, user, ctx.clock())
      : await snapshotOf(ctx, user, await ownGoal(user, planId), ctx.clock())
    const nodes = new Map(graph.nodes.map((n) => [n.id, n]))
    const order = new Map(roadmap.map((e, i) => [e.nodeId, { entry: e, index: i }]))
    const picks = (await clips(goal.id)).flatMap((pick) => {
      const at = order.get(pick.nodeId)
      const node = nodes.get(pick.nodeId)
      return at && node ? [{ pick, at, node }] : []
    })
    picks.sort((a, b) => GROUP[a.at.entry.status] - GROUP[b.at.entry.status] || a.at.index - b.at.index || a.pick.rank - b.pick.rank)
    const items = picks.map(({ pick, at, node }) => ({
      clip: pick.clip, nodeId: node.id, nodeTitle: node.title, level: node.level, group: GROUP[at.entry.status],
    }))
    return { items, day: localDayKey(now, user.timeZone) }
  }

  async function ownGoal(user: UserRow, id: string): Promise<GoalRow> {
    const goal = (await listGoals(ctx.db, user.id, { includeArchived: true })).find((g) => g.id === id)
    if (!goal) throw new ApiError('not_found', `Plan ${id} not found`)
    return goal
  }

  const toDTO = ({ clip, nodeId, nodeTitle, level }: Ranked): WatchItemDTO => ({ clip, nodeId, nodeTitle, level })

  return {
    async getWatchFeed(i) {
      const all = (await ranked()).items.filter((item) => (!i.level || item.level === i.level) && (!i.nodeId || item.nodeId === i.nodeId))
      const from = Number(i.cursor ?? 0)
      const limit = i.limit ?? 12
      const end = from + limit
      return { items: all.slice(from, end).map(toDTO), next: end < all.length ? String(end) : null }
    },

    async getPhraseOfTheDay(i) {
      const { items, day } = await ranked(i?.planId)
      const met = items.filter((item) => item.group < GROUP.available)
      // Consecutive days take consecutive picks, so tomorrow differs whenever there are two.
      const pick = met[Math.floor(Date.parse(day) / DAY_MS) % met.length]
      return pick ? toDTO(pick) : null
    },
  }
}
