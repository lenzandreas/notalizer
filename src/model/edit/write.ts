/** Writing and clearing notes, their lengths, tuplets */
import { durTicks, evTicks, exactDur, splitTicks } from '../duration'
import { diaOf, midiOf } from '../pitch'
import { findEvent, findEvents, graceNote, measureLen, measureOffset, meterAt, note, uid, type Pos } from '../score'
import { PPQ, type Dur, type Ev, type Loc, type Pitch, type Score, type Tuplet } from '../types'
import { appendMeasures } from './bars'
import { cleanTies, contentOf, FINE, freshNotes, replaceSpan, restsFor, signsOf, tidyMeasure, tupletBox, type Content } from './voice'

/**
 * Writes content at a position, overwriting what is there. Notes that do not fit are split at the
 * barline and tied; measures are appended when the end is reached. Returns the id of the first event
 * and the position after it.
 */
export function writeAt(s: Score, l: Loc, m: number, tick: number, dur: Dur, c: Content, tup?: Tuplet, keepId?: string): { id: string; m: number; tick: number } {
  const box = m < s.measures.length ? tupletBox(s, l, m, tick) : undefined
  if (tup) {
    // stay inside the tuplet: shorten what would stick out
    const room = box?.id === tup.id ? box.b - tick : 0
    const fits = (durTicks(dur) * tup.den) / tup.num <= room
    if (!room) tup = undefined
    else if (!fits) dur = splitTicks(0, (room * tup.num) / tup.den, { beats: 4, unit: 4 })[0]
  }
  if (!tup && box && tick % FINE) tick = box.a // replaces the tuplet from its start
  let left = tup ? (durTicks(dur) * tup.den) / tup.num : durTicks(dur)
  let id = ''
  let first = true
  const made: Ev[] = []
  while (left > 0) {
    if (m >= s.measures.length) appendMeasures(s, 1)
    const mLen = measureLen(s, m)
    const seg = Math.min(left, mLen - tick)
    const whole = first && seg === left
    const ds: Dur[] = whole ? [dur] : tup ? [dur] : splitTicks(measureOffset(s, m) + tick, seg, meterAt(s, m))
    if (tup && !whole) break // tuplets never cross barlines
    const evs = ds.map((d): Ev => {
      const ev: Ev = { id: first && keepId ? keepId : uid(), dur: d, notes: first ? c.notes.map((n) => ({ ...n })) : freshNotes(c.notes), ...(tup ? { tuplet: tup } : {}) }
      if (first) {
        Object.assign(ev, signsOf(c))
        id = ev.id
      }
      first = false
      made.push(ev)
      return ev
    })
    replaceSpan(s, l, m, tick, seg, evs)
    left -= seg
    tick += seg
    if (tick >= mLen) {
      m++
      tick = 0
    }
  }
  // tie the pieces together (look them up again: drafts may have copied them)
  for (let k = 0; k < made.length - 1; k++) {
    const e = findEvent(s, made[k].id)?.ev
    e?.notes.forEach((n) => (n.tie = true))
  }
  cleanTies(s, l, m)
  return { id, m, tick }
}

export function setDuration(s: Score, id: string, dur: Dur, was?: Pos): string {
  const f = findEvent(s, id, was)
  if (!f) return id
  const { ev, pos } = f
  const c = contentOf(ev)
  const r = writeAt(s, pos, pos.m, pos.tick, dur, { ...c, notes: c.notes.map((n) => ({ ...n })) }, ev.tuplet, ev.id)
  return r.id
}

/** Gives many events a new length each; those without one stay. */
export function setDurations(s: Score, ids: string[], durOf: (e: Ev) => Dur | undefined) {
  // from the back, so that lengthening one note does not swallow the next change, and those before stay where they were
  for (const was of findEvents(s, ids).reverse()) {
    const { id } = was.ev
    const f = findEvent(s, id, was.pos)
    const dur = f && durOf(f.ev)
    if (dur) setDuration(s, id, dur, was.pos)
  }
}

