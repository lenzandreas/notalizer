/** Picks the leading voice out of the pitch activations. */
import type { Activations } from './pitchmodel'

export interface MelodyNote {
  /** Seconds */
  t: number
  end: number
  midi: number
  vel: number
  /** Seconds by which the note may have begun earlier, because its sound swells slowly */
  soft: number
}
/** Tuned on the arranged songs in tests/audio. */
export const TUNING = { above: 0.3, slope: 0.006, rest: 0.55, change: 1.4, leap: 0.13, onoff: 2.4, ghost: 2.5, ghostCut: 0.85, split: 1.05 }

export const SOFT = { level: 0.85, more: 0.06 }

export interface MelodyOptions {
  /** Lowest and highest MIDI pitch considered */
  range?: [number, number]
  tuning?: Partial<typeof TUNING>
  /** Notes that belong to somebody else */
  skip?: (frame: number, midi: number) => boolean
}

/** Viterbi path through pitches (index = MIDI) with 0 = silence. */
export function melodyPath(a: Activations, o: MelodyOptions = {}): Int16Array {
  const [lo, hi] = o.range ?? [50, 88]
  const tuning = { ...TUNING, ...o.tuning }
  const P = hi - lo + 1
  const T = a.T
  // Loudness-like normalisation: compare against the typical strongest note
  const peaks: number[] = []
  for (let t = 0; t < T; t += 4) {
    let m = 0
    for (let p = lo; p <= hi; p++) m = Math.max(m, a.notes[t * 88 + p - 21])
    peaks.push(m)
  }
  peaks.sort((x, y) => x - y)
  const ref = Math.max(0.25, peaks[Math.floor(peaks.length * 0.75)] ?? 0.5)
  const sal = (t: number, p: number) => {
    const i = t * 88 + p - 21
    let v = a.notes[i] / ref
    if (v < 0.15 || o.skip?.(t, p)) return 0
    // octave ghosts: an equally strong note an octave below usually is the real one
    const below = p - 12 >= 21 ? a.notes[i - 12] / ref : 0
    if (below > v * tuning.ghost) v *= tuning.ghostCut
    return Math.min(1.4, v)
  }
  // The melody is usually on top: penalise notes with strong neighbours above
  const emit = new Float32Array(T * P)
  for (let t = 0; t < T; t++) {
    let above = 0
    for (let p = hi; p >= lo; p--) {
      const s = sal(t, p)
      emit[t * P + p - lo] = s * (1 - tuning.above * Math.min(1, above)) + (s > 0.3 ? tuning.slope * (p - 60) : 0)
      above = Math.max(above, s)
    }
  }
  const REST = tuning.rest
  const back = new Int16Array(T * (P + 1))
  let cur = new Float64Array(P + 1)
  for (let t = 0; t < T; t++) {
    const nx = new Float64Array(P + 1)
    let bi = 0
    for (let s = 1; s <= P; s++) if (cur[s] > cur[bi]) bi = s
    for (let s = 0; s <= P; s++) {
      let b = cur[s]
      let arg = s
      if (s === 0) {
        if (cur[bi] - tuning.onoff > b) {
          b = cur[bi] - tuning.onoff
          arg = bi
        }
      } else {
        if (cur[0] - tuning.onoff > b) {
          b = cur[0] - tuning.onoff
          arg = 0
        }
        // leaps cost more than steps
        for (let q = Math.max(1, s - 14); q <= Math.min(P, s + 14); q++) {
          const d = Math.abs(q - s)
          if (!d) continue
          const c = cur[q] - tuning.change - tuning.leap * d
          if (c > b) {
            b = c
            arg = q
          }
        }
      }
      nx[s] = b + (s ? emit[t * P + s - 1] : REST)
      back[t * (P + 1) + s] = arg
    }
    cur = nx
  }
  const path = new Int16Array(T)
  let s = cur.indexOf(Math.max(...cur))
  for (let t = T - 1; t >= 0; t--) {
    path[t] = s ? s - 1 + lo : 0
    s = back[t * (P + 1) + s]
  }
  return path
}

