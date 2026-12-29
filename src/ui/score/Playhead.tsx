/** Moving line and highlighted notes during playback. */
import { useEffect, useRef, type RefObject } from 'react'
import { player } from '../../audio/player'
import { evTicks } from '../../model/duration'
import { articId, tabId } from '../../model/tab'
import * as S from '../store'
import { useStore } from '../store'
import { reveal, xOfTick, type Geometry, type StaffBox } from './geometry'

export function Playhead({ geo, scroller }: { geo: Geometry; scroller: RefObject<HTMLDivElement | null> }) {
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
