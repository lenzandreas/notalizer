/** Making scores and parts, and finding things in them: events by id, meter, key and clef at a bar. */
import { durTicks, evTicks, meterTicks } from './duration'
import type { ClefName, Dur, Ev, Loc, MeasureInfo, Meter, Note, Part, PartMeasure, Pitch, Score, ScoreSettings } from './types'

let counter = 0
// long enough that ids of different sessions do not meet in one score
const seed = Math.floor(Math.random() * 36 ** 7).toString(36).padStart(7, '0')
export const uid = (prefix = 'e') => `${prefix}${seed}${(counter++).toString(36)}`

export interface Instrument {
  name: string
  abbr: string
  program: number
  clefs: ClefName[]
  transpose?: { dia: number; chrom: number }
  percussion?: boolean
  group: string
}
const OCT_DOWN = { dia: -7, chrom: -12 }
export const INSTRUMENTS: Instrument[] = [
  { group: 'Song', name: 'Voice', abbr: 'Vo.', program: 52, clefs: ['G'] },
  { group: 'Song', name: 'Melody', abbr: 'Mel.', program: 73, clefs: ['G'] },
  { group: 'Song', name: 'Acoustic Guitar', abbr: 'Gtr.', program: 25, clefs: ['G8vb'] },
  { group: 'Song', name: 'Classical Guitar', abbr: 'Gtr.', program: 24, clefs: ['G8vb'] },
  { group: 'Song', name: 'Electric Guitar', abbr: 'E.Gtr.', program: 27, clefs: ['G8vb'] },
  { group: 'Song', name: 'Jazz Guitar', abbr: 'J.Gtr.', program: 26, clefs: ['G8vb'] },
  { group: 'Song', name: 'Overdriven Guitar', abbr: 'E.Gtr.', program: 29, clefs: ['G8vb'] },
  { group: 'Song', name: 'Banjo', abbr: 'Bj.', program: 105, clefs: ['G8vb'] },
  { group: 'Song', name: 'Bass Guitar', abbr: 'Bass', program: 33, clefs: ['F'], transpose: OCT_DOWN },
  { group: 'Song', name: 'Drum Kit', abbr: 'Dr.', program: 0, clefs: ['perc'], percussion: true },
  { group: 'Keyboards', name: 'Piano', abbr: 'Pno.', program: 0, clefs: ['G', 'F'] },
  { group: 'Keyboards', name: 'Electric Piano', abbr: 'E.Pno.', program: 4, clefs: ['G', 'F'] },
  { group: 'Keyboards', name: 'Harpsichord', abbr: 'Hch.', program: 6, clefs: ['G', 'F'] },
  { group: 'Keyboards', name: 'Organ', abbr: 'Org.', program: 16, clefs: ['G', 'F'] },
  { group: 'Keyboards', name: 'Church Organ', abbr: 'Org.', program: 19, clefs: ['G', 'F'] },
  { group: 'Keyboards', name: 'Accordion', abbr: 'Acc.', program: 21, clefs: ['G', 'F'] },
  { group: 'Keyboards', name: 'Vibraphone', abbr: 'Vib.', program: 11, clefs: ['G'] },
  { group: 'Keyboards', name: 'Xylophone', abbr: 'Xyl.', program: 13, clefs: ['G'], transpose: { dia: 7, chrom: 12 } },
  { group: 'Strings', name: 'Violin', abbr: 'Vln.', program: 40, clefs: ['G'] },
  { group: 'Strings', name: 'Viola', abbr: 'Vla.', program: 41, clefs: ['C'] },
  { group: 'Strings', name: 'Cello', abbr: 'Vc.', program: 42, clefs: ['F'] },
  { group: 'Strings', name: 'Double Bass', abbr: 'Cb.', program: 32, clefs: ['F'], transpose: OCT_DOWN },
  { group: 'Strings', name: 'String Section', abbr: 'Str.', program: 48, clefs: ['G', 'F'] },
  { group: 'Strings', name: 'Harp', abbr: 'Hp.', program: 46, clefs: ['G', 'F'] },
  { group: 'Winds', name: 'Flute', abbr: 'Fl.', program: 73, clefs: ['G'] },
  { group: 'Winds', name: 'Recorder', abbr: 'Rec.', program: 74, clefs: ['G'], transpose: { dia: 7, chrom: 12 } },
  { group: 'Winds', name: 'Oboe', abbr: 'Ob.', program: 68, clefs: ['G'] },
  { group: 'Winds', name: 'Clarinet in B♭', abbr: 'Cl.', program: 71, clefs: ['G'], transpose: { dia: -1, chrom: -2 } },
  { group: 'Winds', name: 'Bassoon', abbr: 'Bsn.', program: 70, clefs: ['F'] },
  { group: 'Winds', name: 'Soprano Sax', abbr: 'S.Sx.', program: 64, clefs: ['G'], transpose: { dia: -1, chrom: -2 } },
  { group: 'Winds', name: 'Alto Sax', abbr: 'A.Sx.', program: 65, clefs: ['G'], transpose: { dia: -5, chrom: -9 } },
  { group: 'Winds', name: 'Tenor Sax', abbr: 'T.Sx.', program: 66, clefs: ['G'], transpose: { dia: -8, chrom: -14 } },
  { group: 'Winds', name: 'Baritone Sax', abbr: 'B.Sx.', program: 67, clefs: ['G'], transpose: { dia: -12, chrom: -21 } },
  { group: 'Winds', name: 'Harmonica', abbr: 'Harm.', program: 22, clefs: ['G'] },
  { group: 'Brass', name: 'Trumpet in B♭', abbr: 'Tpt.', program: 56, clefs: ['G'], transpose: { dia: -1, chrom: -2 } },
  { group: 'Brass', name: 'Horn in F', abbr: 'Hn.', program: 60, clefs: ['G'], transpose: { dia: -4, chrom: -7 } },
  { group: 'Brass', name: 'Trombone', abbr: 'Tbn.', program: 57, clefs: ['F'] },
  { group: 'Brass', name: 'Tuba', abbr: 'Tba.', program: 58, clefs: ['F'] },
]
export const instrument = (name: string) => INSTRUMENTS.find((i) => i.name === name)!

