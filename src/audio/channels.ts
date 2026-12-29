/** Which parts are heard, and on which MIDI channel. */
import type { Score } from '../model/types'

export const CHORD_CHANNEL = 15
/** MIDI channel of a part: drums on 9, chords on 15, the rest in between. */
export function channelOf(s: Score, part: number): number {
  if (part < 0) return CHORD_CHANNEL
  if (s.parts[part].percussion) return 9
  const k = s.parts.slice(0, part).filter((p) => !p.percussion).length % 14
  return k >= 9 ? k + 1 : k
}
/** The channel on which a note is played */
export const channelFor = (s: Score, n: { part: number; spoken?: true }) => (n.spoken ? 9 : channelOf(s, n.part))
export const audible = (s: Score, part: number) => {
  if (part < 0) return true
  const solo = s.parts.some((p) => p.solo)
  return solo ? !!s.parts[part].solo : !s.parts[part].mute
}
