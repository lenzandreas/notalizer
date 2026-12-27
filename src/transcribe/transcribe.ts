/** Audio analysis → draft lead sheet. Pure computation; the network runs separately. */
import { chordPcs } from '../model/chords'
import { buildScore, estimateKey, octaveFit, type RawNote, type RawScore } from '../model/quantize'
import { INSTRUMENTS } from '../model/score'
import { PPQ, type Score } from '../model/types'
import { beatChroma, chromaNovelty, detectChords, type ChordSpan } from './harmony'
import { bassLine, EXTRAS, instrumentLine, secondVoice, type Extra, type Stem } from './extras'
import { melodyNotes, melodyPath, type MelodyNote } from './melody'
import type { Activations } from './pitchmodel'
import { beatAt, beatTime, findBars, onsetEnvelope, pulseBars, pulseBeats, trackBeats, type Beats, type Pulse } from './rhythm'
import { detuning, keyScale, meantPitches, tuned, voiceNotes, withoutSlips, type Curve } from './voice'

export interface TranscribeOptions {
  title?: string
  /** Known tempo, if the user has one */
  bpm?: number
  beatsPerBar?: 3 | 4 | 'auto'
  range?: 'auto' | 'high' | 'low'
  chords?: boolean
  triplets?: boolean
  /** Further lines to write down as parts of their own */
  extras?: Extra[]
}
export interface Analysis {
  beats: Beats
  bar: { beats: number; phase: number }
  key: { fifths: number; minor: boolean }
  notes: MelodyNote[]
  chords: ChordSpan[]
  lines: { kind: Extra; notes: MelodyNote[] }[]
}

/** What the further networks have found out; everything works without them, but less well */
export interface Clues {
  pulse?: Pulse
  /** The singing voice by itself */
  voice?: { curve: Curve; attack: Float32Array; act: Activations; flux: Float32Array }
  /** Bass and the other instruments by themselves */
  bass?: Stem
  other?: Stem
}
/** Strength of a pitch class in the strongest octave, averaged between two times */
function presence(a: Activations) {
  return (from: number, to: number, pc: number) => {
    const i = Math.max(0, Math.floor(from / a.dt))
    const j = Math.min(a.T, Math.max(i + 1, Math.floor(to / a.dt)))
    let best = 0
    for (let k = (pc + 3) % 12; k < 88; k += 12) {
      let s = 0
      for (let t = i; t < j; t++) s += a.notes[t * 88 + k]
      best = Math.max(best, s / (j - i))
    }
    return best
  }
}
export function analyse(a: Activations, flux: { all: Float32Array; low: Float32Array }, o: TranscribeOptions = {}, clues: Clues = {}): Analysis {
  const env = onsetEnvelope(a, flux.all)
  const pulse = clues.pulse
  const beats = (pulse && pulseBeats(pulse, o.bpm)) || trackBeats(env, a.dt, o.bpm)
  const range: [number, number] = o.range === 'high' ? [60, 96] : o.range === 'low' ? [40, 72] : [50, 88]
  const path = melodyPath(a, { range })
  let notes = melodyNotes(path, a, env)
  const { chroma, bass } = beatChroma(a, beats.times, path)
  const hist = Array<number>(12).fill(0)
  for (const c of chroma) c.forEach((v, i) => (hist[i] += v))
  for (const n of notes) hist[n.midi % 12] += (n.end - n.t) * 0.5
  const key = estimateKey(hist)
  const nov = chromaNovelty(chroma, bass)
  const accent = beats.times.slice(0, -1).map((t) => {
    const k = Math.round(t / a.dt)
    let v = 0
    for (let i = Math.max(0, k - 3); i <= Math.min(flux.low.length - 1, k + 4); i++) v = Math.max(v, flux.low[i])
    return v
  })
  // recognised chord changes are the best evidence for bar lines
  for (const c of detectChords(chroma, bass, key.fifths, () => 1).slice(1)) nov[c.from] += 0.8
  const sizes = o.beatsPerBar === 3 ? [3] : o.beatsPerBar === 4 ? [4] : [4, 3]
  const bar = pulse ? pulseBars(pulse, beats.times, sizes) : findBars(accent, nov, sizes)
  const chords = detectChords(chroma, bass, key.fifths, (b) => (((b - bar.phase) % bar.beats) + bar.beats) % bar.beats)
  if (clues.voice) {
    const { attack, act } = clues.voice
    let { curve } = clues.voice
    if (o.range === 'high' || o.range === 'low') curve = { ...curve, sure: curve.sure.map((v, i) => (curve.pitch[i] > range[0] - 1 && curve.pitch[i] < range[1] + 1 ? v : 0)) }
    const detune = detuning(voiceNotes(curve, attack))
    const scale = keyScale(detune, key.fifths)
    const spans = chords.map((c) => ({ from: beats.times[c.from], to: beats.times[c.to] ?? Infinity, pcs: chordPcs(c).map((p) => p % 12) }))
    notes = withoutSlips(meantPitches(
      tuned(voiceNotes(curve, attack, scale), detune),
      curve,
      { scale, voice: presence(act), all: presence(a), chordAt: (t) => spans.find((c) => c.from <= t && t < c.to)?.pcs ?? [] },
      attack,
    ))
  }
  return { beats, bar, key, notes, chords: o.chords === false ? [] : chords, lines: extraLines({ act: a, flux: flux.all }, notes, o.extras ?? [], clues) }
}

