import { Check, ChevronLeft, ChevronRight, X } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as PE } from 'react'
import { player } from '../audio/player'
import { durTicks, evTicks } from '../model/duration'
import * as E from '../model/edit'
import { CLEF_MID, keyAlter, midiOf, pitchFromDia, pitchLabel } from '../model/pitch'
import { barNumber, clefAt, eventAt, findEvent, isEmpty, iterVoice, measureLen, note, staffList } from '../model/score'
import { slashAt } from '../model/slash'
import { articId, tabId } from '../model/tab'
import type { Dur, Ev } from '../model/types'
import type { EngraveOptions } from '../render/engrave'
import { drawAsync } from '../render/client'
import { patched, show, type Drawing, type Sheet } from '../render/sheet'
import { alongRow, forgetPlaces, itemAt, measureGeometry, onTab, slashesOf, staffAt, xOfTick, type Geometry, type StaffBox } from './geometry'
import { savePicture } from './library'
import * as S from './store'
import { useStore } from './store'
import { EntryField } from './EntryField'
import { Btn, useZoomWheel } from './bits'
import { Ghost, Lens, type GhostNote } from './Ghost'
import { InsertIcon, NoteIcon, RepitchIcon } from './icons'

const PX = 96 / 25.4 // CSS pixels per mm at zoom 1
/** How long a finger rests on the staff before it chooses a pitch instead of scrolling, in ms */
const HOLD = 160
/** How far a finger moves for one step on the staff, in CSS pixels */
const STEP = 11

/** After changed lines have been drawn, the rest follows when nothing is written for so long, in ms */
const REST = 300
const pause = (ms: number) => new Promise((ok) => setTimeout(ok, ms))

/** Where the mouse or a finger points while notes are written */
interface Hover {
  x: number
  y: number
  shift: boolean
  /** A finger stays on the staff it has touched */
  row?: StaffBox
  finger?: { x: number; y: number }
}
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

