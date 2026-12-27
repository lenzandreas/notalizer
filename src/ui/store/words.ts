/** The field for lyrics and chord names. */
import { player } from '../../audio/player'
import { parseChord } from '../../model/chords'
import * as E from '../../model/edit'
import { findChord, findEvent, measureLen, neighbour } from '../../model/score'
import { hiddenIds } from '../../model/slash'
import { edit } from './history'
import { selEvent } from './selection'
import { set, state, toast } from './state'

export function startLyrics(verse = 0) {
  const f = selEvent()
  const hidden = hiddenIds(state.score)
  const start = f?.ev.notes.length && !hidden.has(f.ev.id) ? f.ev : state.score.parts[f?.pos.part ?? 0].measures.slice(f && hidden.has(f.ev.id) ? f.pos.m : 0).flatMap((m) => m.staves[0][0]).find((e) => e.notes.length && !hidden.has(e.id))
  if (!start) return toast('Lyrics need notes to attach to.')
  set({ entry: { kind: 'lyric', ev: start.id, verse }, write: false, sel: { kind: 'ev', a: start.id, b: start.id } })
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
  const cur = findEvent(state.score, e.ev)?.ev.lyrics?.[e.verse]
  const m = /^(.*?)([-_]?)$/.exec(text.trim())!
  if ((cur?.text ?? '') === m[1] && !m[2] && (m[1] || !cur)) return true
  edit((d) => {
    const prev = cur?.syl ?? 'single'
    const was = prev === 'middle' || prev === 'end'
    E.setLyric(d, e.ev, e.verse, m[1] ? { text: m[1], syl: m[2] === '-' ? (was ? 'middle' : 'begin') : was ? 'end' : 'single' } : null)
  })
  return true
}
/** Moves the lyric field to the next/previous note. */
export function lyricStep(dir: 1 | -1, hyphen: boolean) {
  const e = state.entry
  if (e?.kind !== 'lyric') return
  let f = findEvent(state.score, e.ev)
  let n = f && neighbour(state.score, f.pos, dir)
  // skip rests and tied continuations
  const hidden = hiddenIds(state.score)
  while (n && (!n.ev.notes.length || hidden.has(n.ev.id) || E.isContinuation(state.score, n.pos))) n = neighbour(state.score, n.pos, dir)
  if (!n) return set({ entry: undefined })
  f = findEvent(state.score, n.ev.id)
  if (hyphen && f && !f.ev.lyrics?.[e.verse]) edit((d) => E.setLyric(d, f!.ev.id, e.verse, { text: '', syl: 'end' }), { key: 'lyric' })
  set({ entry: { ...e, ev: n.ev.id }, sel: { kind: 'ev', a: n.ev.id, b: n.ev.id } })
}
export function chordStep(dir: 1 | -1, unit: 'beat' | 'measure') {
  const e = state.entry
  if (e?.kind !== 'chord') return
  const s = state.score
  const len = measureLen(s, e.m)
  const beat = 10080
  if (unit === 'measure') {
    const m = e.m + dir
    if (m < 0 || m >= s.measures.length) return set({ entry: undefined })
    return set({ entry: { ...e, m, tick: 0 } })
  }
  let tick = dir > 0 ? (Math.floor(e.tick / beat) + 1) * beat : Math.ceil(e.tick / beat - 1) * beat
  let m = e.m
  if (tick >= len) {
    m++
    tick = 0
  } else if (tick < 0) {
    m--
    if (m >= 0) tick = Math.max(0, Math.ceil(measureLen(s, m) / beat - 1) * beat)
  }
  if (m < 0 || m >= s.measures.length) return set({ entry: undefined })
  set({ entry: { ...e, m, tick } })
}
