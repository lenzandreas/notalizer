/** Music in absolute time, for changes that move notes across barlines: meter, pickup, inserted time, doubled lengths */
import { BASES, evTicks, meterTicks, splitTicks } from '../duration'
import { clockOf, setClock } from '../heard'
import { midiOf } from '../pitch'
import { fullRest, measureLen, measureOffset, meterAt, note, rest, uid } from '../score'
import { setSlashMap, slashMap } from '../slash'
import { PPQ, type Base, type ChordSym, type Ev, type Loc, type Meter, type Note, type Score, type Tuplet } from '../types'
import { appendMeasures, cutMeasures, deleteMeasures, dropSpans, insertMeasures } from './bars'
import { cleanTies, FINE, signsOf, tidyMeasure, tupletBox, type Content } from './voice'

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
