/** Tablature: the string and fret for each note of a part. Follows from the notes, except for strings chosen by hand. */
import { TUNINGS } from './chords'
import { evTicks } from './duration'
import { midiOf, nameOf, spellPc } from './pitch'
import { measureLen } from './score'
import { slashAt } from './slash'
import { PPQ, type Ev, type Fretted, type Note, type Part, type Play, type Score } from './types'

/** Open strings from the bottom line to the top line, and the number of frets */
export const FRETTED: Record<Fretted, { name: string; open: number[]; frets: number }> = {
  guitar: { name: 'Guitar', open: TUNINGS.guitar, frets: 22 },
  bass: { name: 'Bass', open: [28, 33, 38, 43], frets: 22 },
  ukulele: { name: 'Ukulele', open: TUNINGS.ukulele, frets: 15 },
}
export interface Fret {
  /** 1 is the top line */
  string: number
  fret: number
}
export interface Tab {
  kind: Fretted
  /** Open strings from the bottom line up, with the capo */
  open: number[]
  capo: number
  /** Shown without the notes */
  only: boolean
  /** By note id */
  frets: Map<string, Fret>
  /** Notes without a number of their own: tied to the one before, or the same in another voice */
  held: Set<string>
  /** Semitones by which all notes are moved to suit the instrument, in octaves */
  shift: number
  /** Notes that cannot be played */
  outside: Set<string>
  signs: Sign[]
}
/** Id of the number of a note or event on the page */
export const tabId = (id: string) => 'tb-' + id
/** Id of the articulations of an event in tablature that stands alone */
export const articId = (id: string) => 'tar-' + id
/** The tablature a part shows. Drums and piano staves have none. */
export const tabKind = (p: Part): Fretted | undefined => (p.percussion || p.clefs.length > 1 ? undefined : p.tab)
/** The instrument a part is probably played on */
export const guessKind = (s: Score, p: Part): Fretted => (p.tuning ? neckOf(p.tuning).kind : p.program >= 32 && p.program < 40 ? 'bass' : /uku/i.test(p.name) || s.settings.tuning === 'ukulele' ? 'ukulele' : 'guitar')
/** Known tunings, the usual one first */
export const TUNED: Record<Fretted, [string, number[]][]> = {
  guitar: [
    ['Standard', FRETTED.guitar.open],
    ['Drop D', [38, 45, 50, 55, 59, 64]],
    ['Half step down', [39, 44, 49, 54, 58, 63]],
    ['Whole step down', [38, 43, 48, 53, 57, 62]],
    ['Drop C', [36, 43, 48, 53, 57, 62]],
    ['DADGAD', [38, 45, 50, 55, 57, 62]],
    ['Open D', [38, 45, 50, 54, 57, 62]],
    ['Open G', [38, 43, 50, 55, 59, 62]],
    ['7 strings', [35, 40, 45, 50, 55, 59, 64]],
  ],
  bass: [
    ['Standard', FRETTED.bass.open],
    ['Drop D', [26, 33, 38, 43]],
    ['Half step down', [27, 32, 37, 42]],
    ['Whole step down', [26, 31, 36, 41]],
    ['5 strings', [23, 28, 33, 38, 43]],
    ['5 strings, high C', [28, 33, 38, 43, 48]],
    ['6 strings', [23, 28, 33, 38, 43, 48]],
  ],
  ukulele: [
    ['Standard', FRETTED.ukulele.open],
    ['Low G', [55, 60, 64, 69]],
    ['A whole step higher', [69, 62, 66, 71]],
    ['Baritone', [50, 55, 59, 64]],
  ],
}
const same = (a: number[], b: number[]) => a.join() === b.join()
/** Open strings of a part, without the capo */
export const openOf = (p: Part, kind: Fretted): number[] => p.tuning ?? FRETTED[kind].open
export const tuningName = (kind: Fretted, open: number[]) => TUNED[kind].find(([, o]) => same(o, open))?.[0]
/** Open strings of the chord diagrams: those of the tablature for the same instrument, if there is one */
export function diagramStrings(s: Score): number[] {
  const kind = s.settings.tuning
  return s.parts.find((p) => tabKind(p) === kind)?.tuning ?? FRETTED[kind].open
}
/** Chord shapes chosen by hand go when a string they use is tuned otherwise. */
export function keepShapes(s: Score, change: () => void) {
  const before = diagramStrings(s)
  change()
  const now = diagramStrings(s)
  if (same(before, now)) return
  for (const p of s.parts)
    for (const m of p.measures)
      for (const c of m.chords)
        if (c.voicing?.frets.length === before.length && (now.length !== before.length || c.voicing.frets.some((f, i) => f >= 0 && now[i] !== before[i]))) delete c.voicing
}
/** Names of the strings from the bottom line up. Strings tuned down get flats. */
export function stringNames(open: number[]): string[] {
  const flats = open.some((o) => [3, 8, 10].includes(o % 12))
  return open.map((o) => nameOf(spellPc(o, flats ? -3 : 0)))
}
/** What the player has to know before the first note, unless the strings are tuned as usual */
export function tuningText(p: Part): string | undefined {
  const kind = tabKind(p)
  if (!kind || !p.tuning) return
  const name = tuningName(kind, p.tuning)
  return `${name ? `${name}: ` : 'Tuning: '}${stringNames(p.tuning).join(' ')}`
}
/** The instrument with these open strings. If `raised`, usual strings that all sound higher are taken for a capo. */
export function neckOf(open: number[], raised = false): { kind: Fretted; open: number[]; capo: number } {
  if (!open.length) return { kind: 'guitar', open: FRETTED.guitar.open, capo: 0 }
  const kinds = Object.keys(TUNED) as Fretted[]
  const known = kinds.find((k) => tuningName(k, open))
  if (known) return { kind: known, open, capo: 0 }
  if (raised)
    for (const kind of kinds)
      for (const [, o] of TUNED[kind]) {
        const capo = open[0] - o[0]
        if (capo > 0 && capo < 8 && same(open, o.map((x) => x + capo))) return { kind, open: o, capo }
      }
  return { kind: open.length === 4 ? (Math.min(...open) > 40 ? 'ukulele' : 'bass') : Math.max(...open) < 56 ? 'bass' : 'guitar', open, capo: 0 }
}

