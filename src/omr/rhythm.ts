/** Arranges the notes of one bar in voices that add up. */
import { durTicks, exactDur, splitTicks } from '../model/duration'
import { PPQ, type Base, type Dynamic, type Grace, type Meter, type Tuplet } from '../model/types'
import { uid } from '../model/score'
import type { Segment } from './page'

export interface Written {
  /** Left edge, centre of the head, right edge */
  x: number
  xc: number
  x1: number
  base: Base
  dots: number
  tup?: Tuplet
  beam?: Segment
  heads: unknown[]
  y: number
  up?: boolean
  dyn?: Dynamic
  graces?: Grace[]
  /** Position in the bar, once known */
  at?: number
}
export interface Placed {
  base: Base
  dots: number
  tup?: Tuplet
  full?: boolean
  g?: Written
}
const ticks = (w: { base: Base; dots: number; tup?: Tuplet }) => (durTicks(w) * (w.tup?.den ?? 1)) / (w.tup?.num ?? 1)
const sum = (l: Written[]) => l.reduce((a, w) => a + ticks(w), 0)

type Voiced = { voices: Placed[][]; ok: boolean; used: number; want: number }
/**
 * Sorts notes into voices by time: music leaves no gaps, so each new column of notes begins when the first voice has
 * ended. This also works when the stems of two voices point the same way. Nothing is returned if it does not come out.
 */
