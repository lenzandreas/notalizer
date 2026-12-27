/** What is selected, and moving about in the score. */
import { player } from '../../audio/player'
import { barVoices, type Bars } from '../../model/blocks'
import { eventAt, findChord, findEvent, graceNote, neighbour, rangeIds, staffList, voiceOf } from '../../model/score'
import { hiddenIds, slashAt } from '../../model/slash'
import { timeOf } from '../../model/timeline'
import type { Ev } from '../../model/types'
import { set, state, toast, type Corner, type State } from './state'

/** The selected bars and staves, first to last */
export const selBars = (s = state): Bars | undefined =>
  s.sel.kind === 'bars'
    ? { from: Math.min(s.sel.a.m, s.sel.b.m), to: Math.max(s.sel.a.m, s.sel.b.m), top: Math.min(s.sel.a.row, s.sel.b.row), bottom: Math.max(s.sel.a.row, s.sel.b.row) }
    : undefined
/** Ids of the selected events, voice by voice */
export function selVoices(s = state): string[][] {
  if (s.sel.kind === 'ev') return [rangeIds(s.score, s.sel.a, s.sel.b)]
  const b = selBars(s)
  return b ? barVoices(s.score, b).map((v) => v.map((e) => e.id)) : []
}
export const selIds = (s = state): string[] => selVoices(s).flat()
export function selEvent(s = state) {
  if (s.sel.kind === 'ev') return findEvent(s.score, s.sel.a)
  const b = selBars(s)
  const e = b && voiceOf(s.score, { ...staffList(s.score)[b.top], voice: 0 }, b.from)[0]
  return e && findEvent(s.score, e.id)
}
export const hasSel = (s = state) => s.sel.kind === 'ev' || s.sel.kind === 'bars'
/** The staves that can be selected: all, or those of the only part that is shown */
export function rowsShown(): [number, number] {
  const rows = staffList(state.score)
  const v = state.viewPart
  return v === null ? [0, rows.length - 1] : [rows.findIndex((r) => r.part === v), rows.findLastIndex((r) => r.part === v)]
}
export const rowOf = (l: { part: number; staff: number }) => staffList(state.score).findIndex((r) => r.part === l.part && r.staff === l.staff)
/** Measures touched by the selection, or by the caret. */
export function selMeasures(s = state): [number, number] {
  const bars = selBars(s)
  if (bars) return [bars.from, bars.to]
  if (s.sel.kind === 'ev') {
    const a = findEvent(s.score, s.sel.a)?.pos.m ?? 0
    const b = findEvent(s.score, s.sel.b)?.pos.m ?? a
    return [Math.min(a, b), Math.max(a, b)]
  }
  if (s.sel.kind === 'chord') {
    const m = findChord(s.score, s.sel.id)?.m ?? 0
    return [m, m]
  }
  const m = s.caret?.m ?? 0
  return [m, m]
}
export function select(evId: string, noteId?: string, extend = false) {
  const f = findEvent(state.score, evId)
  if (!f) return
  if (extend && hasSel()) {
    // across staves and voices only whole bars can be selected
    const p = state.sel.kind === 'ev' && selEvent()?.pos
    if (!p || p.part !== f.pos.part || p.staff !== f.pos.staff || p.voice !== f.pos.voice) return selectTo({ m: f.pos.m, row: rowOf(f.pos) })
    set({ sel: { kind: 'ev', a: (state.sel as { a: string }).a, b: evId }, entry: undefined })
    return
  }
  // under slashes there is no single note to be seen
  if (!state.write && slashAt(state.score, f.pos.part, f.pos.staff, f.pos.m) === 'beats') {
    selectMeasure(f.pos.part, f.pos.staff, f.pos.m)
    if (!state.playing) seekTo(f.pos.m, 0)
    return
  }
  set({ sel: { kind: 'ev', a: evId, b: evId, ...(noteId && (f.ev.notes.length > 1 || graceNote(f.ev, noteId)) && { note: noteId }) }, entry: undefined, voice: f.pos.voice, caret: { part: f.pos.part, staff: f.pos.staff, voice: f.pos.voice, m: f.pos.m, tick: f.pos.tick }, ...(!state.write && !f.ev.full && { dur: f.ev.dur.base, dots: f.ev.dur.dots }) })
  if (!state.playing) seekTo(f.pos.m, f.pos.tick)
}
export function seekTo(m: number, tick: number) {
  player.setScore(state.score)
  const t = player.timeline && timeOf(player.timeline, m, tick)
  if (t !== undefined) player.seek(t)
}
/** The whole staff, or everything when it is selected already */
export function selectAll() {
  const last = state.score.measures.length - 1
  const [top, bottom] = rowsShown()
  const now = selBars()
  const row = Math.max(0, rowOf(selEvent()?.pos ?? staffList(state.score)[top]))
  const all = now?.from === 0 && now.to === last && now.top === now.bottom
  set({ sel: { kind: 'bars', a: { m: 0, row: all ? top : row }, b: { m: last, row: all ? bottom : row } }, entry: undefined })
}
export function selectMeasure(part: number, staff: number, m: number, extend = false) {
  const to = { m, row: rowOf({ part, staff }) }
  if (extend && hasSel()) return selectTo(to)
  set({ sel: { kind: 'bars', a: to, b: to }, caret: { part, staff, voice: 0, m, tick: 0 } })
}
/** Extends the selection in whole bars; what was selected stays in it. */
export function selectTo(to: Corner) {
  if (state.sel.kind === 'bars') return set({ sel: { ...state.sel, b: to } })
  const f = selEvent()
  if (!f) return
  const [a, b] = selMeasures()
  const back = to.m < a
  set({ sel: { kind: 'bars', a: { m: back ? b : a, row: rowOf(f.pos) }, b: { m: back ? to.m : Math.max(b, to.m), row: to.row } }, entry: undefined })
}
/** Selects the bars first..last of the same staves, or the same bars of one staff or all */
export function selectBars(o: { from?: number; to?: number; all?: boolean }) {
  const now = selBars()
  const f = selEvent()
  if (!f) return
  const [from, to] = [o.from ?? selMeasures()[0], o.to ?? selMeasures()[1]]
  const [top, bottom] = o.all === undefined ? (now ? [now.top, now.bottom] : [rowOf(f.pos), rowOf(f.pos)]) : o.all ? rowsShown() : [rowOf(f.pos), rowOf(f.pos)]
  set({ sel: { kind: 'bars', a: { m: from, row: top }, b: { m: to, row: bottom } } })
}
export function allStaves(s = state) {
  const [top, bottom] = rowsShown()
  const b = selBars(s)
  return { several: bottom > top, on: !!b && b.top === top && b.bottom === bottom }
}