/** Splits the path into notes at pitch changes and fresh attacks. */
export function melodyNotes(path: Int16Array, a: Activations, env: Float32Array, split = TUNING.split): MelodyNote[] {
  const T = path.length
  const on = (t: number, midi: number) => (t < 0 || t >= T ? 0 : a.onsets[t * 88 + midi - 21])
  const lev = (t: number, midi: number) => (t < 0 || t >= T ? 0 : a.notes[t * 88 + midi - 21])
  const out: MelodyNote[] = []
  const R = Math.round(0.05 / a.dt)
  const minGap = Math.round(0.11 / a.dt)
  for (let t = 0; t < T; ) {
    const m = path[t]
    let e = t
    while (e < T && path[e] === m) e++
    if (m) {
      const cuts = [t]
      for (let k = t + minGap; k < e - R; k++) {
        const v = on(k, m)
        if (v < 0.3) continue
        let top = true
        let around = 1
        for (let d = 1; d <= R; d++) {
          if (on(k - d, m) > v || on(k + d, m) >= v) top = false
          around = Math.min(around, Math.max(on(k - d, m), on(k + d, m)))
        }
        if (!top || k - cuts[cuts.length - 1] < minGap) continue
        // a repeated note shows a dip in level just before, or a real attack in the recording
        let dip = 1
        for (let d = 0; d <= R + 2; d++) dip = Math.min(dip, lev(k - d, m))
        let rise = 0
        for (let d = 0; d <= R + 2; d++) rise = Math.max(rise, lev(k + d, m))
        const attack = Math.max(env[k - 2] ?? 0, env[k - 1] ?? 0, env[k] ?? 0, env[k + 1] ?? 0, env[k + 2] ?? 0)
        const evidence = (v - around) * 1.2 + (rise - dip) * 0.9 + Math.min(1, attack / 2.5) * 0.35
        if (evidence > split) cuts.push(k)
      }
      cuts.push(e)
      for (let i = 0; i + 1 < cuts.length; i++) {
        let v = 0
        for (let k = cuts[i]; k < cuts[i + 1]; k++) v += a.notes[k * 88 + m - 21]
        out.push({ t: cuts[i] * a.dt, end: cuts[i + 1] * a.dt, midi: m, vel: v / (cuts[i + 1] - cuts[i]), soft: 0 })
      }
    }
    t = e
  }
  // The activations of soft attacks rise late: move each start back to the onset peak that caused it
  const back = Math.round(0.16 / a.dt)
  out.forEach((n, i) => {
    const k0 = Math.round(n.t / a.dt)
    const prev = out[i - 1]
    let best = 0.25
    let at = k0
    for (let k = k0 - back; k <= k0 + 3; k++) {
      const v = on(k, n.midi)
      if (v > best && v >= on(k - 1, n.midi) && v >= on(k + 1, n.midi)) {
        best = v
        at = k
      }
    }
    if (at >= k0) {
      let top = 0
      for (let k = k0; k < Math.min(k0 + 0.25 / a.dt, n.end / a.dt); k++) top = Math.max(top, lev(k, n.midi))
      let k = k0
      while (k > k0 - 0.2 / a.dt && lev(k, n.midi) > top * 0.2 && Math.min(lev(k - 1, n.midi), lev(k - 2, n.midi), lev(k - 3, n.midi)) < lev(k, n.midi)) k--
      n.soft = lev(k0, n.midi) < top * SOFT.level ? (k0 - k) * a.dt + SOFT.more : 0
      return
    }
    const t = Math.max(at * a.dt, prev ? prev.t + 0.06 : 0)
    if (prev && prev.end > t) prev.end = t
    n.t = t
  })
  // absorb glitches into their neighbours
  const res: MelodyNote[] = []
  for (const n of out) {
    const len = n.end - n.t
    const p = res[res.length - 1]
    if (len < 0.07) {
      if (p && n.t - p.end < 0.03 && Math.abs(p.midi - n.midi) <= 2) p.end = n.end
      continue
    }
    if (p && p.midi === n.midi && n.t - p.end < 0.06 && on(Math.round(n.t / a.dt), n.midi) < 0.2) p.end = n.end
    else res.push({ ...n })
  }
  return res
}
