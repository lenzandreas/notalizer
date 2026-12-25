/** Random search over the melody tracker's constants. Usage: tsx tune.ts <cache> <seed> <seconds> */
import fs from 'node:fs'
import { buildTimeline } from '../../src/model/timeline'
import { fluxes } from '../../src/transcribe/dsp'
import { melodyNotes, melodyPath, TUNING } from '../../src/transcribe/melody'
import { HOP, RATE } from '../../src/transcribe/pitchmodel'
import { onsetEnvelope } from '../../src/transcribe/rhythm'
import { SONGS } from './songs'
const [cache, seed, secs] = process.argv.slice(2)
const rd = (n: string) => { const b = fs.readFileSync(`${cache}/${n}`); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)) }
const data = Object.keys(SONGS).map((name) => {
  const notes = rd(name + '.notes'); const L = rd(name + '.L')
  const a = { T: notes.length / 88, dt: HOP / RATE, notes, onsets: rd(name + '.onsets'), contours: rd(name + '.contours') }
  return { name, a, env: onsetEnvelope(a, fluxes(L, RATE, HOP).all), ref: buildTimeline(SONGS[name]()).notes.filter((x) => x.part === 0) }
})
const score = () => {
  let s = 0
  let min = 1
  for (const d of data) {
    const got = melodyNotes(melodyPath(d.a, undefined), d.a, d.env)
    const used = new Set<number>()
    let hit = 0
    for (const r of d.ref) { const k = got.findIndex((x, i) => !used.has(i) && x.midi === r.midi && Math.abs(x.t - r.t) < 0.13); if (k >= 0) { used.add(k); hit++ } }
    const f = (2 * hit) / (got.length + d.ref.length)
    s += f; min = Math.min(min, f)
  }
  return s / data.length + 0.15 * min
}
let r = +seed * 7919 + 1
const rnd = () => ((r = (r * 48271) % 2147483647) / 2147483647)
let best = { ...TUNING }
let bs = score()
console.log('start', bs.toFixed(3))
const end = Date.now() + +secs * 1000
while (Date.now() < end) {
  Object.assign(TUNING, best)
  for (const k of Object.keys(TUNING) as (keyof typeof TUNING)[]) if (rnd() < 0.4) TUNING[k] = +(best[k] * Math.exp((rnd() - 0.5) * 0.9)).toFixed(4)
  const s = score()
  if (s > bs) { bs = s; best = { ...TUNING } }
}
console.log(bs.toFixed(3), JSON.stringify(best))