export function preview(score = state.score) {
  const s = state.sel
  if (s.kind !== 'ev') return
  const f = findEvent(score, s.a)
  if (f && !slashAt(score, f.pos.part, f.pos.staff, f.pos.m)) player.preview(score, f.pos.part, sounding(f.ev, s.note))
}
/** The selected notes that can be changed: what is under slashes stays as it is, and slashes with stems have no pitch */
export function reach(pitch = false): string[][] {
  const all = selVoices()
  const hidden = hiddenIds(state.score, pitch)
  if (!hidden.size) return all
  const left = all.map((v) => v.filter((i) => !hidden.has(i))).filter((v) => v.length)
  if (all.length && !left.length) toast('There are slashes here. Press H to see the notes before you change them.')
  return left
}

export const noteId = () => (state.sel.kind === 'ev' && state.sel.a === state.sel.b ? state.sel.note : undefined)

export function setCaret(c: NonNullable<State['caret']>) {
  const e = eventAt(state.score, c, c.m, c.tick)
  set({ caret: c, voice: c.voice, sel: e ? { kind: 'ev', a: e.ev.id, b: e.ev.id } : { kind: 'none' } })
  if (!state.playing) seekTo(c.m, c.tick)
}

/** The one note that is meant, or all of an event */
export function sounding(e: Ev, id?: string) {
  const one = id && (e.notes.find((n) => n.id === id) ?? graceNote(e, id))
  return one ? [one] : e.notes
}

