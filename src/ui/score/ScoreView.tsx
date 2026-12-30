/** The score on the screen, with what lies over it: caret, loop, selected bars, pale notes, playhead */
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { evTicks } from '../../model/duration'
import { isEmpty, measureLen, staffList } from '../../model/score'
import { articId, tabId } from '../../model/tab'
import { useZoomWheel } from '../bits'
import * as S from '../store'
import { useStore } from '../store'
import { AfterField } from './AfterField'
import { EntryField } from './EntryField'
import { reveal, systemRuns, xOfTick } from './geometry'
import { Ghost, Lens } from './Ghost'
import { Guide } from './Guide'
import { Playhead } from './Playhead'
import { Review } from './Review'
import { useDrawing } from './useDrawing'
import { usePointer } from './usePointer'
import { useWriting } from './useWriting'

export function ScoreView() {
  const score = useStore((s) => s.score)
  const zoom = useStore((s) => s.zoom)
  const flow = useStore((s) => s.flow)
  const sel = useStore((s) => s.sel)
  const write = useStore((s) => s.write)
  const caret = useStore((s) => s.caret)
  const entry = useStore((s) => s.entry)
  const loop = useStore((s) => s.loop)
  const playing = useStore((s) => s.playing)
  const scroller = useRef<HTMLDivElement>(null)
  const pages = useRef<HTMLDivElement>(null)
  const { art, error, geo, height } = useDrawing(scroller, pages)
  const writing = useWriting(geo, art?.eng)
  const { offer, waits, aiming, hover } = writing
  const pointer = usePointer(scroller, pages, geo, writing)
  useZoomWheel(scroller, (by) => S.setZoom(zoom * by))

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
      <div className={`desk${write ? ' writing' : ''}${flow ? ' flow' : ''}`} {...pointer}>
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
          {entry && (entry.kind === 'after' ? <AfterField geo={geo} /> : <EntryField geo={geo} entry={entry} />)}
        </div>
        </div>
        {!art && !error && <p className="wait">Setting the first page…</p>}
        {error && <p className="wait bad">The score could not be displayed: {error}</p>}
      </div>
    </div>
      {offer && aiming && <Lens ghost={offer.ghost} pages={pages} zoom={zoom} finger={hover!.finger!} middle={offer.middle} />}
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
