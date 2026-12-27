/** Turns freely timed notes (MIDI files, transcriptions, humming) into notation. */
import { appendMeasures, unflatten, type FlatEv } from './edit'
import { setClock } from './heard'
import { CLEF_MID, diaOf, DRUMS, spellMidi, writtenFifths } from './pitch'
import { INSTRUMENTS, measureLen, newPart, newScore, note, uid, type Instrument } from './score'
import { PPQ, type ChordSym, type Meter, type Note, type Score } from './types'

export interface RawNote {
  /** Quarter-note position × PPQ, not yet on a grid */
  start: number
  len: number
  midi: number
  vel?: number
}
export interface QuantOptions {
  /** Smallest value: 8, 16 or 32 */
  grid: 8 | 16 | 32
  triplets: boolean
  /** Close short gaps between notes so that the result reads better */
  legato?: number
}

/** Snaps onsets beat by beat, choosing a binary or triplet grid for each beat. */
export function snapOnsets(notes: RawNote[], o: QuantOptions): RawNote[] {
  const fine = (PPQ * 4) / o.grid
  const trip = PPQ / 3
  const beats = new Map<number, RawNote[]>()
  for (const n of notes) {
    const b = Math.floor((n.start + fine / 2) / PPQ)
    beats.set(b, [...(beats.get(b) ?? []), n])
  }
  const tripBeat = new Set<number>()
  if (o.triplets)
    for (const [b, list] of beats) {
      const err = (g: number) => list.reduce((a, n) => a + Math.abs(n.start - Math.round(n.start / g) * g) ** 2, 0)
      const onTrip = new Set(list.map((n) => Math.round((n.start - b * PPQ) / trip)).filter((k) => k === 1 || k === 2)).size
      // coarser grids fit worse by chance alone, so triplets must be clearly better
      if (onTrip && list.length >= 2 && err(trip) < err(fine) * 0.4 && err(trip) / list.length < (trip * 0.22) ** 2) tripBeat.add(b)
    }
  const snap = (t: number, min = -Infinity) => {
    const b = Math.floor((t + fine / 2) / PPQ)
    const g = tripBeat.has(b) || (tripBeat.has(Math.floor(t / PPQ)) && t % PPQ > PPQ - trip / 2) ? trip : fine
    return Math.max(min, Math.round(t / g) * g)
  }
  return notes
    .map((n) => {
      const start = snap(n.start)
      const gmin = tripBeat.has(Math.floor(start / PPQ)) ? trip : fine
      const end = snap(n.start + n.len, start + gmin)
      return { ...n, start, len: Math.max(gmin, end - start) }
    })
    .sort((a, b) => a.start - b.start || a.midi - b.midi)
}

/** Groups snapped notes into one voice of chords; overlapping notes are cut at the next onset. */
export function toVoice(notes: RawNote[], pitch: (midi: number) => Note, legato = 0): FlatEv[] {
  const groups = new Map<number, RawNote[]>()
  for (const n of notes) {
    const g = groups.get(n.start) ?? []
    if (!g.some((x) => x.midi === n.midi)) g.push(n)
    groups.set(n.start, g)
  }
  const starts = [...groups.keys()].sort((a, b) => a - b)
  return starts.map((start, i) => {
    const g = groups.get(start)!
    const next = starts[i + 1] ?? Infinity
    let len = Math.min(Math.max(...g.map((n) => n.len)), next - start)
    if (next - (start + len) <= legato) len = next - start
    return { start, len, notes: g.map((n) => pitch(n.midi)) }
  })
}

const PROFILE_MAJ = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88]
const PROFILE_MIN = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17]
export const SCALE_MAJ = [0, 2, 4, 5, 7, 9, 11]
const SCALE_MIN = [0, 2, 3, 5, 7, 8, 10, 11]
/** Krumhansl-Schmuckler key estimate from a pitch-class weight vector. */
export function estimateKey(hist: number[]): { fifths: number; minor: boolean } {
  const corr = (p: number[], r: number) => {
    const mx = hist.reduce((a, b) => a + b, 0) / 12
    const mp = p.reduce((a, b) => a + b, 0) / 12
    let xy = 0
    let xx = 0
    let pp = 0
    for (let i = 0; i < 12; i++) {
      const x = hist[(i + r) % 12] - mx
      const y = p[i] - mp
      xy += x * y
      xx += x * x
      pp += y * y
    }
    return xy / (Math.sqrt(xx * pp) || 1)
  }
  const total = hist.reduce((t, v) => t + v, 0) || 1
  let best = { score: -9, root: 0, minor: false }
  for (let r = 0; r < 12; r++)
    for (const minor of [false, true]) {
      // notes foreign to the scale speak against a key more than the profile shows
      const alien = hist.reduce((t, v, i) => t + ((minor ? SCALE_MIN : SCALE_MAJ).includes((i - r + 12) % 12) ? 0 : v), 0) / total
      const score = corr(minor ? PROFILE_MIN : PROFILE_MAJ, r) - 3 * alien
      if (score > best.score) best = { score, root: r, minor }
    }
  let fifths = (((best.root + (best.minor ? 3 : 0)) * 7) % 12 + 12) % 12
  if (fifths > 6) fifths -= 12
  return { fifths, minor: best.minor }
}
export function histogram(notes: RawNote[]) {
  const h = Array<number>(12).fill(0)
  for (const n of notes) h[((n.midi % 12) + 12) % 12] += Math.min(n.len, PPQ * 4)
  return h
}

