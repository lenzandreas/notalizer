/** One voice of one bar: replacing a stretch of time, rests, ties. The base the other edits stand on. */
import { evTicks, splitTicks } from '../duration'
import { midiOf } from '../pitch'
import { fullRest, iterVoice, measureLen, measureOffset, meterAt, note, rest, uid, voiceOf } from '../score'
import { putSlash } from '../slash'
import { PPQ, type Artic, type Dynamic, type Ev, type Loc, type Meter, type Note, type Score, type Tuplet } from '../types'

/** The finest notes that are written */
export const FINE = PPQ / 16

/** What to write into a slot. No notes = rest. */
export interface Content {
  notes: Note[]
  lyrics?: Ev['lyrics']
  artics?: Artic[]
  dyn?: Dynamic
  text?: string
  graces?: Ev['graces']
  beam?: Ev['beam']
}

/** Everything an event has besides its notes and its length */
export const signsOf = (c: Content) => Object.fromEntries((['lyrics', 'artics', 'dyn', 'text', 'graces', 'beam'] as const).filter((k) => c[k]).map((k) => [k, c[k]])) as Omit<Content, 'notes'>

export const contentOf = (e: Ev): Content => ({ notes: e.notes, ...signsOf(e) })

/** Notes that go on from the given ones; the string and the way of playing stay with the first */
export const freshNotes = (ns: Note[], tie?: boolean): Note[] => ns.map((n) => ({ ...note(n), ...(tie ?? n.tie ? { tie: true } : {}) }))

export function restsFor(start: number, len: number, meter: Meter, tup?: Tuplet): Ev[] {
  if (len <= 0) return []
  if (tup) return splitTicks(0, (len * tup.num) / tup.den, { beats: 4, unit: 4 }).map((d) => ({ ...rest(d), tuplet: tup }))
  return splitTicks(start, len, meter, { rest: true }).map(rest)
}

/** Drops runs of rests into canonical form: a bar without notes becomes one full-measure rest. */
export function tidyMeasure(s: Score, l: Loc, m: number) {
  const st = s.parts[l.part].measures[m].staves[l.staff]
  const v = st[l.voice]
  if (!v) return
  if (v.every((e) => !e.notes.length && !e.text && !e.dyn && !e.artics?.length)) {
    if (l.voice > 0) st[l.voice] = []
    else if (!(v.length === 1 && v[0].full)) st[0] = [{ ...fullRest(), id: v[0]?.id ?? uid() }]
    while (st.length > 1 && !st[st.length - 1].length) st.pop()
  }
}

