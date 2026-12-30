/** The field for lyrics and chord names. */
import { player } from '../../audio/player'
import { parseChord } from '../../model/chords'
import * as E from '../../model/edit'
import { beatTicks, isCompound } from '../../model/duration'
import { alreadySplit, cleanWords, isDecoration, toSyllables } from '../../model/lyrics'
import { findChord, findEvent, measureLen, measureOffset, meterAt } from '../../model/score'
import { hiddenIds } from '../../model/slash'
import { dropAt, putAt, shiftWords, wordAt } from '../../model/song-text'
import { languageOf } from '../../model/syllables'
import { PPQ, type Score } from '../../model/types'
import { lineAt, nextSung, sungLine, voiceWithWords } from '../../model/verses'
import { edit } from './history'
import { selEvent } from './selection'
import { set, state, toast } from './state'

/** Changes words on the notes, and says so if some have lost their note at the end. */
function editWords(fn: (d: Score) => void) {
  const { after: old = '' } = state.score
  edit(fn)
  const { after = '' } = state.score
  if (after === old || !after.endsWith(old)) return
  const words = after.slice(0, after.length - old.length).trim().replace(/\s+/g, ' ')
  toast(`No note is left for “${words.length > 60 ? `${words.slice(0, 60).replace(/\s+\S*$/, '')} …` : words}”. It stands after the music now.`)
}
/** Changes the text after the music. */
export const setAfter = (text: string) =>
  edit((d) => {
    if (text.trim()) d.after = text
    else delete d.after
  }, { key: 'after' })