export const DEFAULT_SETTINGS: ScoreSettings = {
  diagrams: 'top',
  capo: 0,
  tuning: 'guitar',
  staffSize: 110,
  margin: 12,
  lyricsSize: 100,
  lineSpace: 100,
  measureNumbers: true,
  chordPlayback: 'strum',
  chordProgram: 25,
  swing: 0.5,
  paper: 'a4',
  barsPerLine: 0,
  sameWords: false,
}

export const fullRest = (): Ev => ({ id: uid(), dur: { base: 1, dots: 0 }, notes: [], full: true })
export const rest = (dur: Dur): Ev => ({ id: uid(), dur, notes: [] })
export const note = (p: Pitch & Pick<Note, 'spoken'>): Note => ({ id: uid('n'), step: p.step, alter: p.alter, octave: p.octave, ...(p.spoken && { spoken: true }) })
export const emptyMeasure = (staves: number): PartMeasure => ({ staves: Array.from({ length: staves }, () => [[fullRest()]]), chords: [] })

export function newPart(inst: Instrument, measures: number): Part {
  return {
    id: uid('p'),
    name: inst.name,
    abbr: inst.abbr,
    program: inst.program,
    percussion: inst.percussion,
    volume: 0.8,
    pan: 0,
    transpose: { ...(inst.transpose ?? { dia: 0, chrom: 0 }) },
    clefs: [...inst.clefs],
    spans: [],
    measures: Array.from({ length: measures }, () => emptyMeasure(inst.clefs.length)),
  }
}
export function newScore(o: { title?: string; composer?: string; measures?: number; meter?: Meter; fifths?: number; minor?: boolean; tempo?: number; instruments?: Instrument[]; pickup?: number } = {}): Score {
  const n = o.measures ?? 16
  const infos: MeasureInfo[] = Array.from({ length: n }, () => ({ id: uid('m') }))
  infos[0].meter = o.meter ?? { beats: 4, unit: 4 }
  infos[0].key = { fifths: o.fifths ?? 0, minor: o.minor }
  infos[0].tempo = o.tempo ?? 100
  if (o.pickup) infos[0].length = o.pickup
  infos[n - 1].barline = 'final'
  return {
    title: o.title ?? '',
    subtitle: '',
    composer: o.composer ?? '',
    lyricist: '',
    copyright: '',
    settings: { ...DEFAULT_SETTINGS },
    measures: infos,
    parts: (o.instruments ?? [instrument('Voice')]).map((i) => newPart(i, n)),
  }
}

