/** The note that a click or a finger would write, and the enlarged view of it while a finger is on the staff. */
import { useLayoutEffect, useRef, type RefObject } from 'react'
import type { Base } from '../../model/types'

export interface GhostNote {
  x: number
  y: number
  /** Distance between two staff lines */
  gap: number
  /** Steps above the middle line */
  pos: number
  /** The page it is on */
  page: number
  label: string
  /** The sound of it, nothing for a rest */
  midi?: number
  base: Base
  dots: number
}
const FLAGS: Partial<Record<Base, number>> = { 8: 1, 16: 2, 32: 3, 64: 4 }

/** Drawn like the note it will be, measured in staff spaces; one that is `written` waits for the engraver */
export function Ghost({ g, written }: { g: GhostNote; written?: boolean }) {
  const rest = g.midi === undefined
  const up = g.pos < 0
  const open = g.base <= 2
  // ledger lines above and below the staff
  const lines = Array.from({ length: Math.max(0, Math.floor((Math.abs(g.pos) - 4) / 2)) }, (_, i) => ((Math.abs(g.pos) - 6 - 2 * i) / 2) * Math.sign(g.pos))
  return (
    <div className={written ? 'ghost written' : 'ghost'} style={{ left: g.x, top: g.y, fontSize: g.gap }}>
      {!rest && (
        <svg viewBox="-1 -4 4 8" aria-hidden>
          {lines.map((y) => (
            <path key={y} d={`M-.4 ${y}h2`} strokeWidth=".12" />
          ))}
          <ellipse cx=".6" rx={open ? 0.54 : 0.62} ry={open ? 0.36 : 0.45} transform="rotate(-22 .6 0)" fill={open ? 'none' : 'currentColor'} strokeWidth={open ? 0.18 : 0} />
          {g.base > 1 && <path d={up ? 'M1.13 -.2V-3.5' : 'M.07 .2V3.5'} strokeWidth=".13" />}
          {Array.from({ length: FLAGS[g.base] ?? 0 }, (_, i) => (
            <path key={i} d={up ? `M1.13 ${i * 0.7 - 3.5}c.1 .7 1 .8 .8 1.7` : `M.07 ${3.5 - i * 0.7}c.1 -.7 1 -.8 .8 -1.7`} strokeWidth=".2" />
          ))}
          {g.dots > 0 && <circle cx="1.75" cy={g.pos % 2 ? 0 : -0.5} r=".19" fill="currentColor" stroke="none" />}
        </svg>
      )}
      <span className={up ? 'below' : ''}>{g.label}</span>
    </div>
  )
}

const WIDTH = 220
const HEIGHT = 150
/** An enlarged piece of the page above the finger that hides it */
export function Lens({ ghost, pages, zoom, finger, middle }: { ghost: GhostNote; pages: RefObject<HTMLDivElement | null>; zoom: number; finger: { x: number; y: number }; middle: number }) {
  const copy = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const page = pages.current?.children[ghost.page] as HTMLElement | undefined
    if (!page) return
    const el = page.cloneNode(true) as HTMLElement
    Object.assign(el.style, { position: 'absolute', left: page.offsetLeft + 'px', top: page.offsetTop + 'px' })
    copy.current!.replaceChildren(el)
  }, [pages, ghost.page])
  const scale = Math.min(4, Math.max(1.4, 17 / (ghost.gap * zoom)))
  // the staff stays in sight, however far the note is from it
  const y = middle + (ghost.y - middle) * 0.6
  const over = finger.y - HEIGHT - 44
  // without room above, beside the finger
  const left = over >= 8 ? finger.x - WIDTH / 2 : finger.x > innerWidth / 2 ? finger.x - WIDTH - 40 : finger.x + 40
  return (
    <div className="lens" style={{ width: WIDTH, height: HEIGHT, left: Math.min(innerWidth - WIDTH - 8, Math.max(8, left)), top: Math.max(8, over) }}>
      <div style={{ transform: `translate(${WIDTH * 0.42}px, ${HEIGHT / 2}px) scale(${scale}) translate(${-ghost.x * zoom}px, ${-y * zoom}px)` }}>
        <div ref={copy} />
        <div className="overlay" style={{ transform: `scale(${zoom})` }}>
          <Ghost g={{ ...ghost, label: '' }} />
        </div>
      </div>
      <b>{ghost.label}</b>
    </div>
  )
}