/** The notes to which others lead with a hammer-on or a slide, by the id of the first; with `all`, those to which they could lead */
export function landings(s: Score, part: number, all = false): Map<string, Note> {
  const out = new Map<string, Note>()
  const p = s.parts[part]
  for (let voice = 0; voice < 4; voice++) {
    // notes one after the other; slashes and bars without the voice are in between
    const row = p.measures.flatMap((pm, m) => {
      const v = pm.staves[0][voice]
      return v?.length && !slashAt(s, part, 0, m) ? v.flatMap((e) => [...(e.graces ?? []).map((g) => g.notes), e.notes]) : [[]]
    })
    row.forEach((notes, i) => {
      const taken = new Set<string>()
      for (const n of notes) {
        if (n.spoken) continue
        if (!all && n.play !== 'hammer' && n.play !== 'slide') continue
        let k = i
        for (let last: Note | undefined = n; last?.tie; ) {
          last = row[k + 1]?.find((x) => midiOf(x) === midiOf(n))
          if (last) k++
        }
        const far = (x: Note) => Math.abs(midiOf(x) - midiOf(n))
        const to = (row[k + 1] ?? []).filter((x) => !x.spoken && far(x) > 0 && far(x) <= 12 && !taken.has(x.id)).sort((a, b) => far(a) - far(b))[0]
        if (!to) continue
        taken.add(to.id)
        out.set(n.id, to)
      }
    })
  }
  return out
}
export interface Sign {
  /** The note that has the sign, and the one it leads to */
  id: string
  to?: string
  /** Hammer-on, pull-off, slide, or a bend by so many semitones */
  kind: 'H' | 'P' | 'S' | 1 | 2 | 3
}
/** How the notes are played, as far as both notes of a pair are on the same string */
function signsOf(s: Score, part: number, frets: Map<string, Fret>, lands: Map<string, Note>): Sign[] {
  return notesOf(s.parts[part]).flatMap((n): Sign[] => {
    const a = n.play && frets.get(n.id)
    if (!a) return []
    if (typeof n.play === 'number') return [{ id: n.id, kind: n.play }]
    const to = lands.get(n.id)
    const b = to && frets.get(to.id)
    if (!b || a.string !== b.string) return []
    return [{ id: n.id, to: to.id, kind: n.play === 'slide' ? 'S' : b.fret > a.fret ? 'H' : 'P' }]
  })
}