function sweep(groups: Written[], len: number): Voiced | undefined {
  const list = groups.filter((g) => !(g.base === 1 && !g.heads.length && groups.length > 1)).sort((a, b) => a.xc - b.xc)
  const widths = list.filter((g) => g.heads.length).map((g) => g.x1 - g.x).sort((a, b) => a - b)
  const width = Math.max(3, widths[widths.length >> 1] ?? 3)
  const columns: Written[][] = []
  for (const g of list) {
    const c = columns[columns.length - 1]
    // heads that would touch are printed side by side
    if (c && (g.xc - c[0].xc < width * 0.75 || (g.x - Math.max(...c.map((q) => q.x1)) < width * 0.12 && c.some((q) => q.heads.length && g.heads.length && Math.abs(q.y - g.y) < width * 0.6 && q.beam !== g.beam)))) c.push(g)
    else columns.push([g])
  }
  interface Voice {
    list: Written[]
    end: number
    up?: boolean
    y: number
  }
  const voices: Voice[] = []
  let t = 0
  for (const [i, c] of columns.entries()) {
    if (i) {
      const next = Math.min(...voices.map((v) => v.end).filter((e) => e > t + 1))
      if (!Number.isFinite(next)) return
      t = next
    }
    const free = voices.filter((v) => Math.abs(v.end - t) < 2)
    if (i && c.length > free.length + voices.filter((v) => v.end < t - 1).length) return
    const open = i ? [...free, ...voices.filter((v) => v.end < t - 1)] : []
    c.sort((a, b) => a.y - b.y)
    for (const g of c) {
      const cost = (v: Voice) => (g.beam && v.list.at(-1)!.beam === g.beam ? -100 : 0) + (g.up !== undefined && v.up !== undefined && g.up !== v.up ? 20 : 0) + Math.abs(v.y - g.y) / width + (free.includes(v) ? 0 : 50)
      let v = open.sort((a, b) => cost(a) - cost(b))[0]
      if (v) open.splice(open.indexOf(v), 1)
      else voices.push((v = { list: [], end: 0, y: g.y }))
      g.at = t
      v.list.push(g)
      v.end = t + ticks(g)
      if (g.heads.length) [v.up, v.y] = [g.up, g.y]
    }
    if (voices.length > 4) return
  }
  const end = Math.max(...voices.map((v) => v.end))
  const mean = (v: Voice) => v.list.reduce((a, g) => a + g.y, 0) / v.list.length
  voices.sort((a, b) => mean(a) - mean(b))
  const fits = Math.abs(end - len) < 2
  return { voices: voices.map((v) => lay(v.list, Math.max(len, 1), true)), ok: fits, used: Math.min(end, len), want: end }
}
/** `want` is the length that the values add up to; `ref` are notes of other staves whose positions are known. */
export function makeMeasureVoice(groups: Written[], len: number, ref: Written[] = []): Voiced {
  const first = simpleVoices(groups, len, ref)
  if (first.ok || groups.filter((g) => g.heads.length).length < 2) return first
  const at = groups.map((g) => g.at)
  const second = sweep(groups, len)
  if (second?.ok) return second
  groups.forEach((g, i) => (g.at = at[i]))
  return first
}
function simpleVoices(groups: Written[], len: number, ref: Written[]): Voiced {
  const notes = groups.filter((g) => g.heads.length)
  if (!notes.length) {
    groups.forEach((g) => (g.at = 0))
    return { voices: [[{ base: 1, dots: 0, full: true }]], ok: true, used: 0, want: 0 }
  }
  // a triplet of which a note is missing or misread cannot be written
  for (const id of new Set(groups.flatMap((g) => g.tup?.id ?? []))) {
    const own = groups.filter((g) => g.tup?.id === id)
    if (own.reduce((a, g) => a + durTicks(g), 0) % (own[0].tup!.num * Math.min(...own.map((g) => durTicks({ base: g.base, dots: 0 }))))) own.forEach((g) => (g.tup = undefined))
  }
  // the usual one: chords with notes side by side are wider
  const widths = notes.map((g) => g.x1 - g.x).sort((a, b) => a - b)
  const width = Math.max(3, widths[widths.length >> 1])
  // notes at the same place, or whose stems point both ways, belong to two voices
  // (heads that would touch are moved aside)
  const same = (g: Written, q: Written) => Math.abs(g.xc - q.xc) < width * 0.75
  const touch = (g: Written, q: Written) => same(g, q) || (!!g.heads.length && !!q.heads.length && (g.up !== q.up || g.up === undefined) && Math.max(g.x, q.x) - Math.min(g.x1, q.x1) < width * 0.3 && Math.abs(g.y - q.y) < width * 0.6)
  const pairs = (f: typeof same) => groups.some((g, i) => groups.some((q, j) => j > i && f(g, q)))
  let clash = pairs(same)
  const together = clash || sum(groups) > len ? touch : same
  if (!clash) {
    const one = groups.filter((g) => !(g.base === 1 && !g.heads.length && groups.length > 1))
    fitTuplets(one, len)
    const total = sum(one)
    if (total <= len + 1) {
      const short = total < len - 1 && ref.length > 0
      if (short) align(one, ref, same, len, true)
      return { voices: [lay(one, len, short)], ok: Math.abs(total - len) < 2, used: total, want: total }
    }
    clash = pairs(touch)
  }
  const mid = notes.reduce((a, g) => a + g.y, 0) / notes.length
  const upper: Written[] = []
  const lower: Written[] = []
  for (const g of groups) {
    const twin = groups.find((q) => q !== g && together(g, q))
    // both stems may point the same way
    const telling = g.heads.length && g.up !== undefined && !(twin?.heads.length && twin.up === g.up && same(g, twin))
    const top = telling ? g.up : twin ? g.y < twin.y || (g.y === twin.y && groups.indexOf(g) < groups.indexOf(twin)) : (g.up ?? g.y < mid)
    ;(top ? upper : lower).push(g)
  }
  if (!clash) {
    // too long for one voice although nothing overlaps: cut at the bar line
    const total = sum(groups)
    return { voices: [lay(groups, len, false)], ok: false, used: Math.min(total, len), want: total }
  }
  for (const v of [upper, lower]) fitTuplets(v, len)
  // the voice that fills the bar gives the time scale for the other one
  const [a, b] = sum(upper) >= sum(lower) ? [upper, lower] : [lower, upper]
  const late = sum(a) < len - 1 && ref.length > 0
  if (late) align(a, ref, same, len, true)
  const va = lay(a, len, late)
  align(b, [...a, ...ref], together, len)
  const vb = lay(b, len, true)
  const voices = a === upper ? [va, vb] : [vb, va]
  // the first voice must be complete
  if (!upper.length) return { voices: [va], ok: false, used: sum(a), want: sum(a) }
  return { voices, ok: Math.abs(sum(a) - len) < 2 && sum(b) <= len + 1, used: Math.max(sum(a), sum(b)), want: Math.max(sum(a), sum(b)) }
}
const METERS: Meter[] = [[4, 4], [3, 4], [2, 4], [6, 8], [3, 8], [12, 8], [9, 8]].map(([beats, unit]) => ({ beats, unit }))
/** The metre in which most bars add up, for pages from the middle of a piece that do not tell it */
export function likelyMeter(bars: Written[][]): Meter | undefined {
  const played = bars.filter((g) => g.filter((q) => q.heads.length).length > 1)
  const fits = METERS.map((meter) => {
    const len = (PPQ * 4 * meter.beats) / meter.unit
    const n = played.reduce((a, g) => {
      const copy = g.map((q) => ({ ...q }))
      const { ok } = makeMeasureVoice(copy, len)
      // triplets that nobody has marked speak against it
      return a + (!ok ? 0 : copy.some((q, i) => q.tup && !g[i].tup) ? 0.4 : 1)
    }, 0)
    return { meter, n }
  })
  const best = fits.reduce((a, b) => (b.n > a.n ? b : a))
  if (played.length < 4 || best.n < played.length * 0.25 || best.n < fits[0].n * 1.3) return
  if (best.meter.beats !== 3 || best.meter.unit !== 4) return best.meter
  // three quarters or twice three eighths: where notes and beams begin tells
  let halves = 0
  for (const g of played) {
    const copy = g.map((q) => ({ ...q }))
    if (!makeMeasureVoice(copy, 3 * PPQ).ok) continue
    const on = (x: number) => copy.some((q, i) => q.at === x * PPQ && (!q.beam || copy[i - 1]?.beam !== q.beam))
    halves += +on(1.5) - (+on(1) + +on(2)) / 2
  }
  return halves > 0 ? { beats: 6, unit: 8 } : best.meter
}
/** Triplets are often printed without a number after the first ones: three, six or more equal notes under one beam, or three with flags. */
function fitTuplets(list: Written[], len: number) {
  const beams = list.filter((g, k) => g.beam && list[k - 1]?.beam !== g.beam).map((g) => list.filter((q) => q.beam === g.beam))
  const flagged = (g?: Written) => g && !g.beam && g.heads.length && g.base >= 8
  const same = (a?: Written, b?: Written) => a && b && flagged(a) && flagged(b) && a.base === b.base
  const alone = list.flatMap((g, k) => (same(g, list[k + 1]) && same(g, list[k + 2]) && !same(g, list[k - 1]) && !same(g, list[k + 3]) ? [list.slice(k, k + 3)] : []))
  const made: Written[] = []
  for (const own of [...beams, ...alone]) {
    if (sum(list) <= len + 1) break
    if (own.length % 3 || own.some((q) => q.tup || q.dots || q.base !== own[0].base)) continue
    for (let i = 0; i < own.length; i += 3) {
      const tup: Tuplet = { id: uid('t'), num: 3, den: 2 }
      for (const q of own.slice(i, i + 3)) q.tup = tup
    }
    made.push(...own)
  }
  // it was something else
  if (Math.abs(sum(list) - len) > 1) for (const q of made) q.tup = undefined
}
/** Where a place between known positions lies, in sixteenths */
function between(ref: Written[], x: number, len: number): number | undefined {
  const pts = ref.filter((r) => r.at !== undefined).sort((p, q) => p.xc - q.xc)
  const i = pts.findIndex((p) => p.xc > x)
  if (i <= 0) return
  const [p, q] = [pts[i - 1], pts[i]]
  if (q.at! <= p.at!) return
  const grid = PPQ / 4
  return Math.min(len, Math.round((p.at! + ((x - p.xc) / (q.xc - p.xc)) * (q.at! - p.at!)) / grid) * grid)
}
/** Gives the notes of a second voice positions taken from the first. */
function align(list: Written[], ref: Written[], together: (a: Written, b: Written) => boolean, len: number, hidden = false) {
  let t = 0
  list.forEach((g, i) => {
    const same = ref.find((r) => r.at !== undefined && together(r, g))
    const rest = sum(list.slice(i))
    // only move forward, and only as far as the remaining notes allow
    // what is missing are rests that were left out
    const want = same?.at ?? (hidden ? between(ref, g.xc, len) : undefined)
    if (want !== undefined && want > t + (same ? 0 : PPQ / 8) && want + rest <= len) t = want
    g.at = t
    t += ticks(g)
  })
}
function lay(list: Written[], len: number, placed: boolean): Placed[] {
  const out: Placed[] = []
  let t = 0
  /** What is finer than a 64th cannot be written */
  const rests = (to: number) => {
    for (const d of splitTicks(t, to - t, { beats: 4, unit: 4 }, { rest: true })) {
      out.push({ base: d.base, dots: d.dots })
      t += durTicks(d)
    }
  }
  for (const g of list) {
    // a triplet is written in one piece or not at all
    const own = list.filter((q) => g.tup && q.tup?.id === g.tup.id)
    const whole = Math.round(sum(own)) % (PPQ / 16) === 0 && list.indexOf(own[own.length - 1]) - list.indexOf(own[0]) === own.length - 1
    const tup = whole ? g.tup : undefined
    const inside = tup && out.at(-1)?.tup?.id === tup.id
    if (tup && !inside && t + sum(own) > len + 1) break
    if (placed && !inside && g.at !== undefined && g.at > t) rests(g.at)
    const d = ticks({ ...g, tup })
    if (t + d > len + 1) {
      const fit = exactDur(len - t)
      if (t < len && fit && !tup) {
        g.at = t
        out.push({ base: fit.base, dots: fit.dots, g })
        t = len
      }
      break
    }
    g.at = t
    out.push({ base: g.base, dots: g.dots, tup, g })
    t += d
  }
  t = Math.round(t)
  if (t < len) rests(len)
  return out
}
