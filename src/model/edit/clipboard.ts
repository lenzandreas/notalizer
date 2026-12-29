/** Copy and paste */
import { durTicks, splitTicks } from '../duration'
import { findEvent, measureLen, meterAt, voiceOf } from '../score'
import type { ChordSym, Ev, Loc, Score } from '../types'
import { appendMeasures } from './bars'
import { reads, rewritten, rewrittenChord, type Reads } from './parts'
import { putChord } from './signs'
import { cleanTies, cloneEvents, contentOf, FINE, replaceSpan } from './voice'
import { writeAt } from './write'

export interface Clip {
  evs: { ev: Ev; ticks: number }[]
  chords: { c: ChordSym; at: number }[]
  /** The part it comes from */
  from: Reads
}

export function copyEvents(s: Score, ids: string[]): Clip | undefined {
  const fs = ids.map((i) => findEvent(s, i)).filter((x) => !!x)
  if (!fs.length) return
  const p0 = fs[0].pos
  const starts = new Map<number, number>()
  let acc = -p0.tick
  for (let m = p0.m; m <= fs[fs.length - 1].pos.m; m++) {
    starts.set(m, acc)
    acc += measureLen(s, m)
  }
  const end = starts.get(fs[fs.length - 1].pos.m)! + fs[fs.length - 1].pos.tick + fs[fs.length - 1].len
  const chords: Clip['chords'] = []
  for (const [m, base] of starts) for (const c of s.parts[p0.part].measures[m].chords) if (base + c.tick >= 0 && base + c.tick < end) chords.push({ c: { ...c }, at: base + c.tick })
  return { evs: fs.map((f) => ({ ev: JSON.parse(JSON.stringify(f.ev)) as Ev, ticks: f.len })), chords, from: reads(s.parts[p0.part]) }
}

/** Pastes at an event; returns the ids of the first and last pasted event. */
export function pasteClip(s: Score, evId: string, clip: Clip): [string, string] | undefined {
  const f = findEvent(s, evId)
  if (!f) return
  const l: Loc = { part: f.pos.part, staff: f.pos.staff, voice: f.pos.voice }
  const [first, last] = pasteAt(s, l, f.pos.m, f.pos.tick, clip)
  // full-measure rests may have replaced the ids
  const a = findEvent(s, first) ? first : (voiceOf(s, l, f.pos.m)[0]?.id ?? evId)
  return [a, findEvent(s, last) ? last : a]
}

/** Writes a clip from a position on; `ids` learns which new event stands for which copied one. */
export function pasteAt(s: Score, l: Loc, m: number, tick: number, clip: Clip, ids?: Map<string, string>): [string, string] {
  let first = ''
  let last = ''
  const at0 = { m, tick }
  // tuplets are pasted as a block so they are never cut
  const groups: { evs: Ev[]; ticks: number; old: string[] }[] = []
  cloneEvents(rewritten(clip.evs.map((x) => x.ev), clip.from, s.parts[l.part])).forEach((ev, i) => {
    const g = groups[groups.length - 1]
    ids?.set(clip.evs[i].ev.id, ev.id)
    if (ev.tuplet && g?.evs[0].tuplet?.id === ev.tuplet.id) {
      g.evs.push(ev)
      g.ticks += clip.evs[i].ticks
      g.old.push(clip.evs[i].ev.id)
    } else groups.push({ evs: [ev], ticks: clip.evs[i].ticks, old: [clip.evs[i].ev.id] })
  })
  // a part of a tuplet that would leave the grid becomes plain notes
  const plain = groups.flatMap((g) => (g.evs[0].tuplet && g.ticks % FINE ? g.evs.map(({ tuplet: _, ...e }, i) => ({ evs: [e as Ev], ticks: durTicks(e.dur), old: [g.old[i]] })) : [g]))
  for (const g of plain) {
    if (m >= s.measures.length) appendMeasures(s, 1)
    const e = g.evs[0]
    if (e.tuplet) {
      if (tick + g.ticks > measureLen(s, m)) {
        m++
        tick = 0
        if (m >= s.measures.length) appendMeasures(s, 1)
      }
      replaceSpan(s, l, m, tick, g.ticks, g.evs)
      first ||= e.id
      last = g.evs[g.evs.length - 1].id
      tick += g.ticks
    } else {
      const durs = e.full ? splitTicks(0, g.ticks, meterAt(s, m), { rest: true }) : [e.dur]
      for (const d of durs) {
        const r = writeAt(s, l, m, tick, d, { ...contentOf(e), notes: e.notes })
        ids?.set(g.old[0], r.id)
        first ||= r.id
        last = r.id
        m = r.m
        tick = r.tick
      }
    }
    if (m < s.measures.length && tick >= measureLen(s, m)) {
      m++
      tick = 0
    }
  }
  for (const x of clip.chords) {
    const { at } = x
    const c = rewrittenChord(x.c, clip.from, s.parts[l.part])
    let mm = at0.m
    let t = at0.tick + at
    while (mm < s.measures.length && t >= measureLen(s, mm)) t -= measureLen(s, mm++)
    if (mm < s.measures.length) putChord(s, l.part, mm, t, { root: c.root, kind: c.kind, bass: c.bass, voicing: c.voicing })
  }
  cleanTies(s, l, at0.m)
  return [first, last]
}