interface Pressed {
  id: string
  midi: number
  string?: number
}
interface Hit {
  at: number
  notes: Pressed[]
}
interface Shape {
  frets: (Fret & { id: string })[]
  /** Lowest and highest fret that is pressed, 0 when all strings are open */
  lo: number
  hi: number
  cost: number
}
interface State {
  shape: Shape
  /** Fret of the first finger */
  pos: number
  cost: number
  from?: State
}

/** What is struck when, and which notes are held from the ones before */
function collect(s: Score, part: number) {
  const hits = new Map<number, Hit>()
  const held = new Map<string, string>()
  const p = s.parts[part]
  const chrom = p.transpose.chrom
  const add = (at: number, n: Note) => {
    // spoken notes are not played
    if (n.spoken) return
    const h = hits.get(at) ?? { at, notes: [] }
    hits.set(at, h)
    // two voices on the same note need one number
    const twin = h.notes.find((x) => x.midi === midiOf(n) + chrom)
    if (twin) held.set(n.id, twin.id)
    else h.notes.push({ id: n.id, midi: midiOf(n) + chrom, string: n.string })
  }
  let start = 0
  let before: (Ev | undefined)[] = []
  p.measures.forEach((pm, m) => {
    const len = measureLen(s, m)
    const last: typeof before = []
    if (!slashAt(s, part, 0, m))
      pm.staves[0].forEach((v, vi) => {
        let prev = before[vi]
        let t = start
        for (const e of v) {
          e.graces?.forEach((g, i, all) => g.notes.forEach((n) => add(t - all.length + i, n)))
          for (const n of e.notes) {
            const from = prev?.notes.find((x) => x.tie && midiOf(x) === midiOf(n))
            if (from) held.set(n.id, from.id)
            else add(t, n)
          }
          t += evTicks(e, len)
          prev = e
        }
        last[vi] = prev
      })
    before = last
    start += len
  })
  return { hits: [...hits.values()].sort((a, b) => a.at - b.at), held }
}