/** Without separated sources the whole recording has to do. */
function extraLines(mix: Stem, lead: MelodyNote[], want: Extra[], clues: Clues): Analysis['lines'] {
  const find: Record<Extra, () => MelodyNote[]> = {
    second: () => secondVoice(clues.voice ?? mix, lead),
    // without singing, the instrument in front is the melody itself
    instrument: () => (clues.voice && clues.other ? instrumentLine(clues.other) : clues.voice ? [] : clues.other ? secondVoice(clues.other, lead) : []),
    bass: () => bassLine(clues.bass ?? mix),
  }
  return EXTRAS.filter((k) => want.includes(k)).map((kind) => ({ kind, notes: find[kind]() })).filter((l) => l.notes.length > 3)
}
const PARTS: Record<Extra, { name: string; abbr: string; instrument: string }> = {
  second: { name: 'Second voice', abbr: '2nd', instrument: 'Voice' },
  instrument: { name: 'Instrument', abbr: 'Inst.', instrument: 'Melody' },
  bass: { name: 'Bass', abbr: 'Bass', instrument: 'Bass Guitar' },
}
export function toRaw(an: Analysis, o: TranscribeOptions = {}): RawScore {
  const raw = an.notes.map((n) => beatAt(an.beats.times, n.t))
  const pos = metricGrid(raw, an.notes.map((n, i) => raw[i] - beatAt(an.beats.times, n.t - n.soft)))
  const first = Math.min(...pos, ...an.chords.map((c) => c.from))
  if (!an.notes.length) throw new Error('No melody was found in this recording.')
  const origin = an.bar.phase + Math.floor((first - an.bar.phase) / an.bar.beats) * an.bar.beats
  const at = (b: number) => (b - origin) * PPQ
  const timed = (list: MelodyNote[], pos: number[]): RawNote[] =>
    list.map((n, i) => {
      const s = at(pos[i])
      return { start: Math.max(0, s), len: Math.max(PPQ / 8, at(beatAt(an.beats.times, n.end)) - s), midi: n.midi, vel: n.vel }
    })
  const notes = timed(an.notes, pos)
  const oct = octaveFit(notes)
  const chords = an.chords.map((c) => ({ root: c.root, kind: c.kind, bass: c.bass, at: Math.max(0, at(c.from)) }))
  // the other lines fill the bars that the melody and its chords need, and do not add any
  const bar = PPQ * an.bar.beats
  const end = Math.ceil(Math.max(...notes.map((n) => n.start + n.len), ...chords.map((c) => c.at + PPQ)) / bar - 0.05) * bar
  const lines = an.lines.map((l) => {
    const list = l.notes.filter((n) => beatAt(an.beats.times, n.t) > origin - 0.2)
    const raw = timed(list, metricGrid(list.map((n) => beatAt(an.beats.times, n.t))))
    return {
      name: PARTS[l.kind].name,
      abbr: PARTS[l.kind].abbr,
      instrument: INSTRUMENTS.find((i) => i.name === PARTS[l.kind].instrument),
      notes: raw.filter((n) => n.start < end - PPQ / 8).map((n) => ({ ...n, len: Math.min(n.len, end - n.start), midi: n.midi + (l.kind === 'second' ? oct : 0) })),
    }
  })
  return {
    title: o.title,
    tempo: an.beats.bpm,
    meter: { beats: an.bar.beats, unit: 4 },
    key: an.key,
    tracks: [{ name: 'Melody', instrument: INSTRUMENTS.find((i) => i.name === 'Voice'), notes: notes.map((n) => ({ ...n, midi: n.midi + oct })) }, ...lines.filter((l) => l.notes.length > 3)],
    chords,
    quant: { triplets: o.triplets ?? true, legato: PPQ / 2 },
    heard: (tick) => beatTime(an.beats.times, origin + tick / PPQ),
  }
}
export interface HumOptions {
  /** Quarter notes per minute */
  bpm: number
  /** Seconds into the recording at which beat 1 falls */
  start: number
  fifths: number
}
/** Notes of a hummed or sung line recorded against a metronome, in ticks from beat 1. */
export function transcribeHum(curve: Curve, attack: Float32Array, o: HumOptions): RawNote[] {
  const free = voiceNotes(curve, attack).filter((n) => n.end - n.t > 0.05 && n.t > o.start - 0.3)
  const notes = withoutSlips(tuned(free))
  const beat = (t: number) => ((t - o.start) * o.bpm) / 60
  const pos = metricGrid(notes.map((n) => beat(n.t)))
  return notes.map((n, i) => ({ start: Math.max(0, pos[i]) * PPQ, len: Math.max(PPQ / 4, (beat(n.end) - pos[i]) * PPQ), midi: n.midi }))
}

