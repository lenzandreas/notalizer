/** Draws the score in the worker, puts the pages on the screen and measures them. */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import type { EngraveOptions } from '../../render/engrave'
import { drawAsync } from '../../render/client'
import { patched, show, type Drawing, type Sheet } from '../../render/sheet'
import { savePicture } from '../library'
import * as S from '../store'
import { useStore } from '../store'
import { forgetPlaces, measureGeometry, type Geometry } from './geometry'

const PX = 96 / 25.4 // CSS pixels per mm at zoom 1
/** After changed lines have been drawn, the rest follows when nothing is written for so long, in ms */
const REST = 300
const pause = (ms: number) => new Promise((ok) => setTimeout(ok, ms))

/** `height` is that of the window onto the pages. */
export function useDrawing(scroller: RefObject<HTMLDivElement | null>, pages: RefObject<HTMLDivElement | null>) {
  const score = useStore((s) => s.score)
  const zoom = useStore((s) => s.zoom)
  const viewPart = useStore((s) => s.viewPart)
  const flow = useStore((s) => s.flow)
  const starting = useStore((s) => s.starting)
  const stored = useStore((s) => s.stored)
  /** `look` tells apart ways to show the same score; a rough one still has its old line breaks */
  const [art, setArt] = useState<{ eng: Drawing; score: typeof score; look: string; rough?: boolean }>()
  const [error, setError] = useState('')
  const [geo, setGeo] = useState<Geometry>({ staves: [], items: new Map() })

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
  }, [scroller])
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
  }, [art, zoom, pages])
  useEffect(() => {
    // text metrics change once the score font has arrived
    const again = () => {
      forgetPlaces()
      if (pages.current) setGeo(measureGeometry(pages.current, S.get().zoom))
    }
    void document.fonts?.ready.then(again)
    document.fonts?.addEventListener('loadingdone', again)
    return () => document.fonts?.removeEventListener('loadingdone', again)
  }, [pages])

  return { art, error, geo, height }
}