/** All ways to play notes at once, best first */
function shapes(notes: Pressed[], open: number[], max: number): Shape[] {
  const taken = new Set<number>()
  const fixed = notes.map((n) => {
    const f = n.string && n.midi - open[open.length - n.string]
    if (!n.string || f === undefined || !(f >= 0 && f <= max) || taken.has(n.string)) return
    taken.add(n.string)
    return n.string
  })
  const find = (stretch: number) => {
    const out: Shape[] = []
    const place = (i: number, frets: Shape['frets'], lo: number, hi: number) => {
      if (i === notes.length) return void out.push({ frets, lo, hi, cost: effort(frets, lo, open) })
      for (let string = 1; string <= open.length; string++) {
        const fret = notes[i].midi - open[open.length - string]
        if (fret < 0 || fret > max || (fixed[i] ? fixed[i] !== string : taken.has(string)) || frets.some((f) => f.string === string)) continue
        const [a, b] = fret ? [lo ? Math.min(lo, fret) : fret, Math.max(hi, fret)] : [lo, hi]
        if (b - a <= stretch) place(i + 1, [...frets, { id: notes[i].id, string, fret }], a, b)
      }
    }
    place(0, [], 0, 0)
    return out.sort((a, b) => a.cost - b.cost).slice(0, 30)
  }
  const near = find(4)
  return near.length || !taken.size ? near : find(max)
}
function effort(frets: Fret[], lo: number, open: number[]): number {
  let c = 0
  for (const f of frets) c += 0.03 * f.fret
  // the fourth string of a ukulele sounds high, melodies leave it out
  if (open[0] > open[1] && frets.length === 1 && frets[0].string === open.length) c += 0.5
  const pressed = frets.filter((f) => f.fret)
  // one finger can hold down several strings at the lowest fret
  if (pressed.length - Math.max(0, pressed.filter((f) => f.fret === lo).length - 1) > 4) c += 3
  const at = frets.map((f) => f.string)
  return c + 0.2 * (Math.max(...at) - Math.min(...at) + 1 - at.length)
}
/** Leaves out inner notes until the rest can be played. */
function playable(notes: Pressed[], open: number[], max: number): Shape[] {
  let list = notes.filter((n) => open.some((o) => n.midi >= o && n.midi <= o + max)).sort((a, b) => b.midi - a.midi)
  while (list.length) {
    if (list.length <= open.length) {
      const all = shapes(list, open, max)
      if (all.length) return all
    }
    const mid = Math.floor(list.length / 2)
    list = list.filter((_, i) => i !== mid)
  }
  return []
}

/** Frets for a part, as low on the neck as the hand can stay without jumping about. */
export function tabOf(s: Score, part: number): Tab | undefined {
  const kind = s.parts[part] && tabKind(s.parts[part])
  if (!kind) return
  const capo = kind === 'bass' ? 0 : s.settings.capo
  const open = openOf(s.parts[part], kind).map((o) => o + capo)
  const max = FRETTED[kind].frets - capo
  const { hits, held } = collect(s, part)
  const all = hits.flatMap((h) => h.notes)
  // guitars read a plain treble clef an octave lower, basses two; other octaves only help where notes would be missing
  const p = s.parts[part]
  const usual = p.clefs[0] !== 'G' || p.transpose.chrom ? 0 : { guitar: -12, bass: -24, ukulele: 0 }[kind]
  const lost = (by: number) => all.filter((n) => !open.some((o) => n.midi + by >= o && n.midi + by <= o + max)).length / (all.length || 1) + (0.15 * Math.abs(by - usual)) / 12
  const shift = [0, -12, 12, -24, 24, -36, 36].reduce((a, b) => (lost(b) < lost(a) ? b : a))
  const lands = landings(s, part)
  // both notes of a hammer-on are played on one string
  const before = new Map([...lands].map(([id, to]) => [to.id, held.get(id) ?? id]))
  let states: State[] = [{ shape: { frets: [], lo: 0, hi: 0, cost: 0 }, pos: 1, cost: 0 }]
  let last = 0
  for (const h of hits) {
    const list = playable(h.notes.map((n) => ({ ...n, midi: n.midi + shift })), open, max)
    if (!list.length) continue
    // there is more time to move after long notes
    const hurry = Math.min(2, Math.max(0.4, PPQ / Math.max(1, h.at - last)))
    last = h.at
    const next: State[] = []
    for (const shape of list) {
      const pairs = shape.frets.flatMap((f) => (before.has(f.id) ? [{ string: f.string, id: before.get(f.id)! }] : []))
      const places = shape.lo ? Array.from({ length: Math.max(1, shape.lo - Math.max(1, shape.hi - 4) + 1) }, (_, i) => shape.lo - i) : [...new Set(states.map((q) => q.pos))]
      for (const pos of places) {
        const own = shape.cost + 0.15 * (pos - 1) + (shape.hi > pos + 3 ? 0.8 : 0) + (pos > 4 ? 0.6 * shape.frets.filter((f) => !f.fret).length : 0)
        let from = states[0]
        let cost = Infinity
        for (const q of states) {
          const c = q.cost + (q.pos === pos ? 0 : (0.5 + 0.3 * Math.abs(q.pos - pos)) * hurry) + (q.shape.frets.length ? 0.04 * Math.abs(q.shape.frets[0].string - shape.frets[0].string) : 0) + 6 * pairs.filter((x) => q.shape.frets.some((f) => f.id === x.id && f.string !== x.string)).length
          if (c < cost) [from, cost] = [q, c]
        }
        next.push({ shape, pos, cost: cost + own, from })
      }
    }
    states = next
  }
  const frets = new Map<string, Fret>()
  for (let q: State | undefined = states.reduce((a, b) => (b.cost < a.cost ? b : a)); q; q = q.from) for (const { id, string, fret } of q.shape.frets) frets.set(id, { string, fret })
  const outside = new Set(all.filter((n) => !frets.has(n.id)).map((n) => n.id))
  for (const [id, from] of held) {
    const f = frets.get(from)
    if (f) frets.set(id, f)
  }
  return { kind, open, capo, only: !!s.parts[part].tabOnly, frets, held: new Set(held.keys()), shift, outside, signs: signsOf(s, part, frets, lands) }
}

