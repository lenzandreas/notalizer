import { expect, test } from 'vitest'
import { markOf, settled } from '../src/audio/mark'
import { cut, pieces, shaped } from '../src/audio/tape'
import * as E from '../src/model/edit'
import { heardAt, isHeard } from '../src/model/heard'
import { buildScore } from '../src/model/quantize'
import { buildTimeline, timeOf } from '../src/model/timeline'
import { PPQ, type Score } from '../src/model/types'

const RATE = 22050
/** Puts the pieces together as the browser does */
function played(x: Float32Array, rec: number, seconds: number, speed: number) {
  const out = new Float32Array(Math.round(seconds * RATE))
  const { hop, fade } = pieces(speed, RATE)
  for (const { at, from } of cut(x, RATE, rec, speed)) {
    const o = Math.round(at * RATE)
    if (o >= out.length) return out
    shaped(x, from, hop + fade, fade).forEach((v, i) => o + i < out.length && (out[o + i] += v))
  }
  return out
}
const tone = (hz: number, seconds: number) => Float32Array.from({ length: seconds * RATE }, (_, i) => 0.5 * Math.sin((2 * Math.PI * hz * i) / RATE) + 0.2 * Math.sin((2 * Math.PI * hz * 2.01 * i) / RATE))
const crossings = (x: Float32Array) => x.reduce((n, v, i) => n + (i && v >= 0 && x[i - 1] < 0 ? 1 : 0), 0) / (x.length / RATE)

test('at full speed the recording is unchanged', () => {
  const x = tone(220, 4)
  const y = played(x, 1, 2, 1)
  const from = Math.round(0.05 * RATE)
  for (let i = from; i < y.length; i += 37) expect(y[i]).toBeCloseTo(x[RATE + i], 4)
})
test('slower and faster, the pitch and the loudness stay', () => {
  const x = tone(196, 8)
  for (const speed of [0.25, 0.5, 0.8, 1.5]) {
    const y = played(x, 0.5, 3, speed).subarray(2000)
    expect(Math.abs(crossings(y) - 196)).toBeLessThan(2)
    const power = Math.sqrt(y.reduce((a, v) => a + v * v, 0) / y.length)
    expect(Math.abs(power - Math.sqrt(0.29 / 2))).toBeLessThan(0.02)
  }
})
test('clicks come at their time at every speed', () => {
  const x = new Float32Array(8 * RATE)
  for (let k = 0; k < 16; k++) for (let i = 0; i < 200; i++) x[(k * RATE) / 2 + i] = Math.sin(i * 0.9) * (1 - i / 200)
  for (const speed of [0.5, 0.75, 1, 1.5]) {
    const y = played(x, 0, 4, speed)
    for (let k = 1; (k * 0.5) / speed < 3.8; k++) {
      const c = Math.round(((k * 0.5) / speed) * RATE)
      const w = Math.round(0.1 * RATE)
      let top = c - w
      for (let i = c - w; i < c + w; i++) if (Math.abs(y[i]) > Math.abs(y[top])) top = i
      // a click between two pieces is softer when a part of the sound has to be left out
      expect(Math.abs(y[top])).toBeGreaterThan(speed > 1 ? 0.15 : 0.3)
      expect(Math.abs(top - c) / RATE).toBeLessThan(0.035)
    }
  }
})
test('a copy that begins late is put back to its place', () => {
  const x = Float32Array.from({ length: 3 * RATE }, (_, i) => Math.sin(i * 0.05 + 3 * Math.sin(i * 0.0007)) * Math.min(1, i / RATE))
  const m = markOf({ audio: x, rate: RATE })
  for (const d of [0, 1105, 2257, -300]) {
    const copy = Float32Array.from({ length: x.length + 3000 }, (_, i) => x[i - d] ?? 0)
    const y = settled(copy, m)
    for (let i = 20000; i < 40000; i += 777) expect(y[i]).toBeCloseTo(x[i], 5)
  }
})

/** Eight bars in four, whose beats get a little slower */
const at = (beat: number) => 2 + beat * 0.5 + beat * beat * 0.002
function song(): Score {
  const notes = Array.from({ length: 32 }, (_, i) => ({ start: i * PPQ, len: PPQ, midi: 60 + (i % 8) }))
  const s = buildScore({ tempo: 120, meter: { beats: 4, unit: 4 }, key: { fifths: 0 }, tracks: [{ name: 'Melody', notes }], heard: (t) => at(t / PPQ) })
  s.settings.chordPlayback = 'off'
  return s
}
/** Every note is heard where the recording has it */
function inTime(s: Score, shift = 0) {
  const tl = buildTimeline(s, true)
  const rec = (t: number) => {
    const r = tl.runs.find((q) => t >= q.t - 1e-6 && t < q.end - 1e-6)
    return r && r.rec + t - r.t
  }
  let n = 0
  for (const x of tl.notes) {
    const r = rec(x.t)
    if (r === undefined) continue
    const beat = Array.from({ length: 33 }, (_, i) => i).reduce((a, i) => (Math.abs(at(i) - r) < Math.abs(at(a) - r) ? i : a), 0)
    expect(Math.abs(at(beat) - r)).toBeLessThan(0.01)
    expect((beat - shift + 32) % 8).toBe(x.midi - 60)
    n++
  }
  return { tl, n }
}
test('the score follows the recording', () => {
  const s = song()
  const { tl, n } = inTime(s)
  expect(n).toBe(32)
  expect(tl.runs).toHaveLength(1)
  expect(tl.duration).toBeCloseTo(at(32) - at(0), 2)
  expect(timeOf(tl, 3, 2 * PPQ)).toBeCloseTo(at(14) - at(0), 2)
  // by itself it keeps its own tempo
  expect(buildTimeline(s)).toMatchObject({ runs: [] })
  expect(buildTimeline(s).duration).toBeCloseTo(16)
})
test('bars that come and go make the recording jump', () => {
  const s = song()
  E.deleteMeasures(s, 2, 2)
  E.insertMeasures(s, 4, 1)
  const { tl, n } = inTime(s)
  expect(n).toBe(28)
  expect(tl.runs).toHaveLength(3)
  s.measures[1].repeatEnd = 2
  expect(inTime(s).n).toBe(36)
})
test('other bar lines keep the times', () => {
  const s = song()
  E.setMeter(s, 0, { beats: 3, unit: 4 })
  expect(s.measures[1].heard).toHaveLength(4)
  expect(inTime(s).n).toBe(32)
  E.setMeter(s, 0, { beats: 4, unit: 4 })
  expect(inTime(s).n).toBe(32)
  // music moved to the right: the bar begins earlier in the recording
  E.shiftMusic(s, PPQ)
  expect(s.measures.every((m, i) => !m.heard || (isHeard(m) && Math.abs(heardAt(m.heard, 4 * PPQ, PPQ) - at(i * 4)) < 0.02))).toBe(true)
  expect(inTime(s).n).toBeGreaterThan(30)
  E.shiftMusic(s, -PPQ)
  E.setPickup(s, 2 * PPQ)
  inTime(s)
})