// ---------- context lookups ----------
export function meterAt(s: Score, m: number): Meter {
  for (let i = Math.min(m, s.measures.length - 1); i >= 0; i--) if (s.measures[i].meter) return s.measures[i].meter!
  return { beats: 4, unit: 4 }
}
export function keyAt(s: Score, m: number): { fifths: number; minor?: boolean } {
  for (let i = Math.min(m, s.measures.length - 1); i >= 0; i--) if (s.measures[i].key) return s.measures[i].key!
  return { fifths: 0 }
}
export function tempoAt(s: Score, m: number): number {
  for (let i = Math.min(m, s.measures.length - 1); i >= 0; i--) if (s.measures[i].tempo) return s.measures[i].tempo!
  return 100
}
export const measureLen = (s: Score, m: number) => s.measures[m]?.length ?? meterTicks(meterAt(s, m))
/** Offset of the first tick inside the nominal bar (a pickup sits at the end of its bar). */
export const measureOffset = (s: Score, m: number) => Math.max(0, m === 0 ? meterTicks(meterAt(s, m)) - measureLen(s, m) : 0)
/** Printed number of a bar: an upbeat is not counted. */
export const barNumber = (s: Score, m: number) => m + (measureOffset(s, 0) ? 0 : 1)
/** Name of a range of bars */
export function barName(s: Score, a: number, b = a): string {
  if (a === b) return barNumber(s, a) ? `Bar ${barNumber(s, a)}` : 'Upbeat'
  return `Bars ${barNumber(s, a)}–${barNumber(s, b)}`
}
export function clefAt(p: Part, m: number, staff: number): ClefName {
  for (let i = m; i >= 0; i--) {
    const c = p.measures[i]?.clefs?.[staff]
    if (c) return c
  }
  return p.clefs[staff]
}

