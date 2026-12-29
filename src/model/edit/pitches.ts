/** Changing which notes are written, in the same rhythm */
import { evTicks } from '../duration'
import { CLEF_MID, diaOf, keyAlter, midiOf, pitchFromDia, spellMidi, writtenFifths } from '../pitch'
import { clefAt, findEvent, findEvents, iterVoice, keyAt, measureLen, neighbour, note, voiceOf, type Pos } from '../score'
import type { Ev, Loc, Note, Pitch, Score } from '../types'
import { cleanTies } from './voice'
import { clearEvents } from './write'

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

export const holds = (a: Ev, b: Ev) => a.notes.some((n) => n.tie && b.notes.some((x) => midiOf(x) === midiOf(n)))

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