export function ScoreView() {
  const score = useStore((s) => s.score)
  const zoom = useStore((s) => s.zoom)
  const viewPart = useStore((s) => s.viewPart)
  const flow = useStore((s) => s.flow)
  const sel = useStore((s) => s.sel)
  const write = useStore((s) => s.write)
  const caret = useStore((s) => s.caret)
  const entry = useStore((s) => s.entry)
  const loop = useStore((s) => s.loop)
  const playing = useStore((s) => s.playing)
  const starting = useStore((s) => s.starting)
  const stored = useStore((s) => s.stored)
  /** `look` tells apart ways to show the same score; a rough one still has its old line breaks */
  const [art, setArt] = useState<{ eng: Drawing; score: typeof score; look: string; rough?: boolean }>()
  const [error, setError] = useState('')
  const [geo, setGeo] = useState<Geometry>({ staves: [], items: new Map() })
  const scroller = useRef<HTMLDivElement>(null)
  const pages = useRef<HTMLDivElement>(null)

  const busy = useRef(false)
  const want = useRef<{ score: typeof score; options: EngraveOptions }>(undefined)
  const wake = useRef(() => {})
  /** The last drawing, how long it took to make all of it, and what it shows */
  const last = useRef<{ eng: Drawing; look: string; took: number }>(undefined)
  const [room, setRoom] = useState(0)
  const [height, setHeight] = useState(0)
  useEffect(() => {
    const ob = new ResizeObserver(([e]) => {
      setRoom(Math.round(e.contentRect.width / 20) * 20)
      setHeight(Math.round(e.contentRect.height))
    })
    ob.observe(scroller.current!)
    return () => ob.disconnect()
  }, [])
  // width of the page in the flowing view, 1/10 mm
  const wide = flow && room ? Math.max(420, Math.round((((room - 24) / PX) * 10) / zoom)) : 0
  // draws the latest version and skips those in between: first the lines that have changed, then, in a pause, everything
  const pump = useCallback(async () => {
    if (busy.current) return
    busy.current = true
    let rough: { job: NonNullable<typeof want.current>; since: number } | undefined
    while (want.current || rough) {
      // in the middle of writing it comes too, but not too often
      if (!want.current && performance.now() - rough!.since < Math.max(1500, 8 * (last.current?.took ?? 0))) await Promise.race([pause(REST), new Promise<void>((ok) => (wake.current = ok))])
      const job = want.current ?? rough!.job
      const all = !want.current
      want.current = undefined
      const look = JSON.stringify(job.options)
      const { id, stored } = S.get()
      const pic = S.picture
      if (!last.current && pic?.score === id && pic.updated === stored?.updated && stored.score === job.score && pic.look === look) setArt({ eng: pic.drawing, score: job.score, look, rough: true })
      try {
        const start = performance.now()
        const old = last.current
        const r = await drawAsync(job.score, job.options, all || old?.look !== look ? 'all' : 'changes')
        if ('sheets' in r) {
          last.current = { eng: r, look, took: performance.now() - start }
          rough = undefined
        } else {
          last.current = { ...old!, eng: patched(old!.eng, r) }
          rough = { job, since: rough?.since ?? start }
        }
        setArt({ eng: last.current.eng, look, score: job.score, rough: !!rough })
        setError('')
      } catch (e) {
        rough = undefined
        last.current = undefined
        setError(e instanceof Error ? e.message : String(e))
      }
    }
    busy.current = false
  }, [])
  useEffect(() => {
    if (starting || (flow && !wide)) return
    want.current = { score, options: { parts: viewPart === null ? undefined : [viewPart], ...(wide && { continuous: true, width: wide }) } }
    wake.current()
    void pump()
  }, [score, viewPart, flow, wide, starting, pump])
  useEffect(() => {
    // kept for the next start, once it is what has been saved
    if (!art || art.rough || art.score !== stored?.score || viewPart !== null) return
    const { id } = S.get()
    const timer = setTimeout(() => void savePicture({ id: 'last', score: id, updated: stored.updated, look: art.look, drawing: art.eng }).catch(() => {}), 1000)
    return () => clearTimeout(timer)
  }, [art, stored, viewPart])

  const shown = useRef<Sheet[]>([])
  useLayoutEffect(() => {
    const root = pages.current
    if (!root || !art) return
    const { sheets, width, height, continuous } = art.eng
    while (root.children.length > sheets.length) root.lastElementChild!.remove()
    sheets.forEach((sheet, i) => {
      let el = root.children[i] as HTMLElement | undefined
      const old = el && shown.current[i]
      if (!el) {
        el = document.createElement('div')
        el.className = 'page'
        root.append(el)
      }
      show(el, sheet, old)
      el.style.width = width * PX * zoom + 'px'
      el.style.height = continuous ? 'auto' : height * PX * zoom + 'px'
    })
    shown.current = sheets
    setGeo(measureGeometry(root, zoom))
  }, [art, zoom])
  useEffect(() => {
    // text metrics change once the score font has arrived
    const again = () => {
      forgetPlaces()
      if (pages.current) setGeo(measureGeometry(pages.current, S.get().zoom))
    }
    void document.fonts?.ready.then(again)
    document.fonts?.addEventListener('loadingdone', again)
    return () => document.fonts?.removeEventListener('loadingdone', again)
  }, [])

  // selection highlighting
  useLayoutEffect(() => {
    const root = pages.current
    if (!root) return
    root.querySelectorAll('.sel').forEach((e) => e.classList.remove('sel'))
    const ids = sel.kind === 'chord' ? [sel.id, 'fd-' + sel.id] : sel.kind === 'ev' && sel.note && sel.a === sel.b ? [sel.note] : S.selIds()
    for (const id of ids) for (const x of [id, tabId(id), articId(id)]) document.getElementById(x)?.classList.add('sel')
  }, [sel, art, score])

  // keep the caret or selection in view while editing
  useEffect(() => {
    if (playing || !scroller.current) return
    const id = sel.kind === 'ev' ? sel.b : sel.kind === 'chord' ? sel.id : undefined
    const corner = sel.kind === 'bars' ? { ...staffList(S.get().score)[sel.b.row], m: sel.b.m } : undefined
    const st = corner && geo.staves.find((q) => q.m === corner.m && q.part === corner.part && q.staff === corner.staff)
    const b = st ? { y: st.top, h: st.gap * 4 } : id ? geo.items.get(id) : undefined
    if (b) reveal(scroller.current, b.y * zoom, b.h * zoom)
  }, [sel, geo, zoom, playing, height])

  const place = useCallback((e: { clientX: number; clientY: number }) => {
    const r = pages.current!.getBoundingClientRect()
    return { x: (e.clientX - r.left) / zoom, y: (e.clientY - r.top) / zoom }
  }, [zoom])

  // ---------------------------------------------------------------- pointer
  const [hover, setHover] = useState<Hover>()
  /** Where the mouse has just written; the note there is not offered for replacement at once */
  const rested = useRef<{ x: number; y: number } | undefined>(undefined)
  /** The note that has been written, until it is engraved */
  const [fresh, setFresh] = useState<{ ghost: GhostNote; gone: ReturnType<typeof S.replacedAt>; after: Drawing | undefined }>()
  const waits = fresh && fresh.after === art?.eng ? fresh : undefined
  /** A finger while notes are written: it taps, scrolls, or chooses a pitch after resting for a moment */
  const aim = useRef<Aim | undefined>(undefined)
  /** The bar the mouse has reached while it selects bars */
  const sweep = useRef('')
  const drag = useRef<{ id: string; note: string; y: number; moved: number; gap: number; string?: number } | undefined>(undefined)

  /** Position and pitch under the pointer for note entry. */
  const slotAt = useCallback((x: number, y: number, row?: StaffBox) => {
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
    p.alter = st.alter ?? (part.percussion ? 0 : keyAlter(E.partKey(sc, sb.part, sb.m), p.step))
    return { sb, l, tick, p, pos, y: sb.top + 2 * sb.gap - (pos * sb.gap) / 2, len }
  }, [geo])

  const ghostOf = useCallback(
    (slot: NonNullable<ReturnType<typeof slotAt>>, own: Ev | undefined, len: Dur): GhostNote => {
      // over a note in its place, not beside it
      const x = (own && geo.items.get(own.notes[0].id)?.x) ?? xOfTick(geo, S.get().score, slot.sb, slot.tick, slot.len, (q) => evTicks(q, slot.len))
      return { x, y: slot.y, gap: slot.sb.gap, pos: slot.pos, page: slot.sb.page, label: pitchLabel(slot.p), midi: midiOf(slot.p), base: len.base, dots: len.dots }
    },
    [geo],
  )
  /** Writes at a point of the staff what the ghost shows there. */
  const writeAt = (x: number, y: number, shift: boolean, row?: StaffBox) => {
    const st = S.get()
    const slot = slotAt(x, y, row)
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
    const now = !st.rest && { ghost: { ...ghostOf(slot, own, st.repitch ? own!.dur : { base: st.dur, dots: st.dots }), label: '' }, gone: S.replacedAt(at, pitches), after: art?.eng }
    S.writeNotes(at, pitches)
    if (now && S.get().score !== st.score) setFresh(now)
  }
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
  }, [])
  useEffect(() => {
    if (!write) letGo()
  }, [write, letGo])
  useEffect(() => {
    // the page must not scroll under a finger that chooses a pitch; React's own handler could not prevent it
    const el = scroller.current!
    const still = (e: TouchEvent) => aim.current?.on && e.cancelable && e.preventDefault()
    el.addEventListener('touchmove', still, { passive: false })
    return () => el.removeEventListener('touchmove', still)
  }, [])

  const down = (e: PE) => {
    if (e.button !== 0) return
    const t = e.target as Element
    if (t.closest('input, .entry')) return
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
        S.edit((dr) => E.movePitch(dr, [d.id], d.note, by, 'dia'), { key: 'drag-' + d.note })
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
    const r = rested.current
    if (r && Math.hypot(x - r.x, y - r.y) < 5) return
    rested.current = undefined
    setHover({ x, y, shift: e.shiftKey })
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
    if (t.closest('g.stanzas')) S.set({ panel: 'lyrics' })
    if (t.closest('g.pgHead')) S.set({ panel: 'score' })
  }

  useZoomWheel(scroller, (by) => S.setZoom(zoom * by))

  // what a click would write, and what it would replace; both follow the keys as well as the mouse
  const entering = useStore((s) => (s.write ? [s.dur, s.dots, s.rest, s.repitch, s.insert, s.voice, s.alter].join() : ''))
  const offer = useMemo(() => {
    const slot = entering && hover ? slotAt(hover.x, hover.y, hover.row) : undefined
    if (!slot || !hover || (!hover.row && onTab(slot.sb, hover.y))) return
    const { rest, repitch, dur, dots } = S.get()
    const at = { ...slot.l, m: slot.sb.m, tick: slot.tick }
    const there = eventAt(score, at, at.m, at.tick)
    const own = there?.ev.notes.length && there.pos.tick === at.tick ? there.ev : undefined
    if (repitch && !own) return
    const adds = hover.shift && !!own
    const silent = rest && !repitch && !adds
    const len = repitch || adds ? own!.dur : { base: dur, dots }
    const mark = ghostOf(slot, own, len)
    const ghost: GhostNote = silent ? { ...mark, label: 'Rest', midi: undefined } : { ...mark, label: (adds ? '+ ' : '') + mark.label }
    return { ghost, at, adds, p: slot.p, silent, middle: slot.sb.top + 2 * slot.sb.gap }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entering, hover, slotAt, ghostOf, score])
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
  }, [gone, art, aiming])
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

  const caretBox = useMemo(() => {
    if (!caret || !write) return
    const sb = geo.staves.find((q) => q.m === caret.m && q.part === caret.part && q.staff === caret.staff)
    if (!sb) return
    const len = measureLen(score, caret.m)
    return { x: xOfTick(geo, score, sb, caret.tick, len, (q) => evTicks(q, len)), sb }
  }, [caret, write, geo, score])

  const loopBoxes = useMemo(() => (loop ? systemRuns(geo, loop[0], loop[1]) : []), [geo, loop])
  const barBoxes = useMemo(() => {
    const b = sel.kind === 'bars' && S.selBars()
    if (!b) return []
    const rows = new Set(staffList(score).slice(b.top, b.bottom + 1).map((r) => `${r.part}.${r.staff}`))
    return systemRuns({ ...geo, staves: geo.staves.filter((s) => rows.has(`${s.part}.${s.staff}`)) }, b.from, b.to)
  }, [geo, sel, score])
  const marks = useMemo(() => S.marked(score).flatMap((m) => systemRuns(geo, m, m)), [geo, score])

  return (
    <div className="score">
    <Review />
    {write && <Guide />}
    <div className="scroller" ref={scroller}>
      <div className={`desk${write ? ' writing' : ''}${flow ? ' flow' : ''}`} onPointerDown={down} onPointerMove={moveP} onPointerUp={up} onPointerCancel={up} onPointerLeave={() => !aim.current && setHover(undefined)} onContextMenu={(e) => aim.current && e.preventDefault()} onDoubleClick={dbl}>
        <div className="stage">
        <div ref={pages} className="pages" />
        <div className="overlay" style={{ transform: `scale(${zoom})` }}>
          {Object.entries({ mark: marks, bars: barBoxes, loop: loopBoxes }).flatMap(([kind, list]) =>
            list.map((b, i) => <div key={kind + i} className={kind} style={{ left: b.x, top: b.y, width: b.w, height: b.h }} />),
          )}
          {caretBox && <div className="caret" style={{ left: caretBox.x - 3, top: caretBox.sb.top - caretBox.sb.gap * 1.5, height: (caretBox.sb.tab?.only ? caretBox.sb.bottom - caretBox.sb.top : caretBox.sb.gap * 4) + caretBox.sb.gap * 3 }} />}
          {offer && <Ghost g={offer.ghost} />}
          {waits && <Ghost g={waits.ghost} written />}
          <Playhead geo={geo} scroller={scroller} />
          {entry && <EntryField geo={geo} />}
        </div>
        </div>
        {!art && !error && <p className="wait">Setting the first page…</p>}
        {error && <p className="wait bad">The score could not be displayed: {error}</p>}
      </div>
    </div>
      {aiming && <Lens ghost={offer.ghost} pages={pages} zoom={zoom} finger={hover!.finger!} middle={offer.middle} />}
      {art && isEmpty(score) && !write && !entry && (
        <div className="hint">
          <span className="keys">
            Click <b>Write notes</b> above and then the staff, or press <kbd>N</kbd> and type note names <kbd>A</kbd>–<kbd>G</kbd>.
          </span>
          <span className="touch">Tap <b>Write notes</b>, then tap the staff.</span>
        </div>
      )}
    </div>
  )
}

