import fs from 'node:fs'
import { buildTimeline } from '../../src/model/timeline'
import { fluxes } from '../../src/transcribe/dsp'
import { HOP, RATE } from '../../src/transcribe/pitchmodel'
import { analyse } from '../../src/transcribe/transcribe'
import { SONGS } from './songs'
const [cache, name, n = '16'] = process.argv.slice(2)
const rd = (n: string) => { const b = fs.readFileSync(`${cache}/${n}`); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)) }
const notes = rd(name + '.notes'); const L = rd(name + '.L')
const a = { T: notes.length / 88, dt: HOP / RATE, notes, onsets: rd(name + '.onsets'), contours: rd(name + '.contours') }
const an = analyse(a, fluxes(L, RATE, HOP))
const ref = buildTimeline(SONGS[name]()).notes.filter((x) => x.part === 0)
console.log('ref ', ref.slice(0, +n).map((x) => `${x.midi}@${x.t.toFixed(2)}-${(x.t + x.dur).toFixed(2)}`).join(' '))
console.log('got ', an.notes.slice(0, +n * 1.6).map((x) => `${x.midi}@${x.t.toFixed(2)}-${x.end.toFixed(2)}`).join(' '))
for (const r of ref.slice(3, 7)) { const k = Math.round((r.t + r.dur / 2) / a.dt); console.log(r.midi, [...Array(88).keys()].map((p) => [p + 21, notes[k * 88 + p], a.onsets[Math.round(r.t/a.dt) * 88 + p]]).filter((x) => x[1] > 0.15).map((x) => x[0] + ':' + x[1].toFixed(2) + '/' + x[2].toFixed(2)).join(' ')) }
