/** The scan or PDF a score was read from. It follows the selected bar, and a click in it selects the bar in the score. */
import { Columns2, Ellipsis, Rows2, Trash2, X, ZoomIn, ZoomOut } from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { player } from '../audio/player'
import type { Pictures } from '../omr/pdfjs'
import type { Place } from '../omr/page'
import { Btn, Menu, size, useMedia, useZoomWheel } from './bits'
import type { Original as Stored } from './library'
import { barAt, runs } from './places'
import * as S from './store'
import { useStore } from './store'

/** Narrower than this, a page is hard to read */
const LEAST = 640
/** Whether the window has room for two halves side by side */
export const useRoom = () => useMedia('(min-width: 700px)')
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))

interface Leaves {
  sizes: { width: number; height: number }[]
  /** Address of the picture, if it is not a PDF */
  url?: string
  pdf?: Pictures
}
function useLeaves(o: Stored): Leaves | 'bad' | undefined {
  const [leaves, setLeaves] = useState<Leaves | 'bad'>()
  useEffect(() => {
    let off = false
    let done = () => {}
    const load = async (): Promise<Leaves> => {
      if (new TextDecoder('latin1').decode(o.data.slice(0, 1024)).includes('%PDF')) {
        const { picturesOf } = await import('../omr/pdfjs')
        const pdf = await picturesOf(o.data)
        done = pdf.close
        return { sizes: pdf.sizes, pdf }
      }
      const url = URL.createObjectURL(new Blob([o.data], { type: o.type }))
      done = () => URL.revokeObjectURL(url)
      const img = new Image()
      img.src = url
      await img.decode()
      return { sizes: [{ width: img.naturalWidth, height: img.naturalHeight }], url }
    }
    setLeaves(undefined)
    load().then(
      (l) => (off ? done() : setLeaves(l)),
      (e) => {
        if (off) return done()
        console.error(e)
        setLeaves('bad')
      },
    )
    return () => {
      off = true
      done()
    }
  }, [o.data, o.type])
  return leaves
}

