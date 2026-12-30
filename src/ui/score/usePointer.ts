/** Mouse and fingers on the score: selecting, dragging notes, writing, scrolling */
import { useCallback, useEffect, useRef, type PointerEvent as PE, type RefObject } from 'react'
import { player } from '../../audio/player'
import { movePitch } from '../../model/edit'
import { findEvent } from '../../model/score'
import { slashAt } from '../../model/slash'
import { articId, tabId } from '../../model/tab'
import * as S from '../store'
import { useStore } from '../store'
import { AFTER, itemAt, onTab, staffAt, type Geometry, type StaffBox } from './geometry'
import type { Hover, useWriting } from './useWriting'

/** How long a finger rests on the staff before it chooses a pitch instead of scrolling, in ms */
const HOLD = 160
/** How far a finger moves for one step on the staff, in CSS pixels */
const STEP = 11

/** A finger on the way, in places of the window */
interface Aim {
  id: number
  from: { x: number; y: number }
  at: { x: number; y: number }
  row?: StaffBox
  timer: number
  /** It has rested and chooses a pitch now */
  on: boolean
  hover?: Hover
}

/** Handlers for the element around the pages */
export function usePointer(scroller: RefObject<HTMLDivElement | null>, pages: RefObject<HTMLDivElement | null>, geo: Geometry, writing: ReturnType<typeof useWriting>) {
  const zoom = useStore((s) => s.zoom)
  const write = useStore((s) => s.write)
  const { setHover, point, writeAt } = writing
  const place = (e: { clientX: number; clientY: number }) => {
    const r = pages.current!.getBoundingClientRect()
    return { x: (e.clientX - r.left) / zoom, y: (e.clientY - r.top) / zoom }
  }
  /** A finger while notes are written: it taps, scrolls, or chooses a pitch after resting for a moment */
  const aim = useRef<Aim | undefined>(undefined)
  /** The bar the mouse has reached while it selects bars */
  const sweep = useRef('')
  const drag = useRef<{ id: string; note: string; y: number; moved: number; gap: number; string?: number } | undefined>(undefined)

  /** The staff follows a finger more slowly than it moves, so that every line and space can be met. */
  const follow = (a: Aim): Hover | undefined => {
    const r = scroller.current!.getBoundingClientRect()
    if (!a.row || a.at.x < r.left || a.at.x > r.right || a.at.y < r.top || a.at.y > r.bottom) return
    const start = place({ clientX: a.from.x, clientY: a.from.y })
    const slow = Math.min(1, (a.row.gap * zoom) / 2 / STEP)
    return { x: start.x + (a.at.x - a.from.x) / zoom, y: start.y + ((a.at.y - a.from.y) / zoom) * slow, shift: false, row: a.row, finger: a.at }
  }
  const letGo = useCallback(() => {
    if (!aim.current) return
    clearTimeout(aim.current.timer)
    aim.current = undefined
    setHover(undefined)
  }, [setHover])
  useEffect(() => {
    if (!write) letGo()
  }, [write, letGo])
  useEffect(() => {
    // the page must not scroll under a finger that chooses a pitch; React's own handler could not prevent it
    const el = scroller.current!
    const still = (e: TouchEvent) => aim.current?.on && e.cancelable && e.preventDefault()
    el.addEventListener('touchmove', still, { passive: false })
    return () => el.removeEventListener('touchmove', still)
  }, [scroller])

  const down = (e: PE) => {
    if (e.button !== 0) return
    const t = e.target as Element
    if (t.closest('input, textarea, .entry')) return
    const { x, y } = place(e)
    const st = S.get()
    if (st.entry) S.set({ entry: undefined })
    if (st.write) {
      if (e.pointerType === 'touch') {
        // a second finger zooms or scrolls
        if (aim.current) return letGo()
        const row = staffAt(geo, x, y)
        const from = { x: e.clientX, y: e.clientY }
        const desk = e.currentTarget as Element
        const a: Aim = { id: e.pointerId, from, at: from, row, on: false, timer: 0 }
        if (row && !onTab(row, y) && !st.rest)
          a.timer = window.setTimeout(() => {
            a.on = true
            desk.setPointerCapture(a.id)
            setHover((a.hover = follow(a)))
          }, HOLD)
        aim.current = a
        return
      }
      e.preventDefault()
      return writeAt(x, y, e.shiftKey)
    }
    let g = t.closest('g.verse')?.closest('g.tabGrp') ?? t.closest('g.note, g.rest, g.mRest, g.chord, g.tabGrp, g.harm, g.fret, g.dir')
    if (!g) {
      const at = staffAt(geo, x, y)
      const heads = at && st.score.parts[at.part].measures[at.m].staves[at.staff].flat().flatMap((q) => [...(q.graces ?? []).flatMap((k) => k.notes), ...q.notes].map((n) => n.id))
      const hit = heads && itemAt(geo, heads, x, y)
      if (hit) g = document.getElementById(hit)
    }
    if (g?.classList.contains('harm') || g?.classList.contains('fret')) {
      const id = (g as SVGGElement).dataset.chord ?? g.id.replace(/^fd-/, '')
      S.set({ sel: { kind: 'chord', id }, panel: st.panel ? 'edit' : null })
      return
    }
    const inTab = !!g?.id.startsWith(tabId(''))
    const own = inTab ? g!.id.slice(tabId('').length) : g?.id.replace(new RegExp('^' + articId('')), '')
    const id = own && findEvent(st.score, own) ? own : undefined
    if (id) {
      const f = findEvent(st.score, id)!
      const note = g!.classList.contains('note') ? id : undefined
      S.select(f.ev.id, note, e.shiftKey)
      // slashes have no pitch to hear or to move
      if (slashAt(st.score, f.pos.part, f.pos.staff, f.pos.m)) return
      player.preview(st.score, f.pos.part, S.sounding(f.ev, note))
      if (note && !e.shiftKey) {
        const sb = staffAt(geo, x, y)
        const string = inTab ? S.fretOf(note)?.string : undefined
        if (inTab && !string) return
        // half a staff space is a step, a line of the tablature is a string
        drag.current = { id: f.ev.id, note, y, moved: 0, gap: string ? (sb?.tab?.gap ?? 10) * 2 : (sb?.gap ?? 6), string }
        ;(e.currentTarget as Element).setPointerCapture(e.pointerId)
      }
      return
    }
    const sb = staffAt(geo, x, y)
    if (sb && y > sb.top - sb.gap * 2 && y < sb.bottom + sb.gap * 2) {
      S.selectMeasure(sb.part, sb.staff, sb.m, e.shiftKey)
      if (e.pointerType !== 'mouse') return
      sweep.current = `${sb.part}.${sb.staff}.${sb.m}`
      ;(e.currentTarget as Element).setPointerCapture(e.pointerId)
    } else if (!e.shiftKey) S.set({ sel: { kind: 'none' } })
  }
  const moveP = (e: PE) => {
    const { x, y } = place(e)
    const a = aim.current
    if (a) {
      if (e.pointerId !== a.id) return
      a.at = { x: e.clientX, y: e.clientY }
      if (a.on) setHover((a.hover = follow(a)))
      else if (Math.hypot(a.at.x - a.from.x, a.at.y - a.from.y) > 9) letGo()
      return
    }
    const d = drag.current
    if (d) {
      const n = Math.round((d.y - y) / (d.gap / 2))
      if (n !== d.moved && (d.moved || Math.abs(d.y - y) > d.gap * 0.7)) {
        const by = n - d.moved
        d.moved = n
        if (d.string) return S.putString(d.note, d.string - n)
        S.edit((dr) => movePitch(dr, [d.id], d.note, by, 'dia'), { key: 'drag-' + d.note })
        const f = findEvent(S.get().score, d.id)
        if (f) player.preview(S.get().score, f.pos.part, S.sounding(f.ev, d.note))
      }
      return
    }
    if (sweep.current) {
      const sb = staffAt(geo, x, y)
      const at = sb && `${sb.part}.${sb.staff}.${sb.m}`
      if (!at || at === sweep.current) return
      sweep.current = at
      return S.selectMeasure(sb.part, sb.staff, sb.m, true)
    }
    if (!write || e.pointerType === 'touch') return
    point(x, y, e.shiftKey)
  }
  const up = (e: PE) => {
    drag.current = undefined
    sweep.current = ''
    const a = aim.current
    if (!a || e.pointerId !== a.id) return
    letGo()
    if (e.type === 'pointercancel') return
    if (a.on) return a.hover && writeAt(a.hover.x, a.hover.y, false, a.hover.row)
    const { x, y } = place({ clientX: a.from.x, clientY: a.from.y })
    writeAt(x, y, false)
  }
  const dbl = (e: React.MouseEvent) => {
    const t = e.target as Element
    if (t.closest('g.harm, g.fret')) return S.startChord()
    const v = t.closest('g.verse')
    if (v) {
      const [, no, id] = /^ly-(\d+)-(.+)$/.exec(v.id)!
      S.select(id)
      return S.startLyrics(Number(no))
    }
    const { x, y } = place(e)
    if (itemAt(geo, [AFTER], x, y)) return S.set({ entry: { kind: 'after' }, write: false })
    if (t.closest('g.pgHead')) S.set({ panel: 'score' })
  }

  return {
    onPointerDown: down,
    onPointerMove: moveP,
    onPointerUp: up,
    onPointerCancel: up,
    onPointerLeave: () => !aim.current && setHover(undefined),
    onContextMenu: (e: React.MouseEvent) => aim.current && e.preventDefault(),
    onDoubleClick: dbl,
  }
}