function reveal(el: HTMLElement, y: number, h: number) {
  const top = el.scrollTop
  const pad = Math.min(90, el.clientHeight / 4)
  if (y - pad < top) el.scrollTo({ top: Math.max(0, y - pad), behavior: 'smooth' })
  else if (y + h + pad > top + el.clientHeight) el.scrollTo({ top: y + h + pad - el.clientHeight, behavior: 'smooth' })
}
/** Chooses what writing does with the notes that are there, and says how it works. */
function Guide() {
  const insert = useStore((s) => s.insert)
  const repitch = useStore((s) => s.repitch)
  return (
    <div className="guide" role="group" aria-label="Writing notes">
      <div className="ways">
        <Btn className="labelled" tip="New notes replace what is there" aria-label="Replace" on={!insert && !repitch} onClick={() => (repitch ? S.setRepitch(false) : S.setInsert(false))}>
          <NoteIcon base={4} /> Replace
        </Btn>
        <Btn className="labelled" tip="New notes push the later ones back (U)" aria-label="Insert" on={insert} onClick={() => S.setInsert(true)}>
          <InsertIcon /> Insert
        </Btn>
        <Btn className="labelled" tip="New pitches, same rhythm (Q)" aria-label="Pitch only" on={repitch} onClick={() => S.setRepitch(true)}>
          <RepitchIcon /> Pitch only
        </Btn>
      </div>
      <p role="status">
        <span className="keys">
          Click {repitch ? 'the notes' : 'the staff'} or type <kbd>A</kbd>–<kbd>G</kbd>
          {!repitch && <>, <kbd>R</kbd> for a rest</>}. {repitch ? 'The rhythm stays.' : insert ? 'Later notes move back.' : 'Pale notes are replaced.'}
        </span>
        <span className="touch">Tap, or hold and slide to the right pitch.</span>
      </p>
      <Btn className="labelled" tip="Stop writing (Esc)" onClick={() => S.setWrite(false)}>
        Done
      </Btn>
    </div>
  )
}
/** Leads from one marked bar to the next. */
function Review() {
  const s = useStore((x) => x)
  const list = S.marked(s.score)
  if (!list.length) return null
  const m = S.hasSel(s) ? S.selMeasures(s)[0] : -1
  const at = list.indexOf(m)
  return (
    <div className="review" role="region" aria-label="Marked bars">
      <p>
        {at < 0 ? (
          list.length === 1 ? 'One bar to check' : `${list.length} bars to check`
        ) : (
          <>
            <b>Bar {barNumber(s.score, m)}</b>
            {s.score.measures[m].check === 'rhythm' && <span className="why">The note values did not add up here</span>}
            <span>
              {at + 1} of {list.length}
            </span>
          </>
        )}
      </p>
      <Btn tip="Marked bar before" onClick={() => S.nextMarked(-1)}>
        <ChevronLeft />
      </Btn>
      <Btn tip="Next marked bar (V)" onClick={() => S.nextMarked()}>
        <ChevronRight />
      </Btn>
      <Btn className="labelled" tip="Take the mark away and go to the next bar (Shift+V)" disabled={at < 0} onClick={() => S.settle(m)}>
        <Check />
        Looks right
      </Btn>
      <Btn
        tip="Take all marks away"
        onClick={() => {
          S.edit((d) => d.measures.forEach((q) => void delete q.check))
          S.toast('The marks are gone. Undo brings them back.')
        }}
      >
        <X />
      </Btn>
    </div>
  )
}
/** One rectangle per system for a range of measures. */
function systemRuns(g: Geometry, a: number, b: number) {
  const rows = new Map<number, { x: number; y: number; r: number; bottom: number }>()
  const list = g.staves.filter((s) => s.m >= a && s.m <= b)
  const topOf = (m: number) => list.filter((s) => s.m === m)
  for (let m = a; m <= b; m++) {
    const st = topOf(m)
    if (!st.length) continue
    const y = Math.min(...st.map((s) => s.top))
    const bottom = Math.max(...st.map((s) => s.bottom))
    const key = Math.round(y / 4)
    const e = [...rows.entries()].find(([k]) => Math.abs(k - key) < 3)?.[1]
    if (e) e.r = Math.max(e.r, st[0].x + st[0].w)
    else rows.set(key, { x: st[0].x, y, r: st[0].x + st[0].w, bottom })
  }
  return [...rows.values()].map((r) => ({ x: r.x, y: r.y - 6, w: r.r - r.x, h: r.bottom - r.y + 12 }))
}

