import channels from '@allemni/core/seed/youtube-channels.tr.json' with { type: 'json' }
import { type SuggestedChannel, SuggestedChannels } from './schemas'

const ORDER = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2']

/** The Turkish learner channels the lesson and the Library offer to add. */
export const SUGGESTED_CHANNELS: readonly SuggestedChannel[] = SuggestedChannels.parse(channels)

/** The channels at or below `level`; every one when it is left out. */
export function suggestedFor(list: readonly SuggestedChannel[], level: string | undefined): SuggestedChannel[] {
  const top = level === undefined ? ORDER.length : ORDER.indexOf(level)
  return list.filter((c) => ORDER.indexOf(c.level) <= top)
}