/** Replaces [tick, tick+len) of one measure with the given events (whose lengths must sum to len). */
export function replaceSpan(s: Score, l: Loc, m: number, tick: number, len: number, evs: Ev[]) {
  // what is written must be seen
  const bar = s.parts[l.part].measures[m]
  if (bar.slash?.[l.staff] === 'beats' || (bar.slash?.[l.staff] && l.voice)) putSlash(bar, l.staff, undefined)
  const st = s.parts[l.part].measures[m].staves[l.staff]
  while (st.length <= l.voice) st.push([])
  const mLen = measureLen(s, m)
  const meter = meterAt(s, m)
  const off = measureOffset(s, m)
  const old = st[l.voice].length ? st[l.voice] : [fullRest()]
  const end = tick + len
  const before: Ev[] = []
  const after: Ev[] = []
  // Tuplet groups that are cut by the edges are dissolved, unless we stay inside one of them.
  const groups = new Map<string, [number, number]>()
  let t = 0
  for (const e of old) {
    const d = evTicks(e, mLen)
    if (e.tuplet) {
      const g = groups.get(e.tuplet.id)
      groups.set(e.tuplet.id, [g?.[0] ?? t, t + d])
    }
    t += d
  }
  const inside = [...groups].find(([, [a, b]]) => a <= tick && end <= b && evs.every((e) => e.tuplet))
  const keepTup = inside?.[0]
  let lead = 0 // rest to insert directly before the new events
  let leadStart = tick
  let trail = 0
  t = 0
  for (const e of old) {
    const d = evTicks(e, mLen)
    const a = t
    const b = t + d
    t = b
    const g = e.tuplet && e.tuplet.id !== keepTup ? groups.get(e.tuplet.id) : undefined
    const broken = g && g[0] < end && g[1] > tick && !(g[0] >= tick && g[1] <= end)
    if (b <= tick && !broken) before.push(e)
    else if (a >= end && !broken) after.push(e)
    else {
      if (a < tick) {
        const cut = Math.min(b, tick) - a
        const tup = keepTup && e.tuplet?.id === keepTup ? e.tuplet : undefined
        const ds = !broken && !tup && e.notes.length ? splitTicks(off + a, cut, meter) : undefined
        if (ds?.length) ds.forEach((dur, k) => before.push({ ...e, id: k ? uid() : e.id, full: undefined, dur, notes: k ? freshNotes(e.notes, k < ds.length - 1) : e.notes.map((n) => ({ ...n, tie: ds.length > 1 || undefined })), ...(k ? { lyrics: undefined, artics: undefined, dyn: undefined, text: undefined, graces: undefined, beam: undefined } : {}) }))
        else {
          leadStart = Math.min(leadStart, a)
          lead += cut
        }
      }
      if (b > end) trail += b - Math.max(a, end)
    }
  }
  const tup = inside && old.find((e) => e.tuplet?.id === keepTup)?.tuplet
  st[l.voice] = [...before, ...restsFor(off + leadStart, lead, meter, tup), ...evs, ...restsFor(off + end, trail, meter, tup), ...after]
  tidyMeasure(s, l, m)
}

/** The tuplet around a tick and its extent. */
export function tupletBox(s: Score, l: Loc, m: number, tick: number): { id: string; a: number; b: number } | undefined {
  const len = measureLen(s, m)
  let t = 0
  let box: { id: string; a: number; b: number } | undefined
  for (const e of voiceOf(s, l, m)) {
    const d = evTicks(e, len)
    if (box && box.id !== e.tuplet?.id) {
      if (box.a <= tick && tick < box.b) return box
      box = undefined
    }
    if (e.tuplet) box = { id: e.tuplet.id, a: box?.a ?? t, b: t + d }
    t += d
  }
  return box && box.a <= tick && tick < box.b ? box : undefined
}

/** Removes ties whose target disappeared, around a measure. */
export function cleanTies(s: Score, l: Loc, m: number) {
  let prev: Ev | undefined
  for (const { ev, pos } of iterVoice(s, l, Math.max(0, m - 2))) {
    if (prev) for (const n of prev.notes) if (n.tie && !ev.notes.some((x) => midiOf(x) === midiOf(n))) delete n.tie
    if (pos.m > m + 1) return
    prev = ev
  }
  prev?.notes.forEach((n) => delete n.tie)
}

/** The notes before a bar may have been tied into it. */
export function mendTies(s: Score, part: number, staff: number, m: number) {
  s.parts[part].measures[m - 1]?.staves[staff].forEach((_, voice) => cleanTies(s, { part, staff, voice }, m))
}

const copyNotes = (ns: Note[]): Note[] => ns.map((n) => ({ ...n, id: uid('n') }))

/** Copies with new ids; `ids` learns which copy belongs to which event. */
export const cloneEvents = (v: Ev[], ids?: Map<string, string>): Ev[] => {
  const tups = new Map<string, Tuplet>()
  return v.map((e) => {
    let tuplet = e.tuplet
    if (tuplet) {
      if (!tups.has(tuplet.id)) tups.set(tuplet.id, { ...tuplet, id: uid('t') })
      tuplet = tups.get(tuplet.id)
    }
    const id = uid()
    ids?.set(e.id, id)
    return { ...e, id, notes: copyNotes(e.notes), ...(tuplet && { tuplet }), ...(e.graces && { graces: e.graces.map((g) => ({ ...g, id: uid('g'), notes: copyNotes(g.notes) })) }) }
  })
}
