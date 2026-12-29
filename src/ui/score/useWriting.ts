/** Writing with the mouse or a finger: what a click would write and replace, and writing it */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { player } from '../../audio/player'
import { durTicks, evTicks } from '../../model/duration'
import { partKey } from '../../model/edit'
import { CLEF_MID, keyAlter, midiOf, pitchFromDia, pitchLabel } from '../../model/pitch'
import { clefAt, eventAt, iterVoice, measureLen, note } from '../../model/score'
import { tabId } from '../../model/tab'
import type { Dur, Ev } from '../../model/types'
import type { Drawing } from '../../render/sheet'
import * as S from '../store'
import { useStore } from '../store'
import type { GhostNote } from './Ghost'
import { alongRow, onTab, slashesOf, staffAt, xOfTick, type Geometry, type StaffBox } from './geometry'

/** Where the mouse or a finger points while notes are written */
export interface Hover {
  x: number
  y: number
  shift: boolean
  /** A finger stays on the staff it has touched */
  row?: StaffBox
  finger?: { x: number; y: number }
}

/** Position and pitch under the pointer for note entry */
function slotAt(geo: Geometry, x: number, y: number, row?: StaffBox) {
  const sb = row ? alongRow(geo, row, x) : staffAt(geo, x, y)
  if (!sb) return
  if (row) y = Math.min(sb.top + 11 * sb.gap, Math.max(sb.top - 7 * sb.gap, y))
  const st = S.get()
  const sc = st.score
  const part = sc.parts[sb.part]
  const len = measureLen(sc, sb.m)
  const l = { part: sb.part, staff: sb.staff, voice: st.voice }
  const list = [...iterVoice(sc, l, sb.m)].filter((q) => q.pos.m === sb.m)
  let tick = 0
  const slashes = slashesOf(geo, sc, sb)
  if (slashes) {
    const i = Math.max(0, slashes.findLastIndex((q) => x > q.x - sb.gap * 0.7))
    const [q, x1] = [slashes[i], slashes[i + 1]?.x ?? sb.x + sb.w]
    const n = Math.max(1, Math.ceil(q.len / durTicks({ base: st.dur, dots: st.dots })))
    tick = q.tick + Math.min(n - 1, Math.max(0, Math.floor(((x - q.x) / (x1 - q.x)) * n))) * durTicks({ base: st.dur, dots: st.dots })
  } else if (list.length) {
    const xs = list.map((q) => (q.ev.full ? sb.x : (geo.items.get(q.ev.id)?.x ?? sb.x)))
    let i = 0
    while (i + 1 < xs.length && x > xs[i + 1] - sb.gap * 0.7) i++
    const q = list[i]
    const x0 = xs[i]
    const x1 = xs[i + 1] ?? sb.x + sb.w
    const d = durTicks({ base: st.dur, dots: st.dots })
    tick = q.pos.tick
    // inside a long rest the pointer chooses the beat
    if (!q.ev.notes.length && !q.ev.tuplet && q.len > d) tick += Math.min(Math.ceil(q.len / d) - 1, Math.max(0, Math.floor(((x - x0) / (x1 - x0)) * (q.len / d)))) * d
  } else {
    const d = Math.min(len, durTicks({ base: st.dur, dots: st.dots }))
    tick = Math.min(len - d, Math.max(0, Math.floor(((x - sb.x) / sb.w) * (len / d)) * d))
  }
  const pos = Math.round((sb.top + 2 * sb.gap - y) / (sb.gap / 2))
  const p = pitchFromDia(CLEF_MID[clefAt(part, sb.m, sb.staff)] + pos)
  p.alter = st.alter ?? (part.percussion ? 0 : keyAlter(partKey(sc, sb.part, sb.m), p.step))
  return { sb, l, tick, p, pos, y: sb.top + 2 * sb.gap - (pos * sb.gap) / 2, len }
}

/** The pale note that shows what would be written; over a note in its place, not beside it */
function ghostOf(geo: Geometry, slot: NonNullable<ReturnType<typeof slotAt>>, own: Ev | undefined, len: Dur): GhostNote {
  const x = (own && geo.items.get(own.notes[0].id)?.x) ?? xOfTick(geo, S.get().score, slot.sb, slot.tick, slot.len, (q) => evTicks(q, slot.len))
  return { x, y: slot.y, gap: slot.sb.gap, pos: slot.pos, page: slot.sb.page, label: pitchLabel(slot.p), midi: midiOf(slot.p), base: len.base, dots: len.dots }
}