/** Turns notes into rests. */
export function clearEvents(s: Score, ids: string[]) {
  const touched = new Map<string, Pos>()
  for (const f of findEvents(s, ids)) {
    f.ev.notes = []
    delete f.ev.lyrics
    delete f.ev.artics
    delete f.ev.dyn
    delete f.ev.text
    delete f.ev.graces
    delete f.ev.beam
    touched.set(`${f.pos.part}.${f.pos.staff}.${f.pos.voice}.${f.pos.m}`, f.pos)
  }
  for (const p of touched.values()) {
    // merge the resulting rests outside tuplets
    const st = s.parts[p.part].measures[p.m].staves[p.staff]
    const v = st[p.voice]
    const len = measureLen(s, p.m)
    const out: Ev[] = []
    let t = 0
    let run = 0
    let runStart = 0
    let runIds: string[] = []
    const flush = () => {
      if (run) restsFor(measureOffset(s, p.m) + runStart, run, meterAt(s, p.m)).forEach((r, k) => out.push({ ...r, id: runIds[k] ?? r.id }))
      run = 0
      runIds = []
    }
    // a tuplet that contains only rests dissolves
    const alive = new Set(v.filter((e) => e.tuplet && e.notes.length).map((e) => e.tuplet!.id))
    for (const e of v) {
      const d = evTicks(e, len)
      if (!e.notes.length && !e.full && !e.text && !e.dyn && (!e.tuplet || !alive.has(e.tuplet.id))) {
        if (!run) runStart = t
        run += d
        runIds.push(e.id)
      } else {
        flush()
        out.push(e)
      }
      t += d
    }
    flush()
    st[p.voice] = out
    tidyMeasure(s, p, p.m)
    cleanTies(s, p, p.m)
  }
}

export function removeNote(s: Score, noteId: string) {
  const f = findEvent(s, noteId)
  if (!f) return
  if (graceNote(f.ev, noteId)) {
    const left = f.ev.graces!.map((g) => ({ ...g, notes: g.notes.filter((n) => n.id !== noteId) })).filter((g) => g.notes.length)
    if (left.length) f.ev.graces = left
    else delete f.ev.graces
  } else if (f.ev.notes.length <= 1) clearEvents(s, [f.ev.id])
  else f.ev.notes = f.ev.notes.filter((n) => n.id !== noteId)
}

export function addNote(s: Score, evId: string, p: Pitch): string | undefined {
  const f = findEvent(s, evId)
  if (!f) return
  const same = f.ev.notes.find((n) => diaOf(n) === diaOf(p))
  if (same) return same.id
  const n = note({ ...p, spoken: f.ev.notes.some((x) => x.spoken) || undefined })
  if (f.ev.full) {
    writeAt(s, f.pos, f.pos.m, 0, exactDur(f.len) ?? { base: 4, dots: 0 }, { notes: [n] }, undefined, f.ev.id)
  } else f.ev.notes = [...f.ev.notes, n].sort((a, b) => midiOf(a) - midiOf(b))
  return n.id
}

/** Replaces the time of one event by a tuplet holding the same total length. */
export function makeTuplet(s: Score, id: string, num: number): string | undefined {
  const f = findEvent(s, id)
  if (!f || f.ev.tuplet) return
  const len = f.ev.full ? unitBeat(s, f.pos.m) : f.len
  const den = num === 2 || num === 4 ? 3 : num > 8 ? 8 : num > 4 ? 4 : 2
  const unit = exactDur(len / den)
  if (!unit || unit.base > 32 || (unit.dots && den !== 3)) return
  const tup: Tuplet = { id: uid('t'), num, den }
  const evs: Ev[] = Array.from({ length: num }, (_, k) => ({ id: k ? uid() : f.ev.id, dur: unit, notes: k ? [] : f.ev.notes.map((n) => ({ ...n, tie: undefined })), ...(!k && signsOf(f.ev)), tuplet: tup }))
  replaceSpan(s, f.pos, f.pos.m, f.pos.tick, len, evs)
  cleanTies(s, f.pos, f.pos.m)
  return f.ev.id
}

const unitBeat = (s: Score, m: number) => (4 * PPQ) / meterAt(s, m).unit

/** Empties the first slot of a freshly made tuplet without dissolving it. */
export function clearInTuplet(s: Score, id: string) {
  const f = findEvent(s, id)
  if (f?.ev.tuplet) f.ev.notes = []
}
