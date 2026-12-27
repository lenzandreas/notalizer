/** Chord recognition: beat-wise chroma, templates and a Viterbi pass. */
import type { Step } from '../model/types'
import { spellPc } from '../model/pitch'
import { SCALE_MAJ } from '../model/quantize'
import type { Activations } from './pitchmodel'

export interface ChordSpan {
  /** Beat index */
  from: number
  to: number
  root: { step: Step; alter: number }
  kind: string
  bass?: { step: Step; alter: number }
}
const TYPES: { kind: string; tones: number[]; prior: number }[] = [
  { kind: '', tones: [0, 4, 7], prior: 0 },
  { kind: 'm', tones: [0, 3, 7], prior: 0 },
  { kind: '7', tones: [0, 4, 7, 10], prior: -0.05 },
  { kind: 'maj7', tones: [0, 4, 7, 11], prior: -0.07 },
  { kind: 'm7', tones: [0, 3, 7, 10], prior: -0.06 },
  { kind: 'sus4', tones: [0, 5, 7], prior: -0.08 },
  { kind: 'dim', tones: [0, 3, 6], prior: -0.08 },
]

/** Per-beat chroma of the accompaniment range and of the bass. */
export function beatChroma(a: Activations, beats: number[], melody?: Int16Array): { chroma: Float32Array[]; bass: Float32Array[] } {
  const chroma: Float32Array[] = []
  const bass: Float32Array[] = []
  for (let b = 0; b + 1 < beats.length; b++) {
    const c = new Float32Array(12)
    const l = new Float32Array(12)
    const t0 = Math.max(0, Math.round(beats[b] / a.dt))
    const t1 = Math.min(a.T, Math.round(beats[b + 1] / a.dt))
    for (let t = t0; t < t1; t++)
      for (let p = 0; p < 88; p++) {
        const v = a.notes[t * 88 + p]
        if (v < 0.12) continue
        const midi = p + 21
        const mel = melody && melody[t] === midi
        if (midi < 84) c[midi % 12] += v * (mel ? 0.35 : 1) * (midi < 40 ? 0.6 : midi > 72 ? 0.6 : 1)
        if (midi < 55) l[midi % 12] += v * (midi < 48 ? 1 : (55 - midi) / 8)
      }
    const n = Math.max(1, t1 - t0)
    chroma.push(c.map((v) => v / n))
    bass.push(l.map((v) => v / n))
  }
  return { chroma, bass }
}
const unit = (v: Float32Array) => {
  let s = 0
  for (const x of v) s += x * x
  const k = Math.sqrt(s)
  return k > 1e-6 ? v.map((x) => x / k) : v
}
/** Cosine distance between neighbouring beats, looking two beats to either side. */
export function chromaNovelty(chroma: Float32Array[], bass: Float32Array[]): number[] {
  const at = (arr: Float32Array[], i: number, j: number) => {
    const s = new Float32Array(12)
    for (let k = Math.max(0, i); k < Math.min(arr.length, j); k++) for (let p = 0; p < 12; p++) s[p] += arr[k][p]
    return unit(s)
  }
  const dist = (x: Float32Array, y: Float32Array) => 1 - x.reduce((s, v, i) => s + v * y[i], 0)
  return chroma.map((_, i) => (i ? dist(at(chroma, i - 2, i), at(chroma, i, i + 2)) + 0.4 * dist(at(bass, i - 1, i), at(bass, i, i + 1)) : 0))
}

export function detectChords(chroma: Float32Array[], bass: Float32Array[], fifths: number, barOf: (beat: number) => number): ChordSpan[] {
  const S = TYPES.length * 12
  const N = chroma.length
  if (!N) return []
  const energy = chroma.map((c) => c.reduce((a, b) => a + b, 0))
  const loud = [...energy].sort((a, b) => a - b)[Math.floor(N * 0.7)] || 1
  const emit = chroma.map((c0, i) => {
    const c = unit(c0.map((v) => Math.sqrt(v)))
    const b = unit(bass[i])
    return TYPES.flatMap((ty) =>
      Array.from({ length: 12 }, (_, r) => {
        let inside = 0
        for (const x of ty.tones) inside += c[(r + x) % 12] * (x === 10 || x === 11 ? 0.85 : 1)
        let outside = 0
        for (let p = 0; p < 12; p++) if (!ty.tones.includes((p - r + 12) % 12)) outside += c[p]
        // diatonic chords are more likely
        const dia = ty.tones.filter((x) => SCALE_MAJ.includes((((r + x - fifths * 7) % 12) + 12) % 12)).length / ty.tones.length
        return inside / Math.sqrt(ty.tones.length) - 0.35 * outside + ty.prior + 0.16 * dia + 0.22 * b[r] + 0.05 * b[(r + 7) % 12]
      }),
    )
  })
  const back: Int16Array[] = []
  let cur = Float64Array.from(emit[0])
  for (let t = 1; t < N; t++) {
    const change = barOf(t) === 0 ? 0.28 : barOf(t) === 2 ? 0.55 : 1
    let bi = 0
    for (let s = 1; s < S; s++) if (cur[s] > cur[bi]) bi = s
    const nx = new Float64Array(S)
    const bk = new Int16Array(S)
    for (let s = 0; s < S; s++) {
      const stay = cur[s]
      const jump = cur[bi] - change
      nx[s] = Math.max(stay, jump) + emit[t][s] * Math.min(1, energy[t] / loud + 0.1)
      bk[s] = stay >= jump ? s : bi
    }
    back.push(bk)
    cur = nx
  }
  let s = cur.indexOf(Math.max(...cur))
  const states = [s]
  for (let t = N - 1; t > 0; t--) states.push((s = back[t - 1][s]))
  states.reverse()
  const out: ChordSpan[] = []
  for (let i = 0; i < N; ) {
    let j = i
    while (j < N && states[j] === states[i]) j++
    const ty = TYPES[Math.floor(states[i] / 12)]
    const r = states[i] % 12
    let e = 0
    for (let k = i; k < j; k++) e = Math.max(e, energy[k])
    if (e > loud * 0.12) {
      // slash chord when the bass clearly rests on another chord tone
      const b = new Float32Array(12)
      for (let k = i; k < j; k++) for (let p = 0; p < 12; p++) b[p] += bass[k][p]
      const top = b.indexOf(Math.max(...b))
      const slash = top !== r && ty.tones.includes((top - r + 12) % 12) && b[top] > 2.5 * b[r] && b[top] > 0.2 * (j - i)
      out.push({ from: i, to: j, root: spellPc(r, fifths), kind: ty.kind, ...(slash && { bass: spellPc(top, fifths) }) })
    }
    i = j
  }
  return out
}
