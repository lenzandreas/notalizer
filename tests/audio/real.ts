/**
 * Scores the transcription of real recordings. Usage: tsx real.ts <cache> <refs> [filter] [clues: v, b, vb] [-v]
 * <refs>/<name>.json holds { notes: [start, end, midi, quarter?][], beats?: [time, isDownbeat][], chords?: [from, to, label][] }.
 */
import fs from 'node:fs'
import { fluxes } from '../../src/transcribe/dsp'
import { HOP, RATE, type Activations } from '../../src/transcribe/pitchmodel'
import { syllables } from '../../src/transcribe/syllables'
import net from '../../src/transcribe/syllables.json'
import { analyse, toRaw, type Clues } from '../../src/transcribe/transcribe'
import { chordPcs } from '../../src/model/chords'
import { PPQ } from '../../src/model/types'

export interface Truth {
  notes: [number, number, number, number?][]
  notes2?: [number, number, number][]
  beats?: [number, boolean][]
  chords?: [number, number, string][]
}
export const rd = (p: string) => {
  const b = fs.readFileSync(p)
  return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength))
}
export function acts(path: string): Activations {
  const notes = rd(path + '.notes')
  return { T: notes.length / 88, dt: HOP / RATE, notes, onsets: rd(path + '.onsets'), contours: rd(path + '.contours') }
}
type N = { t: number; midi: number }
/** Pairs of matching notes; both lists in time order. */
export function match(ref: N[], est: N[], tol = 0.1, cents = 0.5): [number, number][] {
  const used = new Set<number>()
  const out: [number, number][] = []
  ref.forEach((r, i) => {
    let b = -1
    est.forEach((e, k) => {
      if (used.has(k) || Math.abs(e.t - r.t) > tol || Math.abs(e.midi - r.midi) > cents) return
      if (b < 0 || Math.abs(e.t - r.t) < Math.abs(est[b].t - r.t)) b = k
    })
    if (b < 0) return
    used.add(b)
    out.push([i, b])
  })
  return out
}
export const fOf = (hit: number, a: number, b: number) => (2 * hit) / (a + b || 1)
export function octaves(ref: N[], est: N[], tol?: number) {
  return [0, -12, 12].map((o) => ({ o, m: match(ref, est.map((e) => ({ t: e.t, midi: e.midi + o })), tol) })).sort((a, b) => b.m.length - a.m.length)[0]
}
const PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }
/** Share of the written positions that agree, up to one common shift; the beat may be counted twice or half as fast */
export function placed(pairs: { ref: number; est: number }[]) {
  let best = 0
  for (const k of [1, 2, 0.5]) {
    const c = new Map<number, number>()
    for (const p of pairs) {
      const d = Math.round((p.ref * k - p.est) * 12) / 12
      c.set(d, (c.get(d) ?? 0) + 1)
    }
    best = Math.max(best, ...c.values())
  }
  return best
}
/** Results of the further networks: v = voice, b = beats */
export function clues(cache: string, name: string, which: string): Clues {
  const c: Clues = {}
  if (which.includes('b')) {
    const p = rd(`${cache}/${name}.pulse`)
    c.pulse = { dt: 0.02, beat: p.subarray(0, p.length / 2), down: p.subarray(p.length / 2) }
  }
  if (which.includes('v')) {
    const f = rd(`${cache}/${name}.curve`)
    const T = f.length / 3
    const curve = { dt: 0.016, pitch: f.slice(0, T), sure: f.slice(T, 2 * T), level: f.slice(2 * T) }
    const attack = syllables(rd(`${cache}/${name}.16k`), curve, net)
    c.voice = { curve, attack, act: acts(`${cache}/${name}.v`), flux: fluxes(rd(`${cache}/${name}.v.audio`), RATE, HOP).all }
  }
  return c
}
if (process.argv[1]?.endsWith('real.ts')) {
  const [cache, refs, filter = ''] = process.argv.slice(2)
  const verbose = process.argv.includes('-v')
  const sum: Record<string, number[]> = {}
  for (const f of fs.readdirSync(refs).filter((x) => x.endsWith('.json') && new RegExp(filter).test(x)).sort()) {
    const name = f.slice(0, -5)
    if (!fs.existsSync(`${cache}/${name}.contours`)) continue
    const truth: Truth = JSON.parse(fs.readFileSync(`${refs}/${f}`, 'utf8'))
    const a = acts(`${cache}/${name}`)
    const flux = fluxes(rd(`${cache}/${name}.audio`), RATE, HOP)
    const an = analyse(a, flux, {}, clues(cache, name, process.argv[5] ?? ''))
    const ref = truth.notes.map(([t, , midi]) => ({ t, midi }))
    const { o, m } = octaves(ref, an.notes)
    const r: Record<string, number> = { note: fOf(m.length, ref.length, an.notes.length), P: m.length / (an.notes.length || 1), R: m.length / ref.length }
    // starts alone, whatever the pitch
    r.start = fOf(match(ref.map((x) => ({ t: x.t, midi: 0 })), an.notes.map((x) => ({ t: x.t, midi: 0 }))).length, ref.length, an.notes.length)
    if (truth.beats) {
      const bt = truth.beats.map((b) => b[0])
      const F = (x: number[], y: number[]) => fOf(match(x.map((t) => ({ t, midi: 0 })), y.map((t) => ({ t, midi: 0 })), 0.07).length, x.length, y.length)
      const end = bt.at(-1)! + 0.3
      const est = an.beats.times.filter((t) => t > bt[0] - 0.3 && t < end)
      r.beat = F(bt, est)
      r.bar = F(truth.beats.filter((b) => b[1]).map((b) => b[0]), an.beats.times.filter((t, i) => (i - an.bar.phase) % an.bar.beats === 0 && t > bt[0] - 0.3 && t < end))
      try {
        const raw = toRaw(an, {}).tracks[0].notes
        r.place = fOf(placed(m.map(([i, k]) => ({ ref: truth.notes[i][3]!, est: raw[k].start / PPQ }))), ref.length, an.notes.length)
      } catch {
        r.place = 0
      }
    }
    if (truth.chords?.length) {
      let ok = 0
      let all = 0
      for (let t = 0; t < 60; t += 0.1) {
        const c = truth.chords.find((x) => x[0] <= t && t < x[1])
        const q = c && /^([A-G])([b#]*)(?::([a-z0-9]+))?/.exec(c[2])
        if (!q || c![2] === 'N') continue
        const root = (PC[q[1]] + [...q[2]].reduce((s, y) => s + (y === '#' ? 1 : -1), 0) + 12) % 12
        const minor = /^(min|dim|hdim)/.test(q[3] ?? '')
        const e = an.chords.find((x) => an.beats.times[x.from] <= t && t < an.beats.times[x.to])
        const p = e && chordPcs(e)
        all++
        if (p && p[0] % 12 === root && p.map((v) => (v - p[0] + 12) % 12).includes(3) === minor) ok++
      }
      if (all) r.chord = ok / all
    }
    for (const [k, v] of Object.entries(r)) (sum[k] ??= []).push(v)
    if (verbose) console.log(name, Object.entries(r).map(([k, v]) => `${k} ${v.toFixed(2)}`).join('  '), `n ${an.notes.length}/${ref.length} oct ${o} bpm ${an.beats.bpm.toFixed(0)}`)
  }
  console.log('mean', Object.entries(sum).map(([k, v]) => `${k} ${(v.reduce((x, y) => x + y, 0) / v.length).toFixed(3)}`).join('  '), `(${sum.note?.length})`)
}