export interface RawTrack {
  name: string
  abbr?: string
  instrument?: Instrument
  program?: number
  percussion?: boolean
  notes: RawNote[]
}
export interface RawScore {
  title?: string
  composer?: string
  tracks: RawTrack[]
  meter?: Meter
  tempo?: number
  key?: { fifths: number; minor?: boolean }
  chords?: (Omit<ChordSym, 'id' | 'tick'> & { at: number })[]
  pickup?: number
  quant?: Partial<QuantOptions>
  /** When a position is heard in the recording, in seconds */
  heard?: (tick: number) => number
}
/** Builds a score with one part per track. Positions are counted from the start of the first bar. */
export function buildScore(r: RawScore): Score {
  const q: QuantOptions = { grid: 16, triplets: true, legato: PPQ / 4, ...r.quant }
  const key = r.key ?? estimateKey(histogram(r.tracks.filter((t) => !t.percussion).flatMap((t) => t.notes)))
  const s = newScore({ title: r.title, composer: r.composer, meter: r.meter, fifths: key.fifths, minor: key.minor, tempo: Math.round(r.tempo ?? 120), measures: 1, pickup: r.pickup, instruments: [] })
  const snapped = r.tracks.map((t) => snapOnsets(t.notes, q))
  const end = Math.max(PPQ, ...snapped.flat().map((n) => n.start + n.len), ...(r.chords ?? []).map((c) => c.at + PPQ))
  const first = measureLen(s, 0)
  const bar = (PPQ * 4 * s.measures[0].meter!.beats) / s.measures[0].meter!.unit
  const more = Math.ceil((end - first) / bar)
  if (more > 0) appendMeasures(s, more)
  r.tracks.forEach((t, i) => {
    const inst = pickInstrument(t, snapped[i])
    const p = newPart(inst, s.measures.length)
    if (t.name) p.name = t.name
    if (t.abbr) p.abbr = t.abbr
    if (t.program !== undefined && !t.percussion) p.program = t.program
    s.parts.push(p)
    const wf = writtenFifths(key.fifths, p.transpose)
    const pitch = (midi: number): Note => {
      if (p.percussion) {
        const d = DRUMS.find((x) => x.midi === midi) ?? nearestDrum(midi)
        return note({ step: d.step, octave: d.octave, alter: 0 })
      }
      return note(spellMidi(midi - p.transpose.chrom, wf))
    }
    const lists = p.clefs.length === 2 ? splitHands(snapped[i]) : [snapped[i]]
    unflatten(s, i, 0, s.measures.length, {
      staves: lists.map((l) => [toVoice(l, pitch, q.legato)]),
      chords: i === 0 ? (r.chords ?? []).map((c) => ({ ...c, id: uid('c') })) : [],
    })
  })
  setClock(s, 0, s.measures.length, r.heard)
  if (r.pickup === undefined && s.measures.length > 1) s.measures[s.measures.length - 1].barline = 'final'
  return s
}
function nearestDrum(midi: number) {
  const alias: Record<number, number> = { 40: 38, 39: 38, 46: 42, 57: 49, 55: 49, 52: 49, 59: 51, 53: 51, 41: 43, 48: 50 }
  return DRUMS.find((d) => d.midi === (alias[midi] ?? 0)) ?? DRUMS.reduce((a, b) => (Math.abs(b.midi - midi) < Math.abs(a.midi - midi) ? b : a))
}
/** Splits piano music between the hands around the largest gap near middle C. */
function splitHands(notes: RawNote[]): [RawNote[], RawNote[]] {
  const right: RawNote[] = []
  const left: RawNote[] = []
  const by = new Map<number, RawNote[]>()
  for (const n of notes) by.set(n.start, [...(by.get(n.start) ?? []), n])
  for (const g of by.values()) {
    g.sort((a, b) => a.midi - b.midi)
    let cut = 60
    if (g.length > 1 && g[g.length - 1].midi - g[0].midi > 12) {
      let gap = 0
      for (let i = 1; i < g.length; i++) {
        const d = g[i].midi - g[i - 1].midi - Math.abs((g[i].midi + g[i - 1].midi) / 2 - 60) * 0.5
        if (d > gap) {
          gap = d
          cut = (g[i].midi + g[i - 1].midi) / 2
        }
      }
    }
    for (const n of g) (n.midi >= cut ? right : left).push(n)
  }
  return [right, left]
}
function pickInstrument(t: RawTrack, notes: RawNote[]): Instrument {
  if (t.instrument) return t.instrument
  if (t.percussion) return INSTRUMENTS.find((i) => i.percussion)!
  const exact = t.program !== undefined ? INSTRUMENTS.find((i) => i.program === t.program && !i.percussion) : undefined
  const lo = Math.min(...notes.map((n) => n.midi), 60)
  const hi = Math.max(...notes.map((n) => n.midi), 60)
  const avg = notes.reduce((a, n) => a + n.midi, 0) / (notes.length || 1)
  if (exact) return exact.clefs.length === 2 && lo > 54 ? { ...exact, clefs: ['G'] } : exact
  const base = { name: t.name || 'Part', abbr: (t.name || 'Part').slice(0, 4) + '.', program: t.program ?? 0, group: '' }
  if (hi - lo > 30 && lo < 52 && hi > 67) return { ...base, clefs: ['G', 'F'] }
  return { ...base, clefs: [avg < 57 ? 'F' : 'G'] }
}
/** Octave shift that places a melody best on a treble staff. */
export function octaveFit(notes: { midi: number }[]): number {
  if (!notes.length) return 0
  const sorted = notes.map((n) => n.midi).sort((a, b) => a - b)
  const med = sorted[sorted.length >> 1]
  let best = 0
  for (const o of [-24, -12, 0, 12, 24]) if (Math.abs(diaOf(spellMidi(med + o, 0)) - CLEF_MID.G) < Math.abs(diaOf(spellMidi(med + best, 0)) - CLEF_MID.G)) best = o
  return best
}