/** Moves the selection (or caret) by one event or measure. */
export function step(dir: 1 | -1, extend = false, byMeasure = false) {
  const s = state
  if (s.sel.kind === 'chord') {
    const f = findChord(s.score, s.sel.id)
    if (!f) return
    const all = s.score.parts[f.part].measures.flatMap((m) => m.chords)
    const n = all[all.findIndex((c) => c.id === f.chord.id) + dir]
    if (n) set({ sel: { kind: 'chord', id: n.id } })
    return
  }
  if (s.write && !extend) {
    const c = s.caret ?? { part: 0, staff: 0, voice: s.voice, m: 0, tick: 0 }
    if (byMeasure) return setCaret({ ...c, m: Math.max(0, Math.min(s.score.measures.length - 1, c.m + dir)), tick: 0 })
    const cur = eventAt(s.score, c, c.m, c.tick)
    if (!cur) return setCaret({ ...c, m: Math.max(0, Math.min(s.score.measures.length - 1, dir > 0 ? c.m + 1 : c.m - (c.tick ? 0 : 1))), tick: 0 })
    if (dir < 0 && c.tick > cur.pos.tick) return setCaret({ ...c, tick: cur.pos.tick })
    const n = neighbour(s.score, cur.pos, dir)
    if (n) setCaret({ ...c, m: n.pos.m, tick: n.pos.tick })
    return
  }
  if (s.sel.kind === 'bars') {
    const last = s.score.measures.length - 1
    if (extend) return set({ sel: { ...s.sel, b: { ...s.sel.b, m: Math.max(0, Math.min(last, s.sel.b.m + dir)) } } })
    const b = selBars()!
    const l = { ...staffList(s.score)[b.top], voice: 0 }
    // out of the bars on the side of the arrow
    const id = dir > 0 ? voiceOf(s.score, l, Math.min(last, b.to + 1))[0]?.id : voiceOf(s.score, l, Math.max(0, b.from - 1)).at(byMeasure ? 0 : -1)?.id
    if (!id) return
    select(id)
    return preview()
  }
  if (s.sel.kind !== 'ev') {
    const v = voiceOf(s.score, { part: 0, staff: 0, voice: 0 }, 0)[0]
    if (v) select(v.id)
    return
  }
  const f = findEvent(s.score, s.sel.b)
  if (!f) return
  if (!extend && !byMeasure && s.sel.a === s.sel.b) {
    // grace notes come before their note
    const graces = f.ev.graces?.flatMap((g) => g.notes) ?? []
    const at = graces.findIndex((n) => n.id === (s.sel as { note?: string }).note)
    const next = at < 0 ? (dir < 0 ? graces.at(-1) : undefined) : graces[at + dir]
    if (next || (at >= 0 && dir > 0)) {
      select(f.ev.id, next?.id)
      return preview()
    }
  }
  let id: string | undefined
  if (byMeasure) {
    const v = voiceOf(s.score, f.pos, f.pos.m + (dir < 0 && f.pos.i > 0 ? 0 : dir))
    id = v[0]?.id
  } else id = neighbour(s.score, f.pos, dir)?.ev.id
  if (!id) return
  if (extend) set({ sel: { kind: 'ev', a: s.sel.a, b: id } })
  else {
    select(id)
    preview()
  }
}
/** Jumps to the staff above or below, or extends the selected bars to it. */
export function stepStaff(dir: 1 | -1, extend = false) {
  if (extend && hasSel()) {
    const [top, bottom] = rowsShown()
    const s = state.sel
    const m = selMeasures()
    const from = s.kind === 'bars' ? s : { a: { m: m[0], row: rowOf(selEvent()!.pos) }, b: { m: m[1], row: rowOf(selEvent()!.pos) } }
    return set({ sel: { kind: 'bars', a: from.a, b: { m: from.b.m, row: Math.max(top, Math.min(bottom, from.b.row + dir)) } }, entry: undefined })
  }
  const f = selEvent()
  const c = f?.pos ?? state.caret
  if (!c) return
  const list = state.score.parts.flatMap((p, part) => p.clefs.map((_, staff) => ({ part, staff })))
  const n = list[list.findIndex((x) => x.part === c.part && x.staff === c.staff) + dir]
  if (!n) return
  if (state.write) return setCaret({ ...n, voice: 0, m: c.m, tick: 0 })
  const e = eventAt(state.score, { ...n, voice: 0 }, c.m, c.tick)
  if (e) select(e.ev.id)
}
