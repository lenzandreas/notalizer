/** Notes of a single voice from its pitch curve. */
import type { MelodyNote } from './melody'

/** What the pitch tracker says about one voice, one value per frame */
export interface Curve {
  /** Seconds per frame */
  dt: number
  /** MIDI pitch with fractions */
  pitch: Float32Array
  /** 0..1, voiced from 0.5 on */
  sure: Float32Array
  /** Loudness in dB */
  level: Float32Array
}
/** Tuned on half of the real songs, see tests/audio/real.ts. */
export const VOICE = { note: 8, off: 2, onset: 7, dip: 1, late: 0.03, free: 0.2, foreign: 3 }

/** Semitones that belong to the music: their common detuning, and how likely each pitch class is (0..1) */
export interface Scale {
  detune: number
  fits: number[]
}

/**
 * Splits the curve into notes and gaps with the smallest total cost, found exactly by dynamic programming (after
 * segment_notes of SwiftF0, MIT): every note costs `note`, every frame its distance from the note's pitch and its
 * doubt about being sung. `attack` (0..1 per frame) makes it cheaper to begin a note, also on the same pitch.
 * With a `scale` only its semitones are notes.
 */
export function voiceNotes(c: Curve, attack?: Float32Array, scale?: Scale, o = VOICE): MelodyNote[] {
  const n = c.pitch.length
  const step = scale ? 1 : 0.1
  let lo = Infinity
  let hi = -Infinity
  for (let t = 0; t < n; t++)
    if (c.sure[t] > 0.3) {
      lo = Math.min(lo, c.pitch[t])
      hi = Math.max(hi, c.pitch[t])
    }
  if (!(hi >= lo)) return []
  if (scale) {
    lo = Math.floor(lo) + scale.detune
    hi = Math.ceil(hi) + 1
  }
  const M = Math.round((hi - lo) / step) + 1
  const low = Math.round(lo - (scale?.detune ?? 0))
  const extra = Float64Array.from({ length: M }, (_, k) => (scale ? o.foreign * (1 - scale.fits[(low + k) % 12]) : 0))
  const W = Math.round(0.064 / c.dt)
  const quiet = (t: number) => {
    let l = -Infinity
    let r = -Infinity
    for (let k = 0; k <= W; k++) {
      l = Math.max(l, c.level[Math.max(0, t - k)])
      r = Math.max(r, c.level[Math.min(n - 1, t + k)])
    }
    return Math.max(0, Math.min(l, r) - c.level[t] - 3)
  }
  const cost = new Float64Array(M).fill(Infinity)
  const from = new Int32Array(M)
  const back = new Int32Array(n + 1)
  const kind = new Int32Array(n + 1).fill(-1)
  let best = 0
  for (let t = 0; t < n; t++) {
    const start = best + o.note - (attack ? o.onset * attack[t] : 0)
    const s = c.sure[t]
    const p = Math.min(0.99, Math.max(0.01, s))
    const q = -Math.log(p / (1 - p)) + o.dip * quiet(t)
    const at = (c.pitch[t] - lo) / step
    let j = 0
    for (let k = 0; k < M; k++) {
      if (start + extra[k] < cost[k]) {
        cost[k] = start + extra[k]
        from[k] = t
      }
      cost[k] += q + s * Math.min(o.off, Math.max(0, Math.abs(k - at) * step - o.free))
      if (cost[k] < cost[j]) j = k
    }
    back[t + 1] = t
    if (cost[j] < best) {
      best = cost[j]
      back[t + 1] = from[j]
      kind[t + 1] = j
    }
  }
  const out: MelodyNote[] = []
  for (let b = n; b > 0; b = back[b]) {
    if (kind[b] < 0) continue
    const a = back[b]
    let l = -Infinity
    for (let t = a; t < b; t++) l = Math.max(l, c.level[t])
    out.push({ t: a * c.dt - o.late, end: b * c.dt, midi: lo + kind[b] * step, vel: Math.min(1, Math.max(0.1, 1 + l / 40)), soft: 0 })
  }
  return out.reverse()
}
/** The detuning the notes have in common, −0.5..0.5 semitones. */
export function detuning(notes: MelodyNote[]): number {
  let x = 0
  let y = 0
  for (const q of notes) {
    const w = Math.min(1, q.end - q.t)
    x += w * Math.cos(2 * Math.PI * q.midi)
    y += w * Math.sin(2 * Math.PI * q.midi)
  }
  return Math.atan2(y, x) / (2 * Math.PI)
}
export const tuned = (notes: MelodyNote[], off = detuning(notes)): MelodyNote[] => notes.map((q) => ({ ...q, midi: Math.round(q.midi - off) }))
/** Pitch classes of a key; chromatic neighbours that songs often use count half. */
export function keyScale(detune: number, fifths: number): Scale {
  const tonic = (((fifths * 7) % 12) + 12) % 12
  const major = [1, 0, 1, 0.1, 1, 1, 0.3, 1, 0.3, 1, 0.4, 1]
  return { detune, fits: Array.from({ length: 12 }, (_, pc) => major[(pc - tonic + 12) % 12]) }
}

