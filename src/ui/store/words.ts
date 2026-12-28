/** The field for lyrics and chord names. */
import { player } from '../../audio/player'
import { parseChord } from '../../model/chords'
import * as E from '../../model/edit'
import { beatTicks, isCompound } from '../../model/duration'
import { alreadySplit, readWords, sung } from '../../model/lyrics'
import { lineNotes } from '../../model/passes'
import { findChord, findEvent, measureLen, measureOffset, meterAt } from '../../model/score'
import { hiddenIds } from '../../model/slash'
import { languageOf } from '../../model/syllables'
import { PPQ, type Loc, type Score } from '../../model/types'
import { lineAt, nextSung, shiftWords, verseText } from '../../model/verses'
import { edit } from './history'
import { selEvent } from './selection'
import { set, state, toast } from './state'

/** Words that lost their place at the end */
const sayLost = (list: (string | undefined)[]) => {
  const lost = list.filter(Boolean)
  if (lost.length) toast(`There was no free note up to the end, so “${lost.join(' ')}” is gone from there.`)
}
/** Opens the field for words at the selected note. Without a verse, it is the one that belongs to the ending there. */
export function startLyrics(verse?: number) {
  const f = selEvent()
  const hidden = hiddenIds(state.score)
  const start = f?.ev.notes.length && !hidden.has(f.ev.id) ? f.ev : state.score.parts[f?.pos.part ?? 0].measures.slice(f && hidden.has(f.ev.id) ? f.pos.m : 0).flatMap((m) => m.staves[0][0]).find((e) => e.notes.length && !hidden.has(e.id))
  if (!start) return toast('Lyrics need notes to attach to.')
  const at = findEvent(state.score, start.id)!
  set({ entry: { kind: 'lyric', ev: start.id, verse: verse ?? (start.lyrics?.[0] ? 0 : lineAt(state.score, at.pos.m)) }, write: false, ...(!state.entry && { insert: false }), sel: { kind: 'ev', a: start.id, b: start.id } })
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
  if (!e) return true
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
  const cur = at?.ev.lyrics?.[e.verse]
  const m = /^(.*?)([-_]?)$/.exec(text.trim())!
  if ((cur?.text ?? '') === m[1] && !m[2] && (m[1] || !cur)) return true
  let lost: string | undefined
  edit((d) => {
    const push = state.insert && !!cur?.text && !!m[1]
    const prev = cur?.syl ?? 'single'
    // a new syllable goes on with the word before it if that is open
    const was = push ? openBefore(d, at!.pos, e.ev, e.verse) : prev === 'middle' || prev === 'end'
    if (push) lost = shiftWords(d, at!.pos, e.ev, e.verse, 1)?.lost
    E.setLyric(d, e.ev, e.verse, m[1] ? { text: m[1], syl: m[2] === '-' ? (was ? 'middle' : 'begin') : was ? 'end' : 'single' } : null)
  })
  sayLost([lost])
  return true
}
/** Whether the word before a note goes on */
function openBefore(s: Score, l: Loc, ev: string, verse: number): boolean {
  const notes = lineNotes(s, l, verse)
  const last = notes.slice(0, notes.findIndex((n) => n.ev.id === ev)).findLast((n) => n.ev.lyrics?.[verse])?.ev.lyrics![verse]
  return last?.syl === 'begin' || last?.syl === 'middle'
}
/** Several words at once, one syllable for each note from the open field on; they push the later ones back or replace them. */
export function pasteWords(text: string) {
  const e = state.entry
  const at = e?.kind === 'lyric' ? findEvent(state.score, e.ev) : undefined
  if (e?.kind !== 'lyric' || !at) return
  const { stanzas } = readWords(text)
  const before = verseText(state.score, at.pos, e.verse)
  const lang = alreadySplit(text) ? undefined : (languageOf(`${before} ${stanzas.flat().join(' ')}`) ?? 'en')
  const words = sung(stanzas.flat(), lang)
  const hidden = hiddenIds(state.score)
  let here: { ev: string; line: number } | undefined = { ev: e.ev, line: e.verse }
  const lost: (string | undefined)[] = []
  let left = 0
  edit((d) => {
    for (const w of words) {
      if (!here) {
        left++
        continue
      }
      if (state.insert && findEvent(d, here.ev)?.ev.lyrics?.[here.line]) lost.unshift(shiftWords(d, at.pos, here.ev, here.line, 1)?.lost)
      E.setLyric(d, here.ev, here.line, { text: w.text, syl: w.syl })
      for (let i = 0; i <= w.held && here; i++) here = nextSung(d, at.pos, here.ev, here.line, 1, (id) => hidden.has(id))
    }
  })
  sayLost(lost)
  if (left) toast(`${left} syllables did not fit on the notes.`)
  set({ entry: here && { ...e, ev: here.ev, verse: here.line }, ...(here && { sel: { kind: 'ev', a: here.ev, b: here.ev } }) })
}
/** Moves the words from a note on by one note. */
export function moveWords(id: string, verse: number, dir: 1 | -1) {
  const f = findEvent(state.score, id)
  if (!f) return
  let r: ReturnType<typeof shiftWords>
  edit((d) => void (r = shiftWords(d, f.pos, id, verse, dir)))
  if (!r) return toast(dir > 0 ? 'This note has no word of its own.' : 'The note before already has a word.')
  sayLost([r.lost])
}
/** Moves the lyric field to the next/previous note, in the order they are sung: after a repeat it goes on with the next verse. */
export function lyricStep(dir: 1 | -1, hyphen: boolean) {
  const e = state.entry
  if (e?.kind !== 'lyric') return
  const f = findEvent(state.score, e.ev)
  const hidden = hiddenIds(state.score)
  const n = f && nextSung(state.score, f.pos, e.ev, e.verse, dir, (id) => hidden.has(id))
  if (!n) return set({ entry: undefined })
  if (hyphen && !findEvent(state.score, n.ev)?.ev.lyrics?.[n.line]) edit((d) => E.setLyric(d, n.ev, n.line, { text: '', syl: 'end' }), { key: 'lyric' })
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