/** Opens the field for words at the selected note. Without a verse, it is the one that belongs to the ending there. */
export function startLyrics(verse?: number) {
  const f = selEvent()
  const hidden = hiddenIds(state.score)
  // nothing is selected: the part that is shown, or the one with the words
  const l = f?.pos ?? (state.viewPart === null ? voiceWithWords(state.score) : undefined) ?? { part: state.viewPart ?? 0, staff: 0, voice: 0 }
  const bars = state.score.parts[l.part].measures.slice(f && hidden.has(f.ev.id) ? f.pos.m : 0)
  const first = () => bars.flatMap((m) => m.staves[l.staff][l.voice] ?? []).find((e) => e.notes.length && !hidden.has(e.id))
  const start = f?.ev.notes.length && !hidden.has(f.ev.id) ? f.ev : first()
  if (!start) return toast('Lyrics need notes to attach to.')
  const at = findEvent(state.score, start.id)!
  set({ entry: { kind: 'lyric', ev: start.id, verse: sungLine(state.score, at.pos, start.id, verse ?? (start.lyrics?.[0] ? 0 : lineAt(state.score, at.pos.m))) }, write: false, ...(!state.entry && { insert: false }), sel: { kind: 'ev', a: start.id, b: start.id } })
}
export function startChord() {
  const s = state
  if (s.sel.kind === 'chord') {
    const f = findChord(s.score, s.sel.id)
    if (f) return set({ entry: { kind: 'chord', part: f.part, m: f.m, tick: f.chord.tick } })
  }
  const f = selEvent()
  const c = f ? { part: f.pos.part, m: f.pos.m, tick: f.pos.tick } : { part: s.caret?.part ?? 0, m: s.caret?.m ?? 0, tick: s.caret?.tick ?? 0 }
  set({ entry: { kind: 'chord', ...c }, write: false })
}
/** Commits the text of the open chord or lyric field. Returns false when it is not a chord. */
export function commitEntry(text: string): boolean {
  const e = state.entry
  if (!e || e.kind === 'after') return true
  if (e.kind === 'chord') {
    const t = text.trim()
    const old = state.score.parts[e.part]?.measures[e.m]?.chords.find((c) => c.tick === e.tick)
    if (!t) {
      if (old) edit((d) => void E.putChord(d, e.part, e.m, e.tick, null))
      return true
    }
    const c = parseChord(t)
    if (!c) return false
    if (old && JSON.stringify([old.root, old.kind, old.bass]) === JSON.stringify([c.root, c.kind, c.bass])) return true
    edit((d) => void E.putChord(d, e.part, e.m, e.tick, c))
    player.previewChord(state.score, e.part, c)
    return true
  }
  const at = findEvent(state.score, e.ev)
  if (!at) return true
  const cur = wordAt(state.score, at.pos, e.ev, e.verse)
  let ok = true
  const t = text.trim()
  const m = /^(.*?)([-_]?)$/.exec(t)!
  if ((cur?.text ?? '') === m[1] && !m[2]) return true
  if (!m[1] && m[2] === '-') return true
  editWords((d) => {
    // the sign for a note without a word keeps its place, a word that was deleted does not
    if (!m[1] && !m[2]) dropAt(d, at.pos, e.ev, e.verse)
    else ok = putAt(d, at.pos, e.ev, e.verse, [m[1] ? { text: m[1], syl: m[2] === '-' ? 'begin' : 'single' } : null], state.insert && !!cur?.text) || !m[1]
  })
  if (!ok) toast('This note has no place in the lyrics. Please select it again.', true)
  return true
}
/** Several words at once, one syllable for each note from the open field on; they push the later ones back or replace them. */
export function pasteWords(text: string) {
  const e = state.entry
  const at = e?.kind === 'lyric' ? findEvent(state.score, e.ev) : undefined
  if (e?.kind !== 'lyric' || !at) return
  const lines = cleanWords(text).split('\n').filter((x) => !isDecoration(x))
  const lang = alreadySplit(text) || text.includes('_') ? undefined : (languageOf(text) ?? 'en')
  const cells = lines.flatMap((x) => toSyllables(x, lang))
  let here: { ev: string; line: number } | undefined = { ev: e.ev, line: e.verse }
  editWords((d) => putAt(d, at.pos, e.ev, e.verse, cells, state.insert))
  for (let i = 0; i < cells.length && here; i++) here = nextSung(state.score, at.pos, here.ev, here.line, 1)
  set({ entry: here && { ...e, ev: here.ev, verse: here.line }, ...(here && { sel: { kind: 'ev', a: here.ev, b: here.ev } }) })
}
/** Moves the words from a note on by one note. */
export function moveWords(id: string, verse: number, dir: 1 | -1) {
  const f = findEvent(state.score, id)
  if (!f) return
  let ok = false
  editWords((d) => void (ok = shiftWords(d, f.pos, id, sungLine(d, f.pos, id, verse), dir)))
  if (!ok) toast(dir > 0 ? 'This note has no word of its own.' : 'The note before already has a word.')
}
/** Moves the lyric field to the next/previous note, in the order they are sung: after a repeat it goes on with the next verse. */
export function lyricStep(dir: 1 | -1) {
  const e = state.entry
  if (e?.kind !== 'lyric') return
  const f = findEvent(state.score, e.ev)
  const hidden = hiddenIds(state.score)
  const n = f && nextSung(state.score, f.pos, e.ev, e.verse, dir, (id) => hidden.has(id))
  if (!n) return set({ entry: undefined })
  set({ entry: { ...e, ev: n.ev, verse: n.line }, sel: { kind: 'ev', a: n.ev, b: n.ev } })
}
export function chordStep(dir: 1 | -1, unit: 'beat' | 'measure') {
  const e = state.entry
  if (e?.kind !== 'chord') return
  const s = state.score
  if (unit === 'measure') {
    const m = e.m + dir
    if (m < 0 || m >= s.measures.length) return set({ entry: undefined })
    return set({ entry: { ...e, m, tick: 0 } })
  }
  // beats are counted from the bar line, also in an upbeat
  const next = (m: number, tick: number) => {
    const meter = meterAt(s, m)
    const beat = isCompound(meter) ? beatTicks(meter) : Math.min(PPQ, beatTicks(meter))
    const off = measureOffset(s, m)
    return (dir > 0 ? Math.floor((tick + off) / beat) + 1 : Math.ceil((tick + off) / beat) - 1) * beat - off
  }
  let { m } = e
  let tick = next(m, e.tick)
  if (tick >= measureLen(s, m)) {
    m++
    tick = 0
  } else if (dir < 0 && e.tick <= 0) {
    if (--m >= 0) tick = next(m, measureLen(s, m))
  }
  if (m < 0 || m >= s.measures.length) return set({ entry: undefined })
  tick = Math.max(0, tick)
  set({ entry: { ...e, m, tick } })
}
