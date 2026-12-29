/** Adding, removing and doubling bars */
import { clockOf, setClock } from '../heard'
import { clefAt, emptyMeasure, keyAt, measureOffset, meterAt, tempoAt, uid } from '../score'
import type { ClefName, Meter, Part, PartMeasure, Score } from '../types'
import { cloneEvents, mendTies, restsFor } from './voice'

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
export function cutMeasures(s: Score, from: number, to: number) {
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
