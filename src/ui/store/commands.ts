/** Changes to what is selected. */
import { barVoices, clearBars, slashBars, type Bars } from '../../model/blocks'
import { durTicks } from '../../model/duration'
import * as E from '../../model/edit'
import { findChord, findEvent, graceNote, note, staffList } from '../../model/score'
import { hiddenIds, slashAt } from '../../model/slash'
import type { Base, Dynamic, Score, Slash } from '../../model/types'
import { edit } from './history'
import { hasSel, noteId, preview, reach, selBars, selEvent, selMeasures, setCaret, sounding } from './selection'
import { set, state, toast } from './state'

export function setDur(base: Base) {
  const s = state
  if (s.repitch) return
  if (s.write || !hasSel()) return set({ dur: base, dots: 0 })
  const ids = reach().flat()
  edit((d) => {
    // from the back, so that lengthening one note does not swallow the next change
    for (const id of ids.length > 1 ? [...ids].reverse() : ids) if (findEvent(d, id)) E.setDuration(d, id, { base, dots: 0 })
  })
  set({ dur: base, dots: 0 })
}
export function toggleDots(n: number) {
  const s = state
  if (s.repitch) return
  const dots = s.dots === n ? 0 : n
  if (!s.write && hasSel()) {
    const ids = reach().flat()
    edit((d) => {
      for (const id of [...ids].reverse()) {
        const f = findEvent(d, id)
        if (f && !f.ev.full) E.setDuration(d, id, { base: f.ev.dur.base, dots })
      }
    })
  }
  set({ dots })
}
export function move(dir: number, how: E.Move) {
  let ids = reach(true).flat()
  const bars = selBars()
  if (bars) {
    // the staff positions of drums are instruments, not pitches
    const drums = new Set(state.score.parts.filter((p) => p.percussion).flatMap((p) => p.measures.slice(bars.from, bars.to + 1).flatMap((m) => m.staves.flat(2).map((e) => e.id))))
    if (ids.some((i) => !drums.has(i))) ids = ids.filter((i) => !drums.has(i))
  }
  if (!ids.length) return
  if (how === 'semi' && state.score.parts[findEvent(state.score, ids[0])!.pos.part].percussion) how = 'dia'
  edit((d) => E.movePitch(d, ids, noteId(), dir, how), { key: `move-${ids[0]}` })
  if (ids.length === 1) preview()
}
/** Selected notes are spoken, or sung again */
export function speak() {
  const ids = reach(true).flat()
  const list = ids.map((i) => findEvent(state.score, i)!).filter((f) => f.ev.notes.length)
  if (!list.length) return hasSel() ? undefined : toast('Select the notes first.')
  if (list.every((f) => state.score.parts[f.pos.part].percussion)) return toast('Drums are not sung.')
  edit((d) => E.toggleSpoken(d, ids))
  preview()
}
export function alter(a: number) {
  if (state.write) {
    const last = selEvent()
    const g = last && state.sel.kind === 'ev' && state.sel.note ? graceNote(last.ev, state.sel.note) : undefined
    if (g) {
      edit((d) => E.setAlter(d, [last!.ev.id], g.id, g.alter === a && a ? 0 : a))
      return preview()
    }
    // right after entering a note the accidental corrects it, as most people expect
    if (last?.ev.notes.length && state.caret && (state.caret.m !== last.pos.m || state.caret.tick !== last.pos.tick)) {
      const now = last.ev.notes[last.ev.notes.length - 1].alter
      edit((d) => E.setAlter(d, [last.ev.id], undefined, now === a && a ? 0 : a))
      return preview()
    }
    return set({ alter: state.alter === a ? undefined : a })
  }
  const ids = reach(true).flat()
  if (!ids.length) return
  const f = findEvent(state.score, ids[0])
  const same = f && sounding(f.ev, noteId()).every((n) => n.alter === a)
  edit((d) => E.setAlter(d, ids, noteId(), same && a ? 0 : a))
  preview()
}
export function remove() {
  const s = state
  if (s.sel.kind === 'chord') {
    const id = s.sel.id
    return edit((d) => E.removeChord(d, id), { sel: { kind: 'none' } })
  }
  const bars = selBars()
  if (bars) {
    const under = hiddenIds(s.score)
    const lost = barVoices(s.score, bars).flat().some((e) => e.notes.length && under.has(e.id))
    edit((d) => clearBars(d, bars))
    if (lost) toast('The notes under the slashes are cleared too. Undo brings them back.')
    return
  }
  const n = noteId()
  const ids = reach().flat()
  if (!ids.length) return
  edit((d) => (n ? E.removeNote(d, n) : E.clearEvents(d, ids)))
}
export const command = (fn: (d: Score, ids: string[], note?: string) => void) => {
  if (!hasSel()) return toast('Select a note first.')
  const ids = reach().flat()
  if (!ids.length) return
  const n = noteId()
  edit((d) => fn(d, ids, n))
}
/** The notes from first to last in each selected voice; signs for a whole staff need its first voice only */
function runs(first: boolean): string[][] {
  const list = reach()
  if (!selBars()) return list
  const at = (id: string) => findEvent(state.score, id)!
  return list.map((v) => v.filter((id) => at(id).ev.notes.length)).filter((v) => v.length && (!first || !at(v[0]).pos.voice))
}
export function span(kind: 'slur' | 'cresc' | 'dim') {
  if (!hasSel()) return toast('Select a note first.')
  const list = runs(kind !== 'slur').filter((v) => v.length > 1 || !selBars())
  edit((d) => list.forEach((v) => E.toggleSpan(d, v, kind)))
}
export function dynamic(v: Dynamic) {
  if (!hasSel()) return toast('Select a note first.')
  const list = runs(true).map((r) => r[0])
  const on = list.some((id) => findEvent(state.score, id)?.ev.dyn !== v)
  edit((d) => list.forEach((id) => (findEvent(d, id)!.ev.dyn = on ? v : undefined)))
}
export function tuplet(num: number) {
  const s = state
  if (s.repitch) return
  if (s.write && s.caret) {
    const c = s.caret
    let first = ''
    edit((d) => {
      if (s.insert) E.shiftVoice(d, c, c.m, c.tick, durTicks({ base: s.dur, dots: s.dots }))
      const r = E.writeAt(d, c, c.m, c.tick, { base: s.dur, dots: s.dots }, { notes: [note({ step: 'C', alter: 0, octave: 4 })] })
      first = E.makeTuplet(d, r.id, num) ?? r.id
      E.clearInTuplet(d, first)
    })
    const f = findEvent(state.score, first)
    if (f) {
      setCaret({ ...c, m: f.pos.m, tick: f.pos.tick })
      set({ dur: f.ev.dur.base, dots: f.ev.dur.dots })
    }
    return
  }
  const f = selEvent()
  if (!f) return toast('Select a note first.')
  if (!reach().length) return
  edit((d) => {
    if (!E.makeTuplet(d, f.ev.id, num)) toast('This note value cannot be divided like that.')
  })
}

