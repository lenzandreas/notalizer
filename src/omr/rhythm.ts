/** Arranges the notes of one bar in voices that add up. */
import { durTicks, exactDur, splitTicks } from '../model/duration'
import type { Base, Dynamic, Grace, Tuplet } from '../model/types'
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

export function makeMeasureVoice(groups: Written[], len: number): { voices: Placed[][]; ok: boolean; used: number } {
  const notes = groups.filter((g) => g.heads.length)
  if (!notes.length) {
    groups.forEach((g) => (g.at = 0))
    return { voices: [[{ base: 1, dots: 0, full: true }]], ok: true, used: 0 }
  }
  // a triplet of which a note is missing or misread cannot be written
  for (const id of new Set(groups.flatMap((g) => g.tup?.id ?? []))) {
    const own = groups.filter((g) => g.tup?.id === id)
    if (own.reduce((a, g) => a + durTicks(g), 0) % (own[0].tup!.num * Math.min(...own.map((g) => durTicks({ base: g.base, dots: 0 }))))) own.forEach((g) => (g.tup = undefined))
  }
  const width = Math.max(3, ...notes.map((g) => g.x1 - g.x))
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
    if (total <= len + 1) return { voices: [lay(one, len, false)], ok: Math.abs(total - len) < 2, used: total }
    clash = pairs(touch)
  }
  const mid = notes.reduce((a, g) => a + g.y, 0) / notes.length
  const upper: Written[] = []
  const lower: Written[] = []
  for (const g of groups) {
    const twin = groups.find((q) => q !== g && together(g, q))
    const top = g.heads.length && g.up !== undefined ? g.up : twin ? g.y < twin.y || (g.y === twin.y && groups.indexOf(g) < groups.indexOf(twin)) : g.y < mid
    ;(top ? upper : lower).push(g)
  }
  if (!clash) {
    // too long for one voice although nothing overlaps: cut at the bar line
    const total = sum(groups)
    return { voices: [lay(groups, len, false)], ok: false, used: Math.min(total, len) }
  }
  for (const v of [upper, lower]) fitTuplets(v, len)
  // the voice that fills the bar gives the time scale for the other one
  const [a, b] = sum(upper) >= sum(lower) ? [upper, lower] : [lower, upper]
  const va = lay(a, len, false)
  align(b, a, together, len)
  const vb = lay(b, len, true)
  const voices = a === upper ? [va, vb] : [vb, va]
  // the first voice must be complete
  if (!upper.length) return { voices: [va], ok: false, used: sum(a) }
  return { voices, ok: Math.abs(sum(a) - len) < 2 && sum(b) <= len + 1, used: Math.max(sum(a), sum(b)) }
}
/** Triplets are often printed without a number after the first ones. */
function fitTuplets(list: Written[], len: number) {
  const seen = new Set<Written>()
  while (sum(list) > len) {
    const i = list.findIndex((g, k) => {
      const three = list.slice(k, k + 3)
      return !seen.has(g) && three.length === 3 && three.every((q) => q.beam && !q.tup && q.base === g.base && !q.dots) && list[k - 1]?.beam !== g.beam && list[k + 3]?.beam !== g.beam && three.every((q) => q.beam === g.beam)
    })
    if (i < 0) return
    seen.add(list[i])
    const tup: Tuplet = { id: `t${Math.random().toString(36).slice(2, 9)}`, num: 3, den: 2 }
    for (const q of list.slice(i, i + 3)) q.tup = tup
  }
}
/** Gives the notes of a second voice positions taken from the first. */
function align(list: Written[], ref: Written[], together: (a: Written, b: Written) => boolean, len: number) {
  let t = 0
  list.forEach((g, i) => {
    const same = ref.find((r) => r.at !== undefined && together(r, g))
    const rest = sum(list.slice(i))
    // only move forward, and only as far as the remaining notes allow
    if (same && same.at! > t && same.at! + rest <= len) t = same.at!
    g.at = t
    t += ticks(g)
  })
}
function lay(list: Written[], len: number, placed: boolean): Placed[] {
  const out: Placed[] = []
  let t = 0
  const rests = (a: number, b: number) => {
    for (const d of splitTicks(a, b - a, { beats: 4, unit: 4 }, { rest: true })) out.push({ base: d.base, dots: d.dots })
  }
  for (const g of list) {
    const inside = g.tup && out.at(-1)?.tup?.id === g.tup.id
    // a triplet is written whole or not at all
    if (g.tup && !inside && t + sum(list.filter((q) => q.tup?.id === g.tup!.id)) > len + 1) break
    const at = placed && !inside ? (g.at ?? t) : t
    if (at > t) rests(t, at)
    t = Math.max(t, at)
    const d = ticks(g)
    if (t + d > len + 1) {
      const fit = exactDur(len - t)
      if (t < len && fit && !g.tup) {
        g.at = t
        out.push({ base: fit.base, dots: fit.dots, g })
        t = len
      }
      break
    }
    g.at = t
    out.push({ base: g.base, dots: g.dots, tup: g.tup, g })
    t += d
  }
  t = Math.round(t)
  if (t < len) rests(t, len)
  return out
}
