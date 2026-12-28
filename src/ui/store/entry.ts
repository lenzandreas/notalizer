/** Writing notes with the keyboard, the mouse or the piano. */
import { player } from '../../audio/player'
import * as E from '../../model/edit'
import { durTicks } from '../../model/duration'
import { diaOf } from '../../model/pitch'
import { eventAt, findEvent, graceNote, iterVoice, note, voiceOf } from '../../model/score'
import type { Pitch, Step } from '../../model/types'
import { remove } from './commands'
import { edit } from './history'
import { hasSel, preview, reach, selEvent, setCaret } from './selection'
import { set, state, toast, type State } from './state'

export function setWrite(on: boolean) {
  if (on) {
    const f = selEvent()
    const c = f?.pos ?? state.caret ?? { part: 0, staff: 0, voice: 0, m: 0, tick: 0 }
    set({ write: true, insert: false, entry: undefined, caret: { part: c.part, staff: c.staff, voice: state.voice, m: c.m, tick: c.tick }, alter: undefined, rest: false })
  } else set({ write: false, repitch: false, insert: false, alter: undefined, rest: false })
}
/** Whether new notes and words push the later ones back */
export const setInsert = (insert: boolean) => set({ insert, ...(insert && { repitch: false }) })
/** Writing that keeps the rhythm and only changes pitches */
export function setRepitch(on: boolean) {
  if (on && !state.write) setWrite(true)
  set({ repitch: on, rest: false, ...(on && { insert: false }) })
  if (!on || !state.caret) return
  const c = state.caret
  const n = E.noteFrom(state.score, c, c.m, c.tick)
  if (n) setCaret({ ...c, m: n.pos.m, tick: n.pos.tick })
}
/** Gives the note at or after a position new pitches and goes on to the next one. */
function repitchFrom(at: NonNullable<State['caret']>, pitches: Pitch[]) {
  const n = E.noteFrom(state.score, at, at.m, at.tick)
  if (!n) return toast('There is no further note to change. Press Esc to finish.')
  let r: ReturnType<typeof E.repitch>
  edit((d) => void (r = E.repitch(d, n.ev.id, pitches)))
  if (!r) return
  const next = E.noteFrom(state.score, at, r.m, r.tick)
  const f = findEvent(state.score, r.id)
  set({ caret: { ...at, m: next?.pos.m ?? r.m, tick: next?.pos.tick ?? r.tick }, alter: undefined, sel: f ? { kind: 'ev', a: f.ev.id, b: f.ev.id } : { kind: 'none' } })
  if (f) player.preview(state.score, at.part, f.ev.notes)
}
/** Writes a note, chord or rest at a position and advances the caret. */
export function writeNotes(at: NonNullable<State['caret']>, pitches: Pitch[]) {
  if (state.repitch) return repitchFrom(at, pitches)
  const { dur, dots } = state
  let res = { id: '', m: at.m, tick: at.tick }
  let stuck = false
  edit((d) => {
    const here = state.insert && eventAt(d, at, at.m, at.tick)?.ev
    // the rests of a new triplet are there to be filled
    const inserting = state.insert && !(here && here.tuplet && !here.notes.length)
    const push = inserting && E.shiftVoice(d, at, at.m, at.tick, durTicks({ base: dur, dots }))
    stuck = inserting && !push
    const cur = eventAt(d, at, at.m, at.tick)
    const tup = push ? undefined : cur?.ev.tuplet
    const keep = !push && cur && cur.pos.tick === at.tick && cur.ev.notes.length ? cur.ev : undefined
    res = E.writeAt(d, at, at.m, at.tick, { base: dur, dots }, { notes: pitches.map((p) => note(p)), ...(keep?.lyrics && pitches.length && { lyrics: keep.lyrics }) }, tup)
    if (res.m >= d.measures.length) E.appendMeasures(d, 1)
  })
  if (stuck) toast('Nothing can be inserted inside a triplet, so this replaced what was there.')
  const f = findEvent(state.score, res.id)
  set({ caret: { ...at, m: res.m, tick: res.tick }, alter: undefined, sel: f ? { kind: 'ev', a: f.ev.id, b: f.ev.id } : { kind: 'none' } })
  if (f) player.preview(state.score, at.part, f.ev.notes)
}
/** Adds a note to a chord and to everything tied to it. */
export function addNote(evId: string, p: Pitch) {
  edit((d) => {
    const old = findEvent(d, evId)?.ev
    if (!state.repitch || !old?.notes.some((n) => n.tie)) return void E.addNote(d, evId, p)
    E.repitch(d, evId, [...old.notes.filter((n) => diaOf(n) !== diaOf(p)), p])
  })
}
export function typeLetter(step: Step, addToChord: boolean) {
  const s = state
  const grace = !addToChord && s.sel.kind === 'ev' && s.sel.a === s.sel.b ? s.sel.note : undefined
  const host = grace && selEvent()
  if (host && graceNote(host.ev, grace)) {
    // the letter names the grace note, as near to its note as it can be
    const main = host.ev.notes[host.ev.notes.length - 1]
    const p = E.pitchForLetter(s.score, host.pos, host.pos.m, host.pos.tick, step)
    if (s.alter !== undefined) p.alter = s.alter
    while (diaOf(p) - diaOf(main) > 3) p.octave--
    while (diaOf(main) - diaOf(p) > 3) p.octave++
    edit((d) => E.setPitch(d, grace, p))
    preview()
    // while writing, the next letter is the next note again
    if (s.write) set({ alter: undefined, sel: { kind: 'ev', a: host.ev.id, b: host.ev.id } })
    return
  }
  if (addToChord) {
    const f = selEvent()
    if (!f || !f.ev.notes.length) return
    const top = f.ev.notes[f.ev.notes.length - 1]
    const p = E.pitchForLetter(s.score, f.pos, f.pos.m, f.pos.tick, step)
    if (s.alter !== undefined) p.alter = s.alter
    while (diaOf(p) <= diaOf(top)) p.octave++
    while (diaOf(p) - 7 > diaOf(top)) p.octave--
    addNote(f.ev.id, p)
    set({ alter: undefined })
    return preview()
  }
  if (!s.write) setWrite(true)
  const c = state.caret!
  const p = E.pitchForLetter(s.score, c, c.m, c.tick, step)
  if (s.alter !== undefined) p.alter = s.alter
  writeNotes(c, [p])
}
/** Puts a grace note before the selected note, ready to be moved or named. */
export function grace() {
  const f = selEvent()
  if (!f || state.sel.kind !== 'ev') return toast('Select a note first.')
  if (!f.ev.notes.length) return toast('A grace note needs a note to lead to.')
  if (!reach(true).length) return
  let id: string | undefined
  edit((d) => void (id = E.addGrace(d, f.ev.id)))
  set({ sel: { kind: 'ev', a: f.ev.id, b: f.ev.id, note: id } })
  preview()
}
export function typeRest() {
  if (!state.write && hasSel()) return remove()
  if (!state.write) setWrite(true)
  writeNotes(state.caret!, [])
}
export function backspace() {
  const s = state
  if (!s.write || !s.caret) return remove()
  // step back over the last note and clear it
  const c = s.caret
  if (s.sel.kind === 'ev' && s.sel.note) {
    const f = selEvent()
    if (f && graceNote(f.ev, s.sel.note)) return remove()
  }
  if (s.repitch) {
    // only goes back; the rhythm stays, and the pitch is simply written again
    let last: { m: number; tick: number } | undefined
    for (const x of iterVoice(s.score, c, 0)) {
      if (x.pos.m > c.m || (x.pos.m === c.m && x.pos.tick >= c.tick)) break
      if (x.ev.notes.length && !E.isContinuation(s.score, x.pos)) last = x.pos
    }
    return last && setCaret({ ...c, m: last.m, tick: last.tick })
  }
  const cur = eventAt(s.score, c, c.m, Math.max(0, c.tick - 1))
  const prev = c.tick > 0 && cur ? cur : (() => {
    if (!c.m) return
    const v = voiceOf(s.score, c, c.m - 1)
    const l = v.at(-1)
    return l && findEvent(s.score, l.id)
  })()
  if (!prev) return
  // while inserting, the gap closes again
  edit((d) => {
    if (!s.insert || prev.ev.full || !E.shiftVoice(d, prev.pos, prev.pos.m, prev.pos.tick, -prev.len)) E.clearEvents(d, [prev.ev.id])
  })
  setCaret({ ...c, m: prev.pos.m, tick: prev.ev.full ? 0 : prev.pos.tick })
}
