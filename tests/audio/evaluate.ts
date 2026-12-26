/** Scores the transcription of the test songs against the truth. Usage: tsx evaluate.ts <cache> [filter] [-v] [-a: with the further networks] */
import fs from 'node:fs'
import { chordPcs, chordLabel } from '../../src/model/chords'
import { buildTimeline } from '../../src/model/timeline'
import { evTicks } from '../../src/model/duration'
import { validate, voiceOf, keyAt, measureLen } from '../../src/model/score'
import { midiOf, pitchLabel } from '../../src/model/pitch'
import { fluxes } from '../../src/transcribe/dsp'
import { HOP, RATE, type Activations } from '../../src/transcribe/pitchmodel'
import { analyse, transcribe } from '../../src/transcribe/transcribe'
import { clues } from './real'
import { bpmOf, SONGS } from './songs'

const [cache, filter = ''] = process.argv.slice(2)
const verbose = process.argv.includes('-v')
const rd = (n: string) => {
  const b = fs.readFileSync(`${cache}/${n}`)
  return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength))
}
let sumF = 0
let n = 0
let sumN = 0
for (const [name, make] of Object.entries(SONGS)) {
  if (!name.includes(filter) || !fs.existsSync(`${cache}/${name}.contours`)) continue
  const L = rd(name + '.L')
  const R = rd(name + '.R')
  const notes = rd(name + '.notes')
  const a: Activations = { T: notes.length / 88, dt: HOP / RATE, notes, onsets: rd(name + '.onsets'), contours: rd(name + '.contours') }
  const truth = make()
  const tl = buildTimeline(truth)
  const ref = tl.notes.filter((x) => x.part === 0)
  const flux = fluxes(L.map((x, i) => (x + R[i]) / 2), RATE, HOP)
  const more = process.argv.includes('-a') && fs.existsSync(`${cache}/${name}.pulse`) ? clues(cache, name, fs.existsSync(`${cache}/${name}.v.notes`) ? 'vb' : 'b') : {}
  const an = analyse(a, flux, {}, more)
  const used = new Set<number>()
  let hit = 0
  for (const r of ref) {
    const k = an.notes.findIndex((x, i) => !used.has(i) && x.midi === r.midi && Math.abs(x.t - r.t) < +(process.env.TOL ?? 0.1))
    if (k >= 0) {
      used.add(k)
      hit++
    }
  }
  const P = hit / (an.notes.length || 1)
  const Rc = hit / ref.length
  const F = (2 * P * Rc) / (P + Rc || 1)
  sumF += F
  n++
  // chord overlap by time
  const refCh = tl.slots.flatMap((sl) => truth.parts[0].measures[sl.m].chords.map((c) => ({ t: sl.t + (c.tick / sl.len) * sl.dur, c })))
  let ok = 0
  let tot = 0
  for (let t = refCh[0].t + 0.05; t < tl.duration; t += 0.1) {
    const rc = refCh.filter((x) => x.t <= t).at(-1)!.c
    const c = an.chords.find((x) => an.beats.times[x.from] <= t && t < an.beats.times[x.to])
    tot++
    if (c && chordPcs(c).slice(0, 3).join() === chordPcs(rc).slice(0, 3).join()) ok++
  }
  const s = transcribe(a, flux, {}, more)
  const errs = validate(s)
  // notation: share of written notes whose position and pitch class are exactly right
  const written = (x: typeof s) => {
    const o: { b: number; p: number }[] = []
    let base = 0
    x.measures.forEach((_, m) => {
      let t = base
      let tied = false
      for (const e of voiceOf(x, { part: 0, staff: 0, voice: 0 }, m)) {
        if (e.notes.length && !tied) o.push({ b: t, p: midiOf(e.notes[0]) % 12 })
        tied = !!e.notes[0]?.tie
        t += evTicks(e, measureLen(x, m))
      }
      base += measureLen(x, m)
    })
    return o
  }
  const A = written(truth)
  const B = written(s)
  let exact = 0
  for (let off = -8; off <= 8; off++) {
    const set = new Set(B.map((x) => `${x.b + off * 10080}:${x.p}`))
    exact = Math.max(exact, A.filter((x) => set.has(`${x.b}:${x.p}`)).length)
  }
  const N = (2 * exact) / (A.length + B.length)
  sumN += N
  console.log(`${name.padEnd(16)} N ${N.toFixed(2)} F ${F.toFixed(2)} (P ${P.toFixed(2)} R ${Rc.toFixed(2)})  chords ${(ok / tot).toFixed(2)}  bpm ${an.beats.bpm.toFixed(1)}/${bpmOf(truth)}  bar ${an.bar.beats}/${truth.measures[0].meter!.beats} key ${an.key.fifths}/${keyAt(truth, 0).fifths} ${errs.length ? 'INVALID ' + errs[0] : ''}`)
  if (verbose) {
    const show = (x: typeof s) => x.measures.slice(0, 12).map((_, m) => x.parts[0].measures[m].chords.map((c) => `[${chordLabel(c)}@${c.tick / 10080}]`).join('') + ' ' + voiceOf(x, { part: 0, staff: 0, voice: 0 }, m).map((e) => (e.full ? 'R' : (e.notes.map((q) => pitchLabel(q) + (q.tie ? '~' : '')).join('+') || 'r') + ':' + e.dur.base + '.'.repeat(e.dur.dots) + (e.tuplet ? 't' : ''))).join(' ')).join('\n   ')
    console.log('   ' + show(s) + '\n  truth\n   ' + show(truth))
  }
}
console.log('mean F', (sumF / n).toFixed(3), 'N', (sumN / n).toFixed(3))
