import { Check, ChevronLeft, ChevronRight, X } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as PE } from 'react'
import { player } from '../audio/player'
import { durTicks, evTicks } from '../model/duration'
import * as E from '../model/edit'
import { CLEF_MID, keyAlter, pitchFromDia, pitchLabel } from '../model/pitch'
import { barNumber, clefAt, eventAt, findEvent, isEmpty, iterVoice, measureLen, staffList } from '../model/score'
import { slashAt } from '../model/slash'
import { articId, tabId } from '../model/tab'
import type { Engraving } from '../render/engrave'
import { engraveAsync } from '../render/client'
import { itemAt, measureGeometry, onTab, slashesOf, staffAt, xOfTick, type Geometry, type StaffBox } from './geometry'
import * as S from './store'
import { useStore } from './store'
import { EntryField } from './EntryField'
import { Btn, useZoomWheel } from './bits'

const PX = 96 / 25.4 // CSS pixels per mm at zoom 1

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
  const [art, setArt] = useState<{ eng: Engraving; score: typeof score }>()
  const [error, setError] = useState('')
  const [geo, setGeo] = useState<Geometry>({ staves: [], items: new Map() })
  const scroller = useRef<HTMLDivElement>(null)
  const pages = useRef<HTMLDivElement>(null)

  // engrave the latest version; skip intermediate ones while busy
  const busy = useRef(false)
  const want = useRef<{ score: typeof score; part: number | null; flow: number }>(undefined)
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
  const pump = useCallback(async () => {
    if (busy.current) return
    busy.current = true
    while (want.current) {
      const job = want.current
      want.current = undefined
      try {
        const eng = await engraveAsync(job.score, { parts: job.part === null ? undefined : [job.part], ...(job.flow && { continuous: true, width: job.flow }) })
        setArt({ eng, score: job.score })
        setError('')
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e))
      }
    }
    busy.current = false
  }, [])
  useEffect(() => {
    if (flow && !wide) return
    want.current = { score, part: viewPart, flow: wide }
    void pump()
  }, [score, viewPart, flow, wide, pump])

  const shown = useRef<string[]>([])
  useLayoutEffect(() => {
    const root = pages.current
    if (!root || !art) return
    // only touch pages that changed
    while (root.children.length > art.eng.pages.length) root.lastElementChild!.remove()
    art.eng.pages.forEach((svg, i) => {
      let el = root.children[i] as HTMLElement | undefined
      if (!el) {
        el = document.createElement('div')
        el.className = 'page'
        root.append(el)
        shown.current[i] = ''
      }
      if (shown.current[i] !== svg) {
        el.innerHTML = svg.replace(/^<\?xml[^>]*>\s*/, '')
        shown.current[i] = svg
      }
      el.style.width = art.eng.width * PX * zoom + 'px'
      el.style.height = art.eng.continuous ? 'auto' : art.eng.height * PX * zoom + 'px'
    })
    shown.current.length = art.eng.pages.length
    setGeo(measureGeometry(root, zoom))
  }, [art, zoom])
  useEffect(() => {
    // text metrics change once the score font has arrived
    void document.fonts?.ready.then(() => pages.current && setGeo(measureGeometry(pages.current, S.get().zoom)))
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
  const [ghost, setGhost] = useState<{ x: number; y: number; gap: number; label: string }>()
  /** The bar the mouse has reached while it selects bars */
  const sweep = useRef('')
  const drag = useRef<{ id: string; note: string; y: number; moved: number; gap: number; string?: number } | undefined>(undefined)

  /** Position and pitch under the pointer for note entry. */
  const slotAt = useCallback((x: number, y: number) => {
    const sb = staffAt(geo, x, y)
    if (!sb) return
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
    return { sb, l, tick, p, y: sb.top + 2 * sb.gap - (pos * sb.gap) / 2, len }
  }, [geo])

  const down = (e: PE) => {
    if (e.button !== 0) return
    const t = e.target as Element
    if (t.closest('input, .entry')) return
    const { x, y } = place(e)
    const st = S.get()
    if (st.entry) S.set({ entry: undefined })
    if (st.write) {
      const slot = slotAt(x, y)
      if (!slot) return
      e.preventDefault()
      const at = { ...slot.l, m: slot.sb.m, tick: slot.tick }
      if (onTab(slot.sb, y)) return S.setCaret(at)
      // only notes can get new pitches; elsewhere the next one is waited for
      if (st.repitch && !eventAt(st.score, at, at.m, at.tick)?.ev.notes.length) return S.setCaret(at)
      if (e.shiftKey) {
        const f = [...iterVoice(st.score, slot.l, slot.sb.m)].find((q) => q.pos.m === slot.sb.m && q.pos.tick === slot.tick)
        if (f?.ev.notes.length) return S.addNote(f.ev.id, slot.p)
      }
      S.writeNotes(at, st.rest ? [] : [slot.p])
      return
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
    const s = slotAt(x, y)
    if (!s || onTab(s.sb, y)) return setGhost(undefined)
    setGhost({ x: xOfTick(geo, S.get().score, s.sb, s.tick, s.len, (q) => evTicks(q, s.len)), y: s.y, gap: s.sb.gap, label: S.get().rest ? 'Rest' : pitchLabel(s.p) })
  }
  const up = () => {
    drag.current = undefined
    sweep.current = ''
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
      <div className={`desk${write ? ' writing' : ''}${flow ? ' flow' : ''}`} onPointerDown={down} onPointerMove={moveP} onPointerUp={up} onPointerCancel={up} onPointerLeave={() => setGhost(undefined)} onDoubleClick={dbl}>
        <div className="stage">
        <div ref={pages} className="pages" />
        <div className="overlay" style={{ transform: `scale(${zoom})` }}>
          {Object.entries({ mark: marks, bars: barBoxes, loop: loopBoxes }).flatMap(([kind, list]) =>
            list.map((b, i) => <div key={kind + i} className={kind} style={{ left: b.x, top: b.y, width: b.w, height: b.h }} />),
          )}
          {caretBox && <div className="caret" style={{ left: caretBox.x - 3, top: caretBox.sb.top - caretBox.sb.gap * 1.5, height: (caretBox.sb.tab?.only ? caretBox.sb.bottom - caretBox.sb.top : caretBox.sb.gap * 4) + caretBox.sb.gap * 3 }} />}
          {write && ghost && (
            <div className="ghost" style={{ left: ghost.x, top: ghost.y - ghost.gap / 2, width: ghost.gap * 1.3, height: ghost.gap }}>
              <span>{ghost.label}</span>
            </div>
          )}
          <Playhead geo={geo} scroller={scroller} />
          {entry && <EntryField geo={geo} />}
        </div>
        </div>
        {!art && !error && <p className="wait">Setting the first page…</p>}
        {error && <p className="wait bad">The score could not be displayed: {error}</p>}
      </div>
    </div>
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
/** Says what a click or a key does while notes are written. */
function Guide() {
  const s = useStore((x) => x)
  return (
    <div className="guide" role="status">
      <p>
        {s.repitch ? (
          <>
            <b>New pitches, same rhythm.</b> <span className="keys">Click the notes, or type <kbd>A</kbd>–<kbd>G</kbd>.</span>
            <span className="touch">Tap the new pitch over each note.</span>
          </>
        ) : (
          <>
            <b>{s.insert ? 'Inserting notes.' : 'Writing notes.'}</b>{' '}
            <span className="keys">
              Choose a length above, then click the staff or type <kbd>A</kbd>–<kbd>G</kbd>, <kbd>R</kbd> for a rest.
            </span>
            <span className="touch">Choose a length above, then tap the staff.</span> {s.insert ? 'Later notes move back.' : 'What is there is replaced.'}
          </>
        )}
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
      el.style.cssText = `display:block;left:${x}px;top:${y}px;height:${h}px`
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