/** Moving line and highlighted notes during playback. */
function Playhead({ geo, scroller }: { geo: Geometry; scroller: React.RefObject<HTMLDivElement | null> }) {
  const playing = useStore((s) => s.playing)
  const line = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!playing) return
    let raf = 0
    let lit: Element[] = []
    let row = -1
    const byM = new Map<number, StaffBox[]>()
    for (const s of geo.staves) byM.set(s.m, [...(byM.get(s.m) ?? []), s])
    const tick = () => {
      raf = requestAnimationFrame(tick)
      const tl = player.timeline
      const el = line.current
      if (!tl || !el) return
      const t = player.position()
      const sl = tl.slots.find((s) => t < s.t + s.dur) ?? tl.slots[tl.slots.length - 1]
      const st = sl && byM.get(sl.m)
      if (!st) return
      const sc = S.get().score
      const x = xOfTick(geo, sc, st[0], ((t - sl.t) / sl.dur) * sl.len, sl.len, (q) => evTicks(q, sl.len))
      const y = Math.min(...st.map((s) => s.top)) - st[0].gap * 2
      const h = Math.max(...st.map((s) => s.bottom)) + st[0].gap * 2 - y
      el.style.cssText = `display:block;transform:translate(${x}px,${y}px);height:${h}px`
      if (Math.abs(y - row) > 2 && scroller.current) {
        row = y
        reveal(scroller.current, y * S.get().zoom, (h + 60) * S.get().zoom)
      }
      const now: Element[] = []
      for (const n of tl.notes) {
        if (n.t > t) break
        if (n.id && n.t + n.dur > t) {
          for (const id of [n.id, tabId(n.id), articId(n.id)]) {
            const e = document.getElementById(id)
            if (e) now.push(e)
          }
        }
      }
      for (const e of lit) if (!now.includes(e)) e.classList.remove('lit')
      for (const e of now) e.classList.add('lit')
      lit = now
    }
    tick()
    return () => {
      cancelAnimationFrame(raf)
      lit.forEach((e) => e.classList.remove('lit'))
    }
  }, [playing, geo, scroller])
  return <div ref={line} className="playhead" style={{ display: playing ? undefined : 'none' }} />
}
