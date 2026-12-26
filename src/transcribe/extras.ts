/** Further melodies of a song: bass, second voice and the leading instrument. None of them touches the main melody. */
import { melodyNotes, melodyPath, type MelodyNote, type MelodyOptions } from './melody'
import type { Activations } from './pitchmodel'
import { onsetEnvelope } from './rhythm'

export type Extra = 'second' | 'instrument' | 'bass'
export const EXTRAS: Extra[] = ['second', 'instrument', 'bass']

/** Tuned on half of the real songs, see tests/audio/lines.ts. */
export const LINE = {
  bass: { range: [27, 57] as [number, number], tuning: { above: 0, slope: 0, rest: 0.55, ghost: 9, onoff: 1.5 }, split: 0.3 },
  instrument: { range: [52, 91] as [number, number], tuning: { above: 0.3, slope: 0.003, rest: 0.6, change: 2.5 }, split: 1 },
  second: { range: [45, 84] as [number, number], tuning: { above: 0, slope: 0, rest: 0.42, onoff: 1.6 }, split: 0.8 },
}
/** A source by itself: what the pitch network hears in it, and its attacks */
export interface Stem {
  act: Activations
  flux: Float32Array
}
const line = ({ act, flux }: Stem, o: { range: [number, number]; tuning: MelodyOptions['tuning']; split: number; skip?: MelodyOptions['skip'] }) => melodyNotes(melodyPath(act, o), act, onsetEnvelope(act, flux), o.split)

export const bassLine = (s: Stem, o = LINE.bass): MelodyNote[] => line(s, o)
export const instrumentLine = (s: Stem, o = LINE.instrument): MelodyNote[] => line(s, o)
/** What else is sung while the lead sings: the strongest voice besides it. */
export function secondVoice(s: Stem, lead: MelodyNote[], o = LINE.second): MelodyNote[] {
  const a = s.act
  const at = new Int16Array(a.T)
  for (const n of lead) for (let t = Math.max(0, Math.round((n.t - 0.05) / a.dt)); t < Math.min(a.T, (n.end + 0.05) / a.dt); t++) at[t] = n.midi
  const skip = (t: number, p: number) => at[t] > 0 && (Math.abs(p - at[t]) <= 1 || Math.abs(p - at[t]) === 12)
  return line(s, { ...o, skip })
}
