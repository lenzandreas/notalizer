/** Editing operations. They mutate the score they are given; callers wrap them in immer drafts. */
import { BASES, durTicks, evTicks, exactDur, meterTicks, splitTicks } from './duration'
import { clockOf, setClock } from './heard'
import { CLEF_MID, diaOf, keyAlter, midiOf, pitchFromDia, spellMidi, transposeName, transposePitch, transposition, writtenFifths } from './pitch'
import { clefAt, emptyMeasure, findChord, findEvent, findEvents, fullRest, graceNote, iterVoice, keyAt, measureLen, measureOffset, meterAt, neighbour, newPart, note, rest, tempoAt, uid, voiceOf, type Instrument, type Pos } from './score'
import { putSlash, setSlashMap, slashMap } from './slash'
import { PPQ, type Artic, type Base, type ChordSym, type ClefName, type Dur, type Dynamic, type Ev, type Grace, type Loc, type Meter, type Note, type Part, type PartMeasure, type Pitch, type Score, type Span, type Syllable, type Tuplet } from './types'

/** The finest notes that are written */
const FINE = PPQ / 16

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
const signsOf = (c: Content) => Object.fromEntries((['lyrics', 'artics', 'dyn', 'text', 'graces', 'beam'] as const).filter((k) => c[k]).map((k) => [k, c[k]])) as Omit<Content, 'notes'>
const contentOf = (e: Ev): Content => ({ notes: e.notes, ...signsOf(e) })
/** Notes that go on from the given ones; the string and the way of playing stay with the first */
const freshNotes = (ns: Note[], tie?: boolean): Note[] => ns.map((n) => ({ ...note(n), ...(tie ?? n.tie ? { tie: true } : {}) }))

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
function tupletBox(s: Score, l: Loc, m: number, tick: number): { id: string; a: number; b: number } | undefined {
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

export function setDuration(s: Score, id: string, dur: Dur): string {
  const f = findEvent(s, id)
  if (!f) return id
  const { ev, pos } = f
  const c = contentOf(ev)
  const r = writeAt(s, pos, pos.m, pos.tick, dur, { ...c, notes: c.notes.map((n) => ({ ...n })) }, ev.tuplet, ev.id)
  return r.id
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

/** Applies `fn` to selected notes, or to the one with `noteId`; keeps chains of tied notes in step. */
function mapNotes(s: Score, ids: string[], noteId: string | undefined, fn: (n: Note, m: number, part: number) => Pitch, graces = false) {
  const done = new Set<string>()
  for (const f of findEvents(s, ids)) {
    for (const g of f.ev.graces ?? []) {
      for (const n of g.notes)
        if (noteId ? n.id === noteId : graces) {
          const { step, alter, octave } = fn(n, f.pos.m, f.pos.part)
          Object.assign(n, { step, alter, octave })
        }
      g.notes.sort((a, b) => midiOf(a) - midiOf(b))
    }
    for (const n of f.ev.notes) {
      if ((noteId && n.id !== noteId) || done.has(n.id)) continue
      const chain: Note[] = [n]
      const old = midiOf(n)
      for (const dir of [1, -1] as const) {
        let cur = n
        let at = f.pos
        while (dir < 0 || cur.tie) {
          const x = neighbour(s, at, dir)
          const nb = x?.ev.notes.find((q) => midiOf(q) === old)
          if (!x || !nb || (dir < 0 && !nb.tie)) break
          chain.push(nb)
          cur = nb
          at = x.pos
        }
      }
      const q = fn(n, f.pos.m, f.pos.part)
      for (const c of chain) {
        done.add(c.id)
        c.step = q.step
        c.alter = q.alter
        c.octave = q.octave
      }
    }
    f.ev.notes.sort((a, b) => midiOf(a) - midiOf(b))
  }
}
export const partKey = (s: Score, part: number, m: number) => writtenFifths(keyAt(s, m).fifths, s.parts[part].transpose)

export type Move = 'semi' | 'dia' | 'octave'
export function movePitch(s: Score, ids: string[], noteId: string | undefined, dir: number, how: Move) {
  const step = (n: Note, m: number, part: number): Pitch => {
    if (how === 'octave') return { ...n, octave: n.octave + dir }
    const f = partKey(s, part, m)
    // spoken notes only have a place in the staff
    if (how === 'semi' && !n.spoken) {
      const midi = midiOf(n) + dir
      const q = spellMidi(midi, f)
      // chromatic steps read best as sharps going up and flats going down
      if (q.alter && q.alter !== keyAlter(f, q.step)) {
        const alt = spellMidi(midi, dir > 0 ? 3 : -3)
        if (Math.abs(alt.alter) <= 1) return alt
      }
      return q
    }
    const q = pitchFromDia(diaOf(n) + dir)
    return { ...q, alter: keyAlter(f, q.step) }
  }
  // grace notes go along with a passage, but a single note is corrected by itself
  mapNotes(s, ids, noteId, step, ids.length > 1 || how === 'octave')
}
export const setAlter = (s: Score, ids: string[], noteId: string | undefined, alter: number) =>
  mapNotes(s, ids, noteId, (n) => (n.spoken ? n : { ...n, alter }))
export function respell(s: Score, ids: string[], noteId?: string) {
  mapNotes(s, ids, noteId, (n) => {
    if (n.spoken) return n
    const midi = midiOf(n)
    for (const d of n.alter > 0 ? [1, -1] : [-1, 1]) {
      const q = pitchFromDia(diaOf(n) + d)
      const alter = midi - midiOf(q)
      if (Math.abs(alter) <= 1) return { ...q, alter }
    }
    return n
  })
}
export function setPitch(s: Score, noteId: string, p: Pitch) {
  const f = findEvent(s, noteId)
  if (f) mapNotes(s, [f.ev.id], noteId, () => p)
}

export function toggleTie(s: Score, ids: string[]) {
  for (const id of ids) {
    const f = findEvent(s, id)
    if (!f) continue
    const it = iterVoice(s, f.pos, f.pos.m)
    for (let x = it.next(); !x.done; x = it.next()) if (x.value.ev.id === f.ev.id) break
    const nx = it.next().value
    if (!nx) continue
    const match = f.ev.notes.filter((n) => nx.ev.notes.some((x: Note) => midiOf(x) === midiOf(n)))
    const on = match.some((n) => !n.tie)
    match.forEach((n) => (on ? (n.tie = true) : delete n.tie))
  }
}

export function toggleArtic(s: Score, ids: string[], a: Artic) {
  const evs = findEvents(s, ids).map((f) => f.ev).filter((e) => e.notes.length > 0 || a === 'fermata')
  const on = evs.some((e) => !e.artics?.includes(a))
  for (const e of evs) {
    const set = new Set(e.artics ?? [])
    if (on) set.add(a)
    else set.delete(a)
    if (set.size) e.artics = [...set]
    else delete e.artics
  }
}

/** Makes notes spoken, with everything tied to them, or sung again. */
export function toggleSpoken(s: Score, ids: string[]) {
  const evs = new Map<string, Ev>()
  for (const f of findEvents(s, ids)) {
    if (!f.ev.notes.length || s.parts[f.pos.part].percussion) continue
    evs.set(f.ev.id, f.ev)
    for (const dir of [1, -1] as const)
      for (let ev = f.ev, x = neighbour(s, f.pos, dir); x && (dir > 0 ? holds(ev, x.ev) : holds(x.ev, ev)); x = neighbour(s, x.pos, dir)) {
        ev = x.ev
        evs.set(ev.id, ev)
      }
  }
  const list = [...evs.values()].flatMap((e) => [...e.notes, ...(e.graces ?? []).flatMap((g) => g.notes)])
  const on = list.some((n) => !n.spoken)
  for (const n of list)
    if (on) n.spoken = true
    else delete n.spoken
}

// ---------- grace notes ----------
/** Puts a short note before a note, a step above it, and returns its id. */
export function addGrace(s: Score, evId: string): string | undefined {
  const f = findEvent(s, evId)
  const main = f?.ev.notes[f.ev.notes.length - 1]
  if (!f || !main) return
  const up = pitchFromDia(diaOf(main) + 1)
  // on drums the short stroke is played on the same drum
  const n = note(s.parts[f.pos.part].percussion ? main : { ...up, alter: keyAlter(partKey(s, f.pos.part, f.pos.m), up.step), spoken: main.spoken })
  const list: Grace[] = [...(f.ev.graces ?? []), { id: uid('g'), notes: [n], base: 8, slash: true }]
  // a single one is written with a stroke through its flag, a run in sixteenths without
  f.ev.graces = list.length === 2 ? list.map((g) => ({ ...g, base: 16, slash: false })) : list.length > 2 ? list.map((g, i) => (i < list.length - 1 ? g : { ...g, base: list[0].base, slash: false })) : list
  return n.id
}

/** With or without the stroke that makes a grace note as short as possible */
export function strokeGraces(s: Score, evId: string, slash: boolean) {
  for (const g of findEvent(s, evId)?.ev.graces ?? []) g.slash = slash
}

// ---------- new pitches in the same rhythm ----------
const holds = (a: Ev, b: Ev) => a.notes.some((n) => n.tie && b.notes.some((x) => midiOf(x) === midiOf(n)))
/** Whether all notes of an event are tied to the one before */
export function isContinuation(s: Score, p: Pos) {
  const prev = neighbour(s, p, -1)
  const cur = voiceOf(s, p, p.m)[p.i]
  return !!prev && cur.notes.length > 0 && cur.notes.every((n) => prev.ev.notes.some((x) => x.tie && midiOf(x) === midiOf(n)))
}
/** First note at or after a position */
export function noteFrom(s: Score, l: Loc, m: number, tick: number) {
  for (const x of iterVoice(s, l, m)) if (x.ev.notes.length && !s.parts[l.part].measures[x.pos.m].slash?.[l.staff] && (x.pos.m > m || x.pos.tick + x.len > tick)) return x
}
/**
 * Gives a note, with all notes tied to it, other pitches; everything else about it stays. Without pitches it becomes
 * a rest. Returns the id of its first event and the position after it, at the very end the end of the last bar.
 */
export function repitch(s: Score, id: string, pitches: Pitch[]): { id: string; m: number; tick: number } | undefined {
  const f = findEvent(s, id)
  if (!f?.ev.notes.length) return
  const chain: { ev: Ev; pos: Pos }[] = [f]
  for (let x = neighbour(s, f.pos, -1); x && holds(x.ev, chain[0].ev); x = neighbour(s, x.pos, -1)) chain.unshift(x)
  for (let x = neighbour(s, f.pos, 1); x && holds(chain[chain.length - 1].ev, x.ev); x = neighbour(s, x.pos, 1)) chain.push(x)
  const last = chain[chain.length - 1]
  const len = measureLen(s, last.pos.m)
  const end = last.pos.tick + evTicks(last.ev, len)
  const next = end >= len && last.pos.m + 1 < s.measures.length ? { m: last.pos.m + 1, tick: 0 } : { m: last.pos.m, tick: end }
  const first = chain[0].ev.id
  if (!pitches.length) clearEvents(s, chain.map((x) => x.ev.id))
  else {
    const sorted = [...pitches].sort((a, b) => midiOf(a) - midiOf(b))
    const spoken = f.ev.notes.some((n) => n.spoken) || undefined
    chain.forEach((x) => (x.ev.notes = sorted.map((p) => ({ ...note({ ...p, spoken }), ...(x !== last && { tie: true }) }))))
    // the note before may have been tied to the old pitch
    cleanTies(s, f.pos, chain[0].pos.m)
  }
  return { id: first, ...next }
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

export function toggleSpan(s: Score, ids: string[], kind: Span['kind']) {
  const evs = ids.map((i) => findEvent(s, i)).filter((x) => !!x)
  if (!evs.length) return
  const p = s.parts[evs[0].pos.part]
  let a = evs[0]
  let b = evs[evs.length - 1]
  if (a.ev.id === b.ev.id) {
    let hit = false
    for (const x of iterVoice(s, a.pos, a.pos.m)) {
      if (hit && x.ev.notes.length) {
        b = x
        break
      }
      if (x.ev.id === a.ev.id) hit = true
    }
  }
  const same = p.spans.findIndex((x) => x.kind === kind && x.start === a.ev.id && x.end === b.ev.id)
  if (same >= 0) p.spans.splice(same, 1)
  else if (a.ev.id !== b.ev.id) p.spans.push({ id: uid('s'), kind, start: a.ev.id, end: b.ev.id })
}

export function setBeam(s: Score, ids: string[], beam: Ev['beam']) {
  for (const id of ids) {
    const e = findEvent(s, id)?.ev
    if (!e) continue
    if (e.beam === beam || !beam) delete e.beam
    else e.beam = beam
  }
}

// ---------- lyrics & chords ----------
export function setLyric(s: Score, evId: string, verse: number, syl: Syllable | null) {
  const e = findEvent(s, evId)?.ev
  if (!e) return
  const ly = [...(e.lyrics ?? [])]
  while (ly.length <= verse) ly.push(null)
  ly[verse] = syl
  while (ly.length && !ly[ly.length - 1]) ly.pop()
  if (ly.length) e.lyrics = ly
  else delete e.lyrics
}
export function putChord(s: Score, part: number, m: number, tick: number, c: Omit<ChordSym, 'id' | 'tick'> | null): string | undefined {
  const pm = s.parts[part].measures[m]
  const old = pm.chords.find((x) => x.tick === tick)
  pm.chords = pm.chords.filter((x) => x.tick !== tick)
  if (!c) return
  const n: ChordSym = { ...c, id: old?.id ?? uid('c'), tick }
  pm.chords = [...pm.chords, n].sort((a, b) => a.tick - b.tick)
  return n.id
}
export function removeChord(s: Score, id: string) {
  const f = findChord(s, id)
  if (f) s.parts[f.part].measures[f.m].chords = s.parts[f.part].measures[f.m].chords.filter((c) => c.id !== id)
}

// ---------- measures ----------
export function appendMeasures(s: Score, n: number) {
  insertMeasures(s, s.measures.length, n)
}
export function insertMeasures(s: Score, at: number, n: number) {
  const infos = Array.from({ length: n }, () => ({ id: uid('m') }) as Score['measures'][number])
  if (at >= s.measures.length && s.measures.length) {
    const last = s.measures[s.measures.length - 1]
    if (last.barline === 'final') {
      delete last.barline
      infos[n - 1].barline = 'final'
    }
  }
  if (at === 0 && s.measures[0]) {
    fillPickup(s)
    const f = s.measures[0]
    Object.assign(infos[0], { meter: f.meter, key: f.key, tempo: f.tempo })
    delete f.meter
    delete f.key
    delete f.tempo
  }
  s.measures.splice(at, 0, ...infos)
  for (const p of s.parts) p.measures.splice(at, 0, ...infos.map(() => emptyMeasure(p.clefs.length)))
}
/** Puts rests before the music of a bar. */
const padded = (pm: PartMeasure, len: number, meter: Meter): PartMeasure => ({
  ...pm,
  staves: pm.staves.map((st) => st.map((v) => (v.length && !v[0].full ? [...restsFor(0, len, meter), ...v] : v))),
  chords: pm.chords.map((c) => ({ ...c, tick: c.tick + len })),
})
/** Makes a pickup a whole bar: only the first bar can be shorter than its meter. */
function fillPickup(s: Score) {
  const off = measureOffset(s, 0)
  if (!off) return
  const clock = clockOf(s, 0, 1)
  for (const p of s.parts) p.measures[0] = padded(p.measures[0], off, meterAt(s, 0))
  delete s.measures[0].length
  setClock(s, 0, 1, clock, off)
}
export function deleteMeasures(s: Score, from: number, to: number) {
  cutMeasures(s, from, to)
  s.parts.forEach(dropSpans)
}
/** Takes bars out; what they changed for the bars after them stays. */
function cutMeasures(s: Score, from: number, to: number) {
  if (to - from + 1 >= s.measures.length) {
    for (const p of s.parts) p.measures = [emptyMeasure(p.clefs.length)]
    s.measures = [{ ...s.measures[0], repeatStart: undefined, repeatEnd: undefined, volta: undefined, barline: 'final' }]
    return
  }
  const next = s.measures[to + 1]
  const removed = s.measures.slice(from, to + 1)
  if (next) for (const k of ['meter', 'key', 'tempo'] as const) if (!next[k]) for (const r of removed) if (r[k]) Object.assign(next, { [k]: r[k] })
  s.measures.splice(from, to - from + 1)
  for (const p of s.parts) {
    const clefs = p.clefs.map((_, staff) => clefAt(p, to + 1, staff))
    p.measures.splice(from, to - from + 1)
    if (next && !from) p.clefs = clefs
    if (next) putClefs(p, from, clefs)
  }
  if (!next && removed.some((r) => r.barline === 'final')) s.measures[s.measures.length - 1].barline = 'final'
  s.parts.forEach((p, part) => p.clefs.forEach((_, staff) => mendTies(s, part, staff, from)))
}
/** Makes a bar begin with the given clefs. */
function putClefs(p: Part, m: number, clefs: ClefName[]) {
  const list = clefs.map((c, staff) => (c === (m ? clefAt(p, m - 1, staff) : p.clefs[staff]) ? null : c))
  if (list.some(Boolean)) p.measures[m].clefs = list
  else delete p.measures[m].clefs
}
/** Removes slurs and hairpins that have lost a note. */
export function dropSpans(p: Part) {
  if (!p.spans.length) return
  const here = new Set(p.measures.flatMap((pm) => pm.staves.flat(2).map((e) => e.id)))
  p.spans = p.spans.filter((x) => x.start !== x.end && here.has(x.start) && here.has(x.end))
}
export function duplicateMeasures(s: Score, from: number, to: number) {
  const n = to - from + 1
  const off = measureOffset(s, from)
  const meter = meterAt(s, from)
  // the first copy may have to go back to what was valid at the first bar
  const before = { meter, key: keyAt(s, from), tempo: tempoAt(s, from) }
  const after = { meter: meterAt(s, to), key: keyAt(s, to), tempo: tempoAt(s, to) }
  const infos = s.measures.slice(from, to + 1).map((x, i) => {
    const src = i ? x : before
    const keys = (['meter', 'key', 'tempo'] as const).filter((k) => src[k] && (i || JSON.stringify(before[k]) !== JSON.stringify(after[k])))
    return Object.fromEntries(keys.map((k) => [k, src[k]]))
  })
  const copies = s.parts.map((p) => {
    const ids = new Map<string, string>()
    const bars = p.measures.slice(from, to + 1).map((pm, i): PartMeasure => {
      const { clefs: _, ...bar } = pm
      const copy = { ...bar, staves: pm.staves.map((st) => st.map((v) => cloneEvents(v, ids))), chords: pm.chords.map((c) => ({ ...c, id: uid('c') })), ...(pm.slash && { slash: [...pm.slash] }) }
      return !i && off ? padded(copy, off, meter) : copy
    })
    const clefs = bars.map((_, i) => p.clefs.map((_, staff) => clefAt(p, from + i, staff)))
    const spans = p.spans.flatMap((x) => (ids.has(x.start) && ids.has(x.end) ? [{ ...x, id: uid('s'), start: ids.get(x.start)!, end: ids.get(x.end)! }] : []))
    return { bars, clefs, spans }
  })
  insertMeasures(s, to + 1, n)
  infos.forEach((x, i) => Object.assign(s.measures[to + 1 + i], x))
  s.parts.forEach((p, k) => {
    p.measures.splice(to + 1, n, ...copies[k].bars)
    copies[k].clefs.forEach((c, i) => putClefs(p, to + 1 + i, c))
    p.spans.push(...copies[k].spans)
    p.clefs.forEach((_, staff) => mendTies(s, k, staff, to + 1))
    p.clefs.forEach((_, staff) => mendTies(s, k, staff, to + 1 + n))
  })
}
/** Changes the meter from a measure up to the next meter change and re-bars the music in between. */
export function setMeter(s: Score, m: number, meter: Meter) {
  let end = m + 1
  while (end < s.measures.length && !s.measures[end].meter) end++
  const oldPickup = m === 0 ? s.measures[0].length : undefined
  const flat = s.parts.map((_, part) => flatten(s, part, m, end))
  const clock = clockOf(s, m, end)
  const slashes = slashMap(s, m, end)
  const total = Array.from({ length: end - m }, (_, k) => measureLen(s, m + k)).reduce((a, b) => a + b, 0)
  s.measures[m].meter = meter
  const len = meterTicks(meter)
  if (oldPickup && oldPickup >= len) delete s.measures[0].length
  const first = measureLen(s, m)
  const need = Math.max(1, Math.ceil((total - first) / len) + 1)
  if (need > end - m) insertMeasures(s, end, need - (end - m))
  else if (need < end - m) cutMeasures(s, m + need, end - 1)
  setClock(s, m, m + need, clock)
  setSlashMap(s, m, m + need, slashes)
  flat.forEach((f, part) => unflatten(s, part, m, m + need, f))
}
export function setPickup(s: Score, len: number | undefined) {
  const flat = s.parts.map((_, part) => flatten(s, part, 0, 1))
  const clock = clockOf(s, 0, 1)
  if (!len || len >= meterTicks(meterAt(s, 0))) delete s.measures[0].length
  else s.measures[0].length = len
  setClock(s, 0, 1, clock)
  flat.forEach((f, part) => unflatten(s, part, 0, 1, f))
}

/** A note or rest in absolute time, or a whole tuplet */
export interface FlatEv extends Content {
  start: number
  len: number
  /** The events it stands for, several if they were tied */
  ids?: string[]
  /** The events of a tuplet, to be written again as they are; there are no `notes` then */
  group?: Ev[]
}
/** Voices of a measure range in absolute time; the inverse of `unflatten`. */
export interface Flat {
  staves: FlatEv[][][]
  chords: (Omit<ChordSym, 'tick'> & { at: number })[]
}
/** Adds an event to a voice, joined to the one before if that is tied to it. */
function addFlat(dst: FlatEv[], e: Ev, start: number, len: number) {
  const signs = signsOf(e)
  const prev = dst[dst.length - 1]
  const plain = !signs.lyrics && !signs.artics && !signs.dyn && !signs.text && !signs.graces
  if (plain && e.notes.length && prev && !prev.group && prev.start + prev.len === start && prev.notes.length === e.notes.length && prev.notes.every((n, i) => n.tie && midiOf(n) === midiOf(e.notes[i]))) {
    prev.len += len
    prev.notes = prev.notes.map((n, i) => ({ ...n, tie: e.notes[i].tie }))
    prev.ids?.push(e.id)
  } else if (e.notes.length || !plain) dst.push({ notes: e.notes, ...signs, start, len, ids: [e.id] })
}
/** The notes of a tuplet one by one */
function ungroup(e: FlatEv): FlatEv[] {
  if (!e.group) return [e]
  const out: FlatEv[] = []
  let t = e.start
  for (const x of e.group) {
    const d = evTicks(x, 0)
    addFlat(out, x, t, d)
    t += d
  }
  return out
}
/** `whole` keeps tuplets together. */
export function flatten(s: Score, part: number, from: number, to: number, whole = true): Flat {
  const p = s.parts[part]
  const out: Flat = { staves: p.clefs.map(() => []), chords: [] }
  let base = 0
  for (let m = from; m < to; m++) {
    const len = measureLen(s, m)
    p.measures[m].chords.forEach((c) => out.chords.push({ ...c, at: base + c.tick }))
    p.measures[m].staves.forEach((st, si) =>
      st.forEach((v, vi) => {
        const dst = (out.staves[si][vi] ??= [])
        let t = base
        for (let i = 0; i < v.length; ) {
          const tup = whole ? v[i].tuplet?.id : undefined
          const next = tup ? v.findIndex((e, k) => k > i && e.tuplet?.id !== tup) : i + 1
          const group = v.slice(i, next < 0 ? v.length : next)
          const d = group.reduce((a, e) => a + evTicks(e, len), 0)
          if (!tup) addFlat(dst, v[i], t, d)
          else if (group.some((e) => e.notes.length || e.text || e.dyn || e.artics)) dst.push({ notes: [], start: t, len: d, group })
          t += d
          i += group.length
        }
      }),
    )
    base += len
  }
  return out
}
interface Seg {
  a: number
  b: number
  c: FlatEv
  first: boolean
  last: boolean
}
/**
 * Writes absolute-time notes into measures [from, to), choosing readable note values and ties. Notes keep their ids, and
 * so slurs and hairpins stay. Tuplets stay as they are unless a barline cuts them.
 */
export function unflatten(s: Score, part: number, from: number, to: number, f: Flat, strict = true) {
  const p = s.parts[part]
  const starts: number[] = []
  let base = 0
  for (let m = from; m < to; m++) {
    starts.push(base)
    p.measures[m] = { ...p.measures[m], staves: p.clefs.map(() => [[fullRest()]]), chords: [] }
    base += measureLen(s, m)
  }
  const total = base
  const locate = (t: number) => {
    let k = starts.length - 1
    while (k > 0 && starts[k] > t) k--
    return k
  }
  for (const c of f.chords) {
    if (c.at < 0 || c.at >= total) continue
    const k = locate(c.at)
    const { at, ...x } = c
    p.measures[from + k].chords.push({ ...x, tick: at - starts[k] })
  }
  const inOneBar = (e: FlatEv) => {
    const k = locate(e.start)
    const at = e.start - starts[k]
    return at >= 0 && at + e.len <= measureLen(s, from + k) && (at + measureOffset(s, from + k)) % FINE === 0 && e.len % FINE === 0
  }
  const written = new Map<FlatEv, string[]>()
  f.staves.forEach((st, staff) =>
    st.forEach((list, voice) => {
      const l = { part, staff, voice }
      const byM: Seg[][] = starts.map(() => [])
      for (const e of list.flatMap((x) => (x.group && !inOneBar(x) ? ungroup(x) : [x])).sort((a, b) => a.start - b.start)) {
        let a = Math.max(0, e.start)
        const end = Math.min(e.start + e.len, total)
        let first = true
        while (a < end) {
          const k = locate(a)
          const b = Math.min(end, k + 1 < starts.length ? starts[k + 1] : total)
          byM[k].push({ a: a - starts[k], b: b - starts[k], c: e, first, last: b === end })
          first = false
          a = b
        }
      }
      byM.forEach((segs, k) => {
        if (!segs.length) return
        const m = from + k
        s.parts[part].measures[m].staves[staff][voice] = notateMeasure(segs, measureLen(s, m), measureOffset(s, m), meterAt(s, m), strict, written)
        const stv = s.parts[part].measures[m].staves[staff]
        for (let v = 0; v < stv.length; v++) stv[v] ??= []
        tidyMeasure(s, l, m)
      })
    }),
  )
  // a slur to a note that is written with ties now, or was before, goes to its end
  const starting = new Map<string, string>()
  const ending = new Map<string, string>()
  for (const [e, now] of written)
    e.ids?.forEach((id, i, all) => {
      starting.set(id, now[Math.min(i, now.length - 1)])
      ending.set(id, now[i === all.length - 1 ? now.length - 1 : Math.min(i, now.length - 1)])
    })
  for (const x of p.spans) {
    x.start = starting.get(x.start) ?? x.start
    x.end = ending.get(x.end) ?? x.end
  }
  dropSpans(p)
}

/**
 * Turns segments (ticks within a measure) into events, writing beats with triplet boundaries as triplets. `written`
 * learns the ids of the events that stand for each note.
 */
function notateMeasure(segs: Seg[], len: number, off: number, meter: Meter, strict: boolean, written: Map<FlatEv, string[]>): Ev[] {
  const BEAT = PPQ
  const TRIP = PPQ / 6 // triplet sixteenth
  const groups = segs.filter((x) => x.c.group)
  const single = segs.filter((x) => !x.c.group)
  const onTrip = (t: number) => t % (PPQ / 4) !== 0 && t % FINE !== 0 && t % TRIP === 0
  const tripBeats = new Set<number>()
  for (const sg of single) for (const t of [sg.a, sg.b]) if (onTrip(t + off)) tripBeats.add(Math.floor((t + off) / BEAT))
  const isTrip = (t: number) => tripBeats.has(Math.floor((t + off) / BEAT))
  const snap = (t: number) => {
    const g = isTrip(t) ? TRIP : FINE
    return Math.min(len, Math.max(0, Math.round((t + off) / g) * g - off))
  }
  const list = single.map((x) => ({ ...x, a: snap(x.a), b: snap(x.b) })).filter((x) => x.b > x.a)

  const out: Ev[] = []
  let t = 0
  while (t < len) {
    const group = groups.find((x) => x.a === t)
    if (group) {
      out.push(...group.c.group!)
      t = group.b
      continue
    }
    const stop = Math.min(len, ...groups.filter((x) => x.a > t).map((x) => x.a))
    const trip = isTrip(t)
    let end = Math.min(stop, (Math.floor((t + off) / BEAT) + 1) * BEAT - off)
    if (!trip) while (end < stop && !isTrip(end)) end = Math.min(stop, end + BEAT)
    const tuplet: Tuplet | undefined = trip ? { id: uid('t'), num: 3, den: 2 } : undefined
    const durs = (a: number, b: number, isRest: boolean) =>
      trip ? splitTicks(0, ((b - a) * 3) / 2, { beats: 4, unit: 4 }) : splitTicks(off + a, b - a, meter, isRest ? { rest: true } : { strict })
    const pushRests = (a: number, b: number) => durs(a, b, true).forEach((d) => out.push({ ...rest(d), ...(tuplet && { tuplet }) }))
    let p = t
    for (const sg of list) {
      const a = Math.max(sg.a, t)
      const b = Math.min(sg.b, end)
      if (b <= a || a < p) continue
      if (a > p) pushRests(p, a)
      const ds = durs(a, b, !sg.c.notes.length)
      const ids = written.get(sg.c) ?? []
      written.set(sg.c, ids)
      ds.forEach((dur, i) => {
        const first = sg.first && a === sg.a && i === 0
        const last = sg.last && b === sg.b && i === ds.length - 1
        const id = sg.c.ids?.[ids.length] ?? uid()
        const notes = sg.c.notes.map(({ tie, ...n }): Note => ({ ...(ids.length ? note(n) : n), ...((!last || tie) && { tie: true }) }))
        ids.push(id)
        out.push({ id, dur, notes, ...(tuplet && { tuplet }), ...(first && signsOf(sg.c)) })
      })
      p = b
    }
    if (p < end) pushRests(p, end)
    t = end
  }
  return out
}

/**
 * Moves the notes of one voice from a position on, to make room for a new one or to close a gap; what stood in the gap is
 * gone. The bars stay, and other voices, staves and chord names stay in them. False if a tuplet is in the way.
 */
export function shiftVoice(s: Score, l: Loc, m: number, tick: number, by: number): boolean {
  const box = tupletBox(s, l, m, tick)
  if (by % FINE || (box && (box.a !== tick || by < 0))) return false
  const p = s.parts[l.part]
  const voice = (k: number) => p.measures[k].staves[l.staff][l.voice] ?? []
  const all = flatten(s, l.part, m, s.measures.length).staves[l.staff][l.voice] ?? []
  const list = all.flatMap((e): FlatEv[] => {
    const end = e.start + e.len
    if (end <= tick) return [e]
    if (by > 0) return [e.start < tick ? { ...e, len: tick - e.start, notes: e.notes.map(({ tie: _t, ...n }) => n) } : { ...e, start: e.start + by }]
    if (e.start >= tick - by) return [{ ...e, start: e.start + by }]
    // a tie that is cut short, or a note that begins in the gap
    return e.start < tick ? [{ ...e, len: tick - e.start + Math.max(0, end - tick + by) }] : []
  })
  if (by > 0 && !all.some((e) => e.start >= tick)) return true
  const total = s.measures.slice(m).reduce((a, _, i) => a + measureLen(s, m + i), 0)
  const over = Math.max(0, ...list.map((e) => e.start + e.len)) - total
  if (over > 0) appendMeasures(s, Math.ceil(over / meterTicks(meterAt(s, s.measures.length - 1))))
  // only this voice is written again
  const mine = new Set(s.measures.flatMap((_, k) => voice(k).map((e) => e.id)))
  const others = p.spans.filter((x) => !mine.has(x.start)).map((x) => ({ ...x }))
  const old = p.measures.slice(m)
  const flat: Flat = { staves: p.clefs.map(() => []), chords: [] }
  flat.staves[l.staff][l.voice] = list
  for (let v = 0; v < l.voice; v++) flat.staves[l.staff][v] = []
  unflatten(s, l.part, m, s.measures.length, flat, false)
  old.forEach((was, i) => {
    const bar = p.measures[m + i]
    const now = bar.staves[l.staff][l.voice] ?? []
    bar.chords = was.chords
    bar.staves = was.staves.map((st, si) => {
      if (si !== l.staff) return st
      const voices = [...st]
      while (voices.length < l.voice) voices.push([])
      voices[l.voice] = now.length || l.voice ? now : [fullRest()]
      while (voices.length > 1 && !voices[voices.length - 1].length) voices.pop()
      return voices
    })
  })
  p.spans = [...p.spans.filter((x) => mine.has(x.start) && !others.some((o) => o.id === x.id)), ...others]
  dropSpans(p)
  cleanTies(s, l, m)
  return true
}

/** Moves all music (not the barlines) by a number of ticks, e.g. to correct a wrong downbeat. */
export function shiftMusic(s: Score, ticks: number) {
  const flats = s.parts.map((_, p) => flatten(s, p, 0, s.measures.length))
  const clock = clockOf(s, 0, s.measures.length)
  const slashes = slashMap(s, 0, s.measures.length)
  if (ticks > 0) {
    const total = s.measures.reduce((a, _, m) => a + measureLen(s, m), 0)
    const end = Math.max(0, ...flats.flatMap((f) => f.staves.flat(2).map((e) => e.start + e.len)))
    if (end + ticks > total) appendMeasures(s, Math.ceil((end + ticks - total) / meterTicks(meterAt(s, s.measures.length - 1))))
  }
  setClock(s, 0, s.measures.length, clock, ticks)
  setSlashMap(s, 0, s.measures.length, slashes, (t) => t - ticks)
  flats.forEach((f, p) => {
    f.staves.forEach((st) => st.forEach((v, i) => (st[i] = v.flatMap((e) => (e.start + ticks < 0 ? ungroup(e) : [e])).map((e) => ({ ...e, start: e.start + ticks, len: e.start + ticks < 0 ? e.len + e.start + ticks : e.len })).map((e) => ({ ...e, start: Math.max(0, e.start) })).filter((e) => e.len > 0))))
    f.chords = f.chords.map((c) => ({ ...c, at: c.at + ticks })).filter((c) => c.at >= 0)
    unflatten(s, p, 0, s.measures.length, f)
  })
}
/** Doubles or halves all note values (tempo follows), for music notated at the wrong metric level. */
export function scaleDurations(s: Score, factor: 2 | 0.5) {
  const n = s.measures.length
  const flats = s.parts.map((_, p) => flatten(s, p, 0, n))
  const slashes = slashMap(s, 0, n)
  const rescaled = (e: FlatEv): FlatEv[] => {
    const group = e.group?.map((x) => ({ ...x, dur: { ...x.dur, base: (x.dur.base / factor) as Base } }))
    return group?.every((x) => BASES.includes(x.dur.base)) ? [{ ...e, group }] : ungroup(e)
  }
  for (const m of s.measures) if (m.tempo) m.tempo = Math.round(m.tempo * factor)
  if (factor === 2) appendMeasures(s, n)
  flats.forEach((f, p) => {
    f.staves.forEach((st) => st.forEach((v, i) => (st[i] = v.flatMap(rescaled).map((e) => ({ ...e, start: e.start * factor, len: e.len * factor })))))
    f.chords.forEach((c) => (c.at *= factor))
    unflatten(s, p, 0, s.measures.length, f)
  })
  setSlashMap(s, 0, s.measures.length, slashes, (t) => t / factor)
  if (factor === 0.5 && n > 1) deleteMeasures(s, Math.ceil(n / 2), n - 1)
}

export function transposeScore(s: Score, semis: number, range?: { from: number; to: number; parts?: number[] }) {
  const whole = !range
  const t = transposition(semis, keyAt(s, range?.from ?? 0).fifths)
  if (whole)
    for (const m of s.measures) if (m.key) m.key = { ...m.key, fifths: transposition(semis, m.key.fifths).fifths }
  s.parts.forEach((p, pi) => {
    if (p.percussion || (range?.parts && !range.parts.includes(pi))) return
    p.measures.forEach((pm, m) => {
      if (range && (m < range.from || m > range.to)) return
      const f = whole ? keyAt(s, m).fifths : 0
      const tidy = (n: Note): Note => {
        if (n.spoken) return n
        const q = transposePitch(n, t.dia, t.chrom)
        return Math.abs(q.alter) > 1 ? { ...q, ...spellMidi(midiOf(q), f) } : q
      }
      pm.staves.forEach((st) => st.forEach((v) => v.forEach((e) => {
        e.notes = e.notes.map(tidy)
        e.graces?.forEach((g) => (g.notes = g.notes.map(tidy)))
      })))
      pm.chords.forEach((c) => {
        c.root = transposeName(c.root, t.dia, t.chrom)
        if (c.bass) c.bass = transposeName(c.bass, t.dia, t.chrom)
        delete c.voicing
      })
    })
  })
}

/** Changes a key signature. Notes keep their pitch; use transposeScore to move them. */
export function setKey(s: Score, m: number, key: { fifths: number; minor?: boolean } | undefined) {
  if (key) s.measures[m].key = key
  else if (m > 0) delete s.measures[m].key
}

// ---------- parts ----------
export function addPart(s: Score, inst: Instrument) {
  s.parts.push(newPart(inst, s.measures.length))
}
/** Removes a part. Its chord symbols go to another one, for the bars where no other has any. */
export function removePart(s: Score, i: number) {
  const [old] = s.parts.splice(i, 1)
  const to = s.parts.find((p) => p.measures.some((m) => m.chords.length)) ?? s.parts.find((p) => !p.percussion) ?? s.parts[0]
  old.measures.forEach((pm, m) => {
    if (pm.chords.length && s.parts.every((p) => !p.measures[m].chords.length)) to.measures[m].chords = pm.chords.map((c) => rewrittenChord(c, old, to))
  })
}
export function changeInstrument(s: Score, i: number, inst: Instrument) {
  const p = s.parts[i]
  const old = p.transpose
  const t = inst.transpose ?? { dia: 0, chrom: 0 }
  // keep the sounding pitch except for plain octave conventions
  const dia = old.dia - t.dia
  const chrom = old.chrom - t.chrom
  const move = (n: Note): Note => (n.spoken ? n : transposePitch(n, dia, chrom))
  if (chrom && !p.percussion && !inst.percussion)
    p.measures.forEach((pm) => {
      pm.staves.forEach((st) => st.forEach((v) => v.forEach((e) => {
        e.notes = e.notes.map(move)
        e.graces?.forEach((g) => (g.notes = g.notes.map(move)))
      })))
      if (chrom % 12) pm.chords.forEach((c) => {
        c.root = transposeName(c.root, dia, chrom)
        if (c.bass) c.bass = transposeName(c.bass, dia, chrom)
      })
    })
  Object.assign(p, { name: inst.name, abbr: inst.abbr, program: inst.program, percussion: inst.percussion, transpose: { ...t } })
  while (p.clefs.length < inst.clefs.length) {
    p.clefs.push(inst.clefs[p.clefs.length])
    p.measures.forEach((pm) => pm.staves.push([[fullRest()]]))
  }
  while (p.clefs.length > inst.clefs.length && p.measures.every((pm) => pm.staves[pm.staves.length - 1].every((v) => v.every((e) => !e.notes.length)))) {
    p.clefs.pop()
    p.measures.forEach((pm) => pm.staves.pop())
  }
  if (inst.clefs.length === p.clefs.length) p.clefs = [...inst.clefs]
}

// ---------- clipboard ----------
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
type Reads = Pick<Part, 'transpose' | 'percussion' | 'tab'>
/** Copies of events for a part that may be written in another transposition or have other strings; they sound the same. */
export function rewritten(v: Ev[], from: Reads, to: Reads): Ev[] {
  const dia = from.transpose.dia - to.transpose.dia
  const chrom = from.transpose.chrom - to.transpose.chrom
  const restrung = !!from.tab && !!to.tab && from.tab !== to.tab
  const moved = !!chrom && !from.percussion && !to.percussion
  if (!moved && !restrung) return v
  const f = ({ string, ...n }: Note): Note => ({ ...(moved && !n.spoken ? transposePitch(n, dia, chrom) : n), ...(string && !restrung && { string }) })
  return v.map((e) => ({ ...e, notes: e.notes.map(f), ...(e.graces && { graces: e.graces.map((g) => ({ ...g, notes: g.notes.map(f) })) }) }))
}
export function rewrittenChord(c: ChordSym, from: Reads, to: Reads): ChordSym {
  const dia = from.transpose.dia - to.transpose.dia
  const chrom = from.transpose.chrom - to.transpose.chrom
  if (!(chrom % 12) || from.percussion || to.percussion) return c
  return { ...c, root: transposeName(c.root, dia, chrom), ...(c.bass && { bass: transposeName(c.bass, dia, chrom) }), voicing: undefined }
}
export const reads = (p: Part): Reads => ({ transpose: { ...p.transpose }, percussion: p.percussion, tab: p.tab })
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

/** Nearest octave for a typed letter, relative to the previous note or the clef. */
export function pitchForLetter(s: Score, l: Loc, m: number, tick: number, letter: Pitch['step']): Pitch {
  const part = s.parts[l.part]
  let ref = CLEF_MID[clefAt(part, m, l.staff)]
  const prior = [...iterVoice(s, l, Math.max(0, m - 3))].filter((x) => x.ev.notes.length && (x.pos.m < m || (x.pos.m === m && x.pos.tick < tick)))
  if (prior.length) ref = diaOf(prior[prior.length - 1].ev.notes[0])
  const alter = part.percussion ? 0 : keyAlter(partKey(s, l.part, m), letter)
  let best: Pitch = { step: letter, alter, octave: 4 }
  for (let octave = 0; octave < 9; octave++) {
    const q = { step: letter, alter, octave }
    if (Math.abs(diaOf(q) - ref) < Math.abs(diaOf(best) - ref)) best = q
  }
  return best
}
/** Empties the first slot of a freshly made tuplet without dissolving it. */
export function clearInTuplet(s: Score, id: string) {
  const f = findEvent(s, id)
  if (f?.ev.tuplet) f.ev.notes = []
}