export function transcribe(a: Activations, flux: { all: Float32Array; low: Float32Array }, o: TranscribeOptions = {}, clues: Clues = {}): Score {
  const s = buildScore(toRaw(analyse(a, flux, o, clues), o))
  s.settings.diagrams = 'top'
  return s
}

/**
 * Places note starts (in beats) on the metric grid. Detected attacks come late rather than early, and strong
 * positions are likelier than weak ones, so a plain rounding would produce needless syncopation. `soft` tells by how
 * much each start may lie earlier.
 */
export function metricGrid(raw: number[], soft: number[] = [], feels = FEELS): number[] {
  // most songs are either straight or swung throughout
  return feels.map((w) => placeOn(raw, soft, w)).reduce((a, b) => (b.cost < a.cost ? b : a)).out
}
/** Cost of a start on the beat, 1/4, 1/3, 1/2, 2/3 and 3/4 after it; `all` is charged per note for the feel itself */
export const FEELS = [
  { w: [0, 0.55, 0.75, 0.15, 0.75, 0.5], all: 0 },
  { w: [0, 0.4, 2, 0.15, 2, 0.35], all: -0.05 },
  { w: [0, 2, 0.5, 1.2, 0.1, 2], all: 0.05 },
]
function placeOn(raw: number[], soft: number[], feel: (typeof FEELS)[number]): { out: number[]; cost: number } {
  const frac = (x: number) => x - Math.floor(x)
  // typical lateness: the shift that lines up best with eighth notes
  let bias = 0
  let best = Infinity
  const sharp = raw.filter((_, i) => !soft[i])
  const sure = sharp.length > raw.length * 0.3 ? sharp : raw
  for (let b = -0.08; b <= 0.24; b += 0.02) {
    const e = sure.reduce((s, p) => s + Math.min(0.12, Math.abs((p - b) * 2 - Math.round((p - b) * 2)) / 2), 0) / sure.length + Math.abs(b) * 0.12
    if (e < best) {
      best = e
      bias = b
    }
  }
  const cands = [0, 1 / 4, 1 / 3, 1 / 2, 2 / 3, 3 / 4]
  const weight = feel.w
  let total = 0
  const out: number[] = []
  raw.forEach((p, i) => {
    const x = p - bias
    let sel = x
    let cost = Infinity
    const prev = out[i - 1] ?? -Infinity
    const neighbourTriplet = [raw[i - 1], raw[i + 1]].some((q) => q !== undefined && Math.floor(q - bias + 0.1) === Math.floor(x + 0.1) && Math.min(Math.abs(frac(q - bias) - 1 / 3), Math.abs(frac(q - bias) - 2 / 3)) < 0.06)
    for (const base of [Math.floor(x) - 1, Math.floor(x), Math.floor(x) + 1])
      cands.forEach((c, k) => {
        const g = base + c
        if (g <= prev + 0.12) return
        const late = x - g
        const d = late > 0 ? Math.max(0, late - (soft[i] ?? 0)) : late
        const trip = k === 2 || k === 4
        const v = (d / (d > 0 ? 0.13 : 0.09)) ** 2 + weight[k] - (trip && neighbourTriplet ? 0.75 : 0)
        if (v < cost) {
          cost = v
          sel = g
        }
      })
    out.push(sel)
    total += Math.min(4, cost) + feel.all
  })
  return { out, cost: total }
}