/** How much each source says about the pitch that was meant. Tuned on half of the real songs. */
export const MEANT = { lift: 0.3, cap: 1.5, voice: 2, all: 0.25, key: 0.7, chord: 0.4 }
export interface Harmony {
  scale: Scale
  /** Strength of a pitch class between two times (seconds), in the voice and in the whole recording */
  voice: (from: number, to: number, pc: number) => number
  all: (from: number, to: number, pc: number) => number
  chordAt: (t: number) => number[]
}
/**
 * Singers slide, waver and are often a little flat, so rounding the sung pitch gives a wrong note three times out of
 * ten. Like a listener, this weighs the sung pitch against the harmony around it.
 */
export function meantPitches(notes: MelodyNote[], c: Curve, h: Harmony, attack: Float32Array, o = MEANT): MelodyNote[] {
  const out: MelodyNote[] = []
  for (const n of notes) {
    const a = Math.max(0, Math.round(n.t / c.dt))
    const b = Math.min(c.pitch.length, Math.max(a + 1, Math.round(n.end / c.dt)))
    const chord = h.chordAt((n.t + n.end) / 2)
    let best = -Infinity
    let midi = n.midi
    for (let m = n.midi - 3; m <= n.midi + 3; m++) {
      let d = 0
      let k = 0
      for (let t = a; t < b; t++)
        if (c.sure[t] > 0.5) {
          // slips of an octave are the tracker's, not the singer's
          const x = c.pitch[t] - h.scale.detune + o.lift - m
          d += Math.min(o.cap, Math.abs(x - 12 * Math.round(x / 12)))
          k++
        }
      const pc = ((m % 12) + 12) % 12
      const v = (k ? -d / k : -Math.abs(m - n.midi)) + o.voice * h.voice(n.t, n.end, pc) + o.all * h.all(n.t, n.end, pc) + o.key * h.scale.fits[pc] + (chord.includes(pc) ? o.chord : 0)
      if (v > best) {
        best = v
        midi = m
      }
    }
    const p = out[out.length - 1]
    // two halves of one note, parted only by a slide
    let hit = 0
    for (let t = a - 3; t <= a + 3; t++) hit = Math.max(hit, attack[t] ?? 0)
    if (p && p.midi === midi && n.t - p.end < 0.05 && hit < 0.3) p.end = n.end
    else out.push({ ...n, midi })
  }
  return out
}
/** A short run of notes that jumps by octaves and back is a slip of the pitch tracker, not a feat of the singer. */
export function withoutSlips(notes: MelodyNote[]): MelodyNote[] {
  const out = notes.map((n) => ({ ...n }))
  for (let i = 0; i < out.length; i++)
    for (const len of [1, 2]) {
      const [p, q] = [out[i - 1], out[i + len]]
      const run = out.slice(i, i + len)
      if (!p || !q || run.length < len || run[run.length - 1].end - run[0].t > 1.2) continue
      const base = (p.midi + q.midi) / 2
      const mean = run.reduce((a, n) => a + n.midi, 0) / len
      const oct = Math.round((mean - base) / 12)
      const far = Math.min(Math.abs(run[0].midi - p.midi), Math.abs(run[len - 1].midi - q.midi))
      if (!oct || far < 11 || Math.abs(p.midi - q.midi) > 9) continue
      for (const n of run) n.midi -= 12 * oct
      break
    }
  return out
}