/** Bars and staves for the slashes: the selected ones, or the bar of the selected chord name */
function slashBox(s = state): Bars | undefined {
  if (s.sel.kind === 'bars') return selBars(s)
  const at = s.sel.kind === 'chord' ? findChord(s.score, s.sel.id) : (selEvent(s)?.pos ?? s.caret)
  if (!at) return
  const row = staffList(s.score).findIndex((r) => r.part === at.part && r.staff === ('staff' in at ? at.staff : 0))
  const [from, to] = selMeasures(s)
  return { from, to, top: row, bottom: row }
}
export function slashStyle(s = state): Slash | undefined {
  const b = slashBox(s)
  const r = b && staffList(s.score)[b.top]
  return r && slashAt(s.score, r.part, r.staff, b.from)
}
/** Shows the selected bars with notes, with a slash for each beat, or with slashes in the rhythm of the notes. */
export function setSlashes(style: Slash | undefined) {
  const b = slashBox()
  if (!b) return toast('Select a bar first.')
  edit((d) => slashBars(d, b, style), { sel: { kind: 'bars', a: { m: b.from, row: b.top }, b: { m: b.to, row: b.bottom } } })
}
export function nextSlashes() {
  const now = slashStyle()
  setSlashes(now === undefined ? 'beats' : now === 'beats' ? 'rhythm' : undefined)
}