/** All places on the neck for a note, from the top string down */
export function placesOf(s: Score, part: number, tab: Tab, n: Note): Fret[] {
  const midi = midiOf(n) + s.parts[part].transpose.chrom + tab.shift
  const max = FRETTED[tab.kind].frets - tab.capo
  return tab.open.map((o, i) => ({ string: tab.open.length - i, fret: midi - o })).filter((f) => f.fret >= 0 && f.fret <= max).reverse()
}
/** Plays a note on a chosen string, or on the one that suits best. Other notes struck with it make way. */
export function setString(s: Score, part: number, id: string, string: number | undefined) {
  const { hits, held } = collect(s, part)
  let head = id
  while (held.has(head)) head = held.get(head)!
  const struck = new Set(hits.find((h) => h.notes.some((n) => n.id === head))?.notes.map((n) => n.id))
  for (const n of notesOf(s.parts[part]))
    if (n.id === head && string) n.string = string
    else if (n.id === head || (struck.has(n.id) && n.string === string)) delete n.string
}
/** Puts a sign on a note, at the start if it is tied */
export function setPlay(s: Score, part: number, id: string, play: Play | undefined) {
  const { held } = collect(s, part)
  let head = id
  while (held.has(head)) head = held.get(head)!
  for (const n of notesOf(s.parts[part]))
    if (n.id === head && play) n.play = play
    else if (n.id === head || n.id === id) delete n.play
}
/** Turns tablature on or off; strings chosen for another instrument, and its tuning, mean nothing on this one. */
export function setTab(p: Part, kind: Fretted | undefined, only = false) {
  if (p.tab && kind && p.tab !== kind) for (const n of notesOf(p)) delete n.string
  if (p.tuning && kind && (p.tab ?? neckOf(p.tuning).kind) !== kind) delete p.tuning
  if (kind) p.tab = kind
  else delete p.tab
  if (kind && only) p.tabOnly = true
  else delete p.tabOnly
}
/** Tunes the strings. Chosen strings count from the top line, so they stay when a low string is added. */
export function setTuning(p: Part, open: number[] | undefined) {
  if (p.tab && open && !same(open, FRETTED[p.tab].open)) p.tuning = [...open]
  else delete p.tuning
}
const notesOf = (p: Part) => p.measures.flatMap((pm) => pm.staves.flat(2).flatMap((e) => [...e.notes, ...(e.graces ?? []).flatMap((g) => g.notes)]))
