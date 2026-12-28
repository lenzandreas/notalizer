/** Tablature: strings and signs for playing. */
import { findChord, findEvent } from '../../model/score'
import { slashAt } from '../../model/slash'
import { guessKind, keepShapes, landings, placesOf, setPlay, setString, setTab, setTuning, tabKind, tabOf } from '../../model/tab'
import type { Fretted, Play } from '../../model/types'
import { edit } from './history'
import { noteId, selEvent, sounding } from './selection'
import { state, toast } from './state'

/** The part of the selection */
const partOfSel = (s = state) => (s.sel.kind === 'chord' ? findChord(s.score, s.sel.id)?.part : (selEvent(s)?.pos ?? s.caret)?.part) ?? s.viewPart ?? 0
export function showTab(part: number, kind: Fretted | undefined, only = false) {
  edit((d) => keepShapes(d, () => setTab(d.parts[part], kind, only)))
}
export function tune(part: number, open: number[] | undefined) {
  edit((d) => keepShapes(d, () => setTuning(d.parts[part], open)), { key: 'tune-' + part })
}
/** Tablature below the notes, then alone, then none */
export function toggleTab() {
  const part = partOfSel()
  const p = state.score.parts[part]
  if (p.percussion || p.clefs.length > 1) return toast(p.percussion ? 'Drums have no tablature.' : 'Tablature is only for instruments with one staff.')
  showTab(part, p.tab && p.tabOnly ? undefined : (p.tab ?? guessKind(state.score, p)), !!p.tab && !p.tabOnly)
}
/** Where a note is played now */
export function fretOf(id: string) {
  const f = findEvent(state.score, id)
  return f && tabOf(state.score, f.pos.part)?.frets.get(id)
}
/** Plays a note on another string, if it can be played there; without a string, on the one that suits best */
export function putString(id: string, string?: number) {
  const f = findEvent(state.score, id)
  const tab = f && tabOf(state.score, f.pos.part)
  const n = f && [...f.ev.notes, ...(f.ev.graces ?? []).flatMap((g) => g.notes)].find((x) => x.id === id)
  if (!tab || !n || (string && !placesOf(state.score, f.pos.part, tab, n).some((p) => p.string === string))) return
  edit((d) => setString(d, f.pos.part, id, string), { key: 'string-' + id })
}
/** Hammer-on, slide or bend; the same sign again takes it away */
export function putPlay(id: string, play: Play | undefined) {
  const f = findEvent(state.score, id)
  if (f) edit((d) => setPlay(d, f.pos.part, id, play), { key: 'play-' + id })
}
/** The one note in tablature that is meant */
function tabNote() {
  const f = state.sel.kind === 'ev' && state.sel.a === state.sel.b ? selEvent() : undefined
  if (!f?.ev.notes.length || slashAt(state.score, f.pos.part, f.pos.staff, f.pos.m)) return toast('Select a note first.')
  const { part } = f.pos
  if (!tabKind(state.score.parts[part])) return toast('Press I to show tablature first.')
  const list = sounding(f.ev, noteId())
  if (list[0].spoken) return toast('Spoken notes are not played on a string.')
  if (list.length > 1) return toast('Click one note of the chord first.')
  return { part, note: list[0] }
}
/** The next sign for playing, and none in the end */
export function nextPlay() {
  const t = tabNote()
  if (!t) return
  const { held } = tabOf(state.score, t.part)!
  if (held.has(t.note.id)) return toast('Select the note where the tie starts.')
  const list: (Play | undefined)[] = [...(landings(state.score, t.part, true).has(t.note.id) ? (['hammer', 'slide'] as const) : []), 1, 2, 3, undefined]
  putPlay(t.note.id, list[(list.indexOf(t.note.play) + 1) % list.length])
}
/** The same note on the next string, round and round */
export function nextString(dir: 1 | -1) {
  const t = tabNote()
  if (!t) return
  const { part, note: n } = t
  const tab = tabOf(state.score, part)!
  const places = placesOf(state.score, part, tab, n)
  if (places.length < 2) return toast(places.length ? 'This note can only be played on this string.' : 'This note is out of reach.')
  const at = places.findIndex((p) => p.string === tab.frets.get(n.id)?.string)
  putString(n.id, places[(at + dir + places.length) % places.length].string)
}