export function Original() {
  const file = useStore((s) => s.original)!
  const places = file.places!
  const score = useStore((s) => s.score)
  const roomy = useRoom()
  const beside = useStore((s) => s.beside) && roomy
  const sel = useStore((s) => s.sel)
  const caret = useStore((s) => s.caret)
  const leaves = useLeaves(file)
  const pane = useRef<HTMLElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const [share, setShare] = useState(() => clamp(Number(S.saved('share')) || 0.42, 0.15, 0.8))
  const [zoom, setZoom] = useState(() => clamp(Number(S.saved('original-zoom')) || 1, 0.4, 4))
  const [room, setRoom] = useState({ w: 0, h: 0 })
  const [leaf, setLeaf] = useState(0)
  useEffect(() => {
    const ob = new ResizeObserver(([e]) => setRoom({ w: Math.round(e.contentRect.width), h: Math.round(e.contentRect.height) }))
    ob.observe(scroller.current!)
    return () => ob.disconnect()
  }, [])
  const width = room.w && Math.round(Math.max(room.w, LEAST) * zoom)
  const scale = (z: number) => {
    const to = clamp(z, 0.4, 4)
    setZoom(to)
    S.keep('original-zoom', String(to))
  }

  const played = usePlayed()
  const chosen = sel.kind !== 'none' || caret ? S.selMeasures() : undefined
  const [from, to] = played >= 0 ? [played, played] : (chosen ?? [-1, -2])
  const now = useMemo(() => runs(score, places, from, to), [score, places, from, to])
  const marks = useMemo(() => S.marked(score).flatMap((m) => places[score.measures[m].id] ?? []), [score, places])
  // the end that moves while the selection grows
  const lead = played >= 0 ? played : sel.kind === 'bars' ? sel.b.m : from
  const at = lead >= 0 ? places[score.measures[lead]?.id] : undefined

  const ready = typeof leaves === 'object'
  const seen = useRef(false)
  useLayoutEffect(() => {
    const el = scroller.current
    if (!at || !ready || !width || !el) return
    const page = el.querySelectorAll<HTMLElement>('.leaf')[at.page]
    if (!page) return
    const go = (a: number, b: number, now: number, room: number) => {
      const edge = 14
      if (a - edge >= now && b + edge <= now + room) return now
      return b - a + 2 * edge > room ? a - edge : (a + b - room) / 2
    }
    const [w, h] = [page.offsetWidth, page.offsetHeight]
    const top = go(page.offsetTop + at.y0 * h, page.offsetTop + at.y1 * h, el.scrollTop, el.clientHeight)
    const left = go(page.offsetLeft + at.x0 * w, page.offsetLeft + at.x1 * w, el.scrollLeft, el.clientWidth)
    // short ways are shown, so that the eye can follow
    el.scrollTo({ top, left, behavior: seen.current && Math.abs(top - el.scrollTop) < el.clientHeight * 2 ? 'smooth' : 'auto' })
    seen.current = true
  }, [at, ready, width, room.h])

  const pick = (page: number, e: React.MouseEvent) => {
    const r = e.currentTarget.getBoundingClientRect()
    const m = barAt(score, places, page, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height)
    if (m !== undefined) S.goTo(m)
  }
  const resize = (v: number) => {
    const to = clamp(v, 0.15, 0.8)
    setShare(to)
    S.keep('share', to.toFixed(3))
  }
  useZoomWheel(scroller, (by) => scale(zoom * by))
  const count = ready ? leaves.sizes.length : 0
  return (
    <>
      <section className="original" aria-label="Original" ref={pane} style={{ flexBasis: `${share * 100}%` }}>
        <header>
          <p>
            <b>{file.name}</b>
            {count > 1 && (
              <span>
                Page {leaf + 1} of {count}
              </span>
            )}
            {lead >= 0 && !at && <span>This bar is not in the original</span>}
          </p>
          <Btn tip="Smaller original" disabled={zoom <= 0.4} onClick={() => scale(zoom / 1.2)}>
            <ZoomOut />
          </Btn>
          <Btn tip="Larger original" disabled={zoom >= 4} onClick={() => scale(zoom * 1.2)}>
            <ZoomIn />
          </Btn>
          {roomy && (
            <Btn tip={beside ? 'Original above the score' : 'Original beside the score'} onClick={() => S.setBeside(!beside)}>
              {beside ? <Rows2 /> : <Columns2 />}
            </Btn>
          )}
          <Menu tip="More" face={<Ellipsis />}>
            <button type="button" onClick={() => void S.dropOriginal()}>
              <Trash2 size={17} /> Remove the original from this browser ({size(file.data.byteLength)})
            </button>
          </Menu>
          <Btn tip="Hide the original" keys="O" onClick={() => S.setCompare(false)}>
            <X />
          </Btn>
        </header>
        <div
          className="leaves"
          ref={scroller}
          onScroll={(e) => {
            const el = e.currentTarget
            const list = [...el.querySelectorAll<HTMLElement>('.leaf')]
            setLeaf(Math.max(0, list.findLastIndex((q) => q.offsetTop < el.scrollTop + el.clientHeight / 2)))
          }}
        >
          {ready &&
            !!width &&
            leaves.sizes.map((q, i) => (
              <div key={i} className="leaf" style={{ width, height: Math.round((width * q.height) / q.width) }} onClick={(e) => pick(i, e)}>
                {leaves.pdf ? <Sheet pdf={leaves.pdf} page={i} width={width} /> : <img src={leaves.url} alt="" draggable={false} />}
                {marks.map((p, k) => p.page === i && <div key={k} className="mark" style={box(p)} />)}
                {now.map((p, k) => p.page === i && <div key={k} className="now" style={box(p)} />)}
              </div>
            ))}
          {leaves === 'bad' && <p className="wait bad">The original could not be displayed.</p>}
        </div>
      </section>
      <div
        className="divider"
        role="separator"
        tabIndex={0}
        aria-label="Size of the original"
        aria-orientation={beside ? 'vertical' : 'horizontal'}
        aria-valuemin={15}
        aria-valuemax={80}
        aria-valuenow={Math.round(share * 100)}
        onPointerDown={(e) => {
          e.preventDefault()
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerMove={(e) => {
          if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
          const r = pane.current!.parentElement!.getBoundingClientRect()
          resize(beside ? (e.clientX - r.left) / r.width : (e.clientY - r.top) / r.height)
        }}
        onKeyDown={(e) => {
          const by = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 }[e.key]
          if (!by) return
          e.preventDefault()
          resize(share + by * 0.04)
        }}
      />
    </>
  )
}
const box = (p: Place) => ({ left: `${p.x0 * 100}%`, top: `${p.y0 * 100}%`, width: `${(p.x1 - p.x0) * 100}%`, height: `${(p.y1 - p.y0) * 100}%` })

/** One page of a PDF, drawn only while it is near the visible part */
function Sheet({ pdf, page, width }: { pdf: Pictures; page: number; width: number }) {
  const host = useRef<HTMLDivElement>(null)
  const [near, setNear] = useState(false)
  useEffect(() => {
    const ob = new IntersectionObserver(([e]) => setNear(e.isIntersecting), { root: host.current!.closest('.leaves'), rootMargin: '60% 0px' })
    ob.observe(host.current!)
    return () => ob.disconnect()
  }, [])
  useEffect(() => {
    if (!near) return host.current!.replaceChildren()
    const stop = new AbortController()
    // while the size is changing, the picture there is stretched
    const wait = setTimeout(
      () =>
        void pdf.draw(page, Math.min(3200, Math.round(width * Math.min(2, devicePixelRatio || 1))), stop.signal).then(
          (c) => stop.signal.aborted || host.current?.replaceChildren(c),
          (e) => stop.signal.aborted || console.error(e),
        ),
      host.current!.firstChild ? 200 : 0,
    )
    return () => {
      clearTimeout(wait)
      stop.abort()
    }
  }, [pdf, page, width, near])
  return <div ref={host} style={{ height: '100%' }} />
}

/** The bar that sounds, or -1 */
function usePlayed(): number {
  const playing = useStore((s) => s.playing)
  const [m, setM] = useState(-1)
  useEffect(() => {
    if (!playing) return setM(-1)
    let raf = 0
    const tick = () => {
      raf = requestAnimationFrame(tick)
      const t = player.position()
      const slot = player.timeline?.slots.find((s) => t < s.t + s.dur)
      if (slot) setM(slot.m)
    }
    tick()
    return () => cancelAnimationFrame(raf)
  }, [playing])
  return m
}
