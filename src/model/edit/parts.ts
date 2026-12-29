/** Parts and their instruments, key and transposition */
import { midiOf, spellMidi, transposeName, transposePitch, transposition } from '../pitch'
import { fullRest, keyAt, newPart, type Instrument } from '../score'
import type { ChordSym, Ev, Note, Part, Score } from '../types'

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

export type Reads = Pick<Part, 'transpose' | 'percussion' | 'tab'>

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