export function useWriting(geo: Geometry, drawing: Drawing | undefined) {
  const score = useStore((s) => s.score)
  const write = useStore((s) => s.write)
  const [hover, setHover] = useState<Hover>()
  /** Where the mouse has just written; the note there is not offered for replacement at once */
  const rested = useRef<{ x: number; y: number } | undefined>(undefined)
  /** The note that has been written, until it is engraved */
  const [fresh, setFresh] = useState<{ ghost: GhostNote; gone: ReturnType<typeof S.replacedAt>; after: Drawing | undefined }>()
  const waits = fresh && fresh.after === drawing ? fresh : undefined
  /** The mouse has come here. */
  const point = (x: number, y: number, shift: boolean) => {
    const r = rested.current
    if (r && Math.hypot(x - r.x, y - r.y) < 5) return
    rested.current = undefined
    setHover({ x, y, shift })
  }
  /** Writes at a point of the staff what the ghost shows there. */
  const writeAt = (x: number, y: number, shift: boolean, row?: StaffBox) => {
    const st = S.get()
    const slot = slotAt(geo, x, y, row)
    if (!slot) return
    setHover(undefined)
    rested.current = { x, y }
    const at = { ...slot.l, m: slot.sb.m, tick: slot.tick }
    if (!row && onTab(slot.sb, y)) return S.setCaret(at)
    const there = eventAt(st.score, at, at.m, at.tick)
    // only notes can get new pitches; elsewhere the next one is waited for
    if (st.repitch && !there?.ev.notes.length) return S.setCaret(at)
    if (shift && there?.pos.tick === at.tick && there.ev.notes.length) return S.addNote(there.ev.id, slot.p)
    const pitches = st.rest ? [] : [slot.p]
    const own = there?.pos.tick === at.tick && there.ev.notes.length ? there.ev : undefined
    const now = !st.rest && { ghost: { ...ghostOf(geo, slot, own, st.repitch ? own!.dur : { base: st.dur, dots: st.dots }), label: '' }, gone: S.replacedAt(at, pitches), after: drawing }
    S.writeNotes(at, pitches)
    if (now && S.get().score !== st.score) setFresh(now)
  }

  // what a click would write, and what it would replace; both follow the keys as well as the mouse
  const entering = useStore((s) => (s.write ? [s.dur, s.dots, s.rest, s.repitch, s.insert, s.voice, s.alter].join() : ''))
  const offer = useMemo(() => {
    const slot = entering && hover ? slotAt(geo, hover.x, hover.y, hover.row) : undefined
    if (!slot || !hover || (!hover.row && onTab(slot.sb, hover.y))) return
    const { rest, repitch, dur, dots } = S.get()
    const at = { ...slot.l, m: slot.sb.m, tick: slot.tick }
    const there = eventAt(score, at, at.m, at.tick)
    const own = there?.ev.notes.length && there.pos.tick === at.tick ? there.ev : undefined
    if (repitch && !own) return
    const adds = hover.shift && !!own
    const silent = rest && !repitch && !adds
    const len = repitch || adds ? own!.dur : { base: dur, dots }
    const mark = ghostOf(geo, slot, own, len)
    const ghost: GhostNote = silent ? { ...mark, label: 'Rest', midi: undefined } : { ...mark, label: (adds ? '+ ' : '') + mark.label }
    return { ghost, at, adds, p: slot.p, silent, middle: slot.sb.top + 2 * slot.sb.gap }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entering, hover, geo, score])
  // the same for all pitches at one place
  const spot = offer && !offer.adds ? JSON.stringify([offer.at, offer.silent, entering]) : ''
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const offered = useMemo(() => (spot && offer ? S.replacedAt(offer.at, offer.silent ? [] : [offer.p]) : []), [spot, score])
  const gone = waits?.gone ?? offered
  const aiming = !!hover?.finger && !!offer
  useLayoutEffect(() => {
    // the enlarged copy of the page has the same ids
    const list = gone.flatMap(({ id, words }) => [id, tabId(id)].flatMap((x) => (aiming ? [...document.querySelectorAll(`[id="${CSS.escape(x)}"]`)] : [document.getElementById(x)].filter((el) => !!el)).map((el) => [el, words ? ['gone', 'words'] : ['gone']] as const)))
    for (const [el, names] of list) el.classList.add(...names)
    return () => list.forEach(([el]) => el.classList.remove('gone', 'words'))
  }, [gone, drawing, aiming])
  const aimed = aiming ? offer.ghost.midi : undefined
  useEffect(() => {
    if (aimed !== undefined && offer) player.preview(S.get().score, offer.at.part, [note(offer.p)])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aimed])
  useEffect(() => {
    if (!write) return
    const key = (e: KeyboardEvent) => e.key === 'Shift' && setHover((h) => h && !h.row ? { ...h, shift: e.type === 'keydown' } : h)
    addEventListener('keydown', key)
    addEventListener('keyup', key)
    return () => {
      removeEventListener('keydown', key)
      removeEventListener('keyup', key)
    }
  }, [write])

  return { offer, waits, aiming, hover, setHover, point, writeAt }
}
