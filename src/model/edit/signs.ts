/** What is written at notes: ties, articulation, slurs, beams, grace notes, chord symbols */
import { diaOf, keyAlter, midiOf, pitchFromDia } from '../pitch'
import { findChord, findEvent, findEvents, iterVoice, neighbour, note, uid } from '../score'
import type { Artic, ChordSym, Ev, Grace, Note, Score, Span } from '../types'
import { holds, partKey } from './pitches'

export function toggleTie(s: Score, ids: string[]) {
  for (const f of findEvents(s, ids)) {
    const nx = neighbour(s, f.pos, 1)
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

export function toggleSpan(s: Score, ids: string[], kind: Span['kind']) {
  const evs = findEvents(s, ids)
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
  for (const { ev: e } of findEvents(s, ids)) {
    if (e.beam === beam || !beam) delete e.beam
    else e.beam = beam
  }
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