// ---------- event access ----------
export interface Pos extends Loc {
  m: number
  /** Index inside the voice */
  i: number
  tick: number
}
export function voiceOf(s: Score, l: Loc, m: number): Ev[] {
  return s.parts[l.part]?.measures[m]?.staves[l.staff]?.[l.voice] ?? []
}
export function* iterVoice(s: Score, l: Loc, fromM = 0): Generator<{ ev: Ev; pos: Pos; len: number }> {
  for (let m = fromM; m < s.measures.length; m++) {
    const len = measureLen(s, m)
    let tick = 0
    const v = voiceOf(s, l, m)
    for (let i = 0; i < v.length; i++) {
      const t = evTicks(v[i], len)
      yield { ev: v[i], pos: { ...l, m, i, tick }, len: t }
      tick += t
    }
  }
}
export interface Found {
  ev: Ev
  pos: Pos
  len: number
}
/** The grace note with this id */
export const graceNote = (e: Ev, id: string | undefined) => e.graces?.flatMap((g) => g.notes).find((n) => n.id === id)
/** The event with this id, or the one that has the note or grace note with this id. It is quicker if it still is where it was. */
export function findEvent(s: Score, id: string, was?: Pos): Found | undefined {
  if (was) {
    const ev = voiceOf(s, was, was.m)[was.i]
    if (ev?.id === id) return { ev, pos: was, len: evTicks(ev, measureLen(s, was.m)) }
  }
  for (let part = 0; part < s.parts.length; part++)
    for (let m = 0; m < s.measures.length; m++) {
      const pm = s.parts[part].measures[m]
      for (let staff = 0; staff < pm.staves.length; staff++)
        for (let voice = 0; voice < pm.staves[staff].length; voice++) {
          const v = pm.staves[staff][voice]
          const i = v.findIndex((e) => e.id === id || e.notes.some((n) => n.id === id) || !!graceNote(e, id))
          if (i >= 0) {
            const len = measureLen(s, m)
            let tick = 0
            for (let k = 0; k < i; k++) tick += evTicks(v[k], len)
            return { ev: v[i], pos: { part, staff, voice, m, i, tick }, len: evTicks(v[i], len) }
          }
        }
    }
}
/** Many events at once, in the order of the ids; far quicker than looking for each of them. */
export function findEvents(s: Score, ids: string[]): Found[] {
  if (ids.length < 3) return ids.map((i) => findEvent(s, i)).filter((x) => !!x)
  const want = new Map(ids.map((id, i) => [id, i]))
  const out: Found[] = []
  s.parts.forEach((p, part) =>
    p.measures.forEach((pm, m) => {
      const len = measureLen(s, m)
      pm.staves.forEach((st, staff) =>
        st.forEach((v, voice) => {
          let tick = 0
          v.forEach((ev, i) => {
            const t = evTicks(ev, len)
            const k = want.get(ev.id)
            if (k !== undefined) out[k] = { ev, pos: { part, staff, voice, m, i, tick }, len: t }
            tick += t
          })
        }),
      )
    }),
  )
  return out.filter((x) => !!x)
}
/** All staves from top to bottom */
export const staffList = (s: Score) => s.parts.flatMap((p, part) => p.clefs.map((_, staff) => ({ part, staff })))
export function findChord(s: Score, id: string) {
  for (let part = 0; part < s.parts.length; part++)
    for (let m = 0; m < s.measures.length; m++) {
      const c = s.parts[part].measures[m].chords.find((x) => x.id === id)
      if (c) return { chord: c, part, m }
    }
}
/** Event covering a tick in a voice. */
export function eventAt(s: Score, l: Loc, m: number, tick: number) {
  for (const x of iterVoice(s, l, m)) {
    if (x.pos.m > m) return
    if (tick < x.pos.tick + x.len) return x
  }
}
export function neighbour(s: Score, pos: Pos, dir: 1 | -1): { ev: Ev; pos: Pos } | undefined {
  const v = voiceOf(s, pos, pos.m)
  let { m, i } = pos
  i += dir
  let cur = v
  while (i < 0 || i >= cur.length) {
    m += dir
    if (m < 0 || m >= s.measures.length) return
    cur = voiceOf(s, pos, m)
    i = dir > 0 ? 0 : cur.length - 1
  }
  const len = measureLen(s, m)
  let tick = 0
  for (let k = 0; k < i; k++) tick += evTicks(cur[k], len)
  return { ev: cur[i], pos: { ...pos, m, i, tick } }
}
/** Ids of all events between two events of the same voice, inclusive. */
export function rangeIds(s: Score, a: string, b: string): string[] {
  const A = findEvent(s, a)
  const B = findEvent(s, b)
  if (!A || !B) return A ? [A.ev.id] : []
  if (A.pos.part !== B.pos.part || A.pos.staff !== B.pos.staff || A.pos.voice !== B.pos.voice) return [A.ev.id]
  const [lo, hi] = A.pos.m < B.pos.m || (A.pos.m === B.pos.m && A.pos.tick <= B.pos.tick) ? [A, B] : [B, A]
  const out: string[] = []
  for (const x of iterVoice(s, lo.pos, lo.pos.m)) {
    if (x.pos.m === lo.pos.m && x.pos.tick < lo.pos.tick) continue
    out.push(x.ev.id)
    if (x.ev.id === hi.ev.id) break
  }
  return out
}
/** Problems that would make a measure inconsistent; empty when the score is sound. */
export function validate(s: Score): string[] {
  const errs: string[] = []
  const ids = new Set<string>()
  s.parts.forEach((p, pi) => {
    if (p.measures.length !== s.measures.length) errs.push(`part ${pi}: ${p.measures.length} measures, expected ${s.measures.length}`)
    p.measures.forEach((pm, m) => {
      const len = measureLen(s, m)
      if (pm.staves.length !== p.clefs.length) errs.push(`part ${pi} m${m + 1}: staff count`)
      pm.staves.forEach((st, si) =>
        st.forEach((v, vi) => {
          const sum = v.reduce((a, e) => a + evTicks(e, len), 0)
          if ((vi === 0 || v.length) && sum !== len) errs.push(`part ${pi} m${m + 1} staff ${si + 1} voice ${vi + 1}: ${sum / 10080} quarters, expected ${len / 10080}`)
          for (const e of v) {
            if (ids.has(e.id)) errs.push(`duplicate id ${e.id}`)
            ids.add(e.id)
            if (!e.full && !(durTicks(e.dur) > 0)) errs.push(`bad duration ${e.id}`)
          }
        }),
      )
    })
  })
  return errs
}
/** A score without a single note */
export const isEmpty = (s: Score) => !s.parts.some((p) => p.measures.some((m) => m.staves.some((st) => st.some((v) => v.some((e) => e.notes.length)))))
