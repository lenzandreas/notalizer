/** The bar for playing, with speed, loop, metronome and zoom. */
import { Minus, Pause, Play, Plus, Repeat, SkipBack, Timer, LoaderCircle, WrapText } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { player } from '../audio/player'
import { barName } from '../model/score'
import { Btn, clock } from './bits'
import { toggleLoop } from './shortcuts'
import * as S from './store'
import { useStore } from './store'

export function Transport() {
  const s = useStore((x) => x)
  return (
    <footer className="transport" aria-label="Playback">
      <Btn tip="Back to the start" keys="Shift+Space" onClick={S.stop}>
        <SkipBack />
      </Btn>
      <Btn tip={s.playing ? 'Pause' : 'Play'} keys="Space" className="play" onClick={() => void S.togglePlay()}>
        {s.loading !== undefined ? <LoaderCircle className="spin" /> : s.playing ? <Pause /> : <Play />}
      </Btn>
      <Progress />
      <label className="speed" title="Playback speed">
        <input type="range" min={0.25} max={1.5} step={0.05} value={s.speed} aria-label="Playback speed" onChange={(e) => S.practice({ speed: Number(e.target.value) })} onDoubleClick={() => S.practice({ speed: 1 })} />
        <output>{Math.round(s.speed * 100)}%</output>
      </label>
      <Btn tip="Loop the selected bars" keys="P" on={!!s.loop} className="labelled" onClick={toggleLoop}>
        <Repeat />
        {s.loop && <span className="wide-only">{barName(s.score, ...s.loop).replace('Bars ', '')}</span>}
      </Btn>
      <Btn tip="Metronome" keys="M" on={s.metronome} onClick={() => S.practice({ metronome: !s.metronome })}>
        <Timer />
      </Btn>
      <Btn tip={s.flow ? 'Show paper pages' : 'Fit the lines to the window'} on={s.flow} className="roomy" onClick={() => S.setFlow(!s.flow)}>
        <WrapText />
      </Btn>
      <span className="zoom">
        <Btn tip="Smaller" keys="Ctrl+-" onClick={() => S.setZoom(s.zoom / 1.15)}>
          <Minus />
        </Btn>
        <button type="button" className="btn labelled roomy" title="Original size" onClick={() => S.setZoom(1)}>
          {Math.round(s.zoom * 100)}%
        </button>
        <Btn tip="Larger" keys="Ctrl++" onClick={() => S.setZoom(s.zoom * 1.15)}>
          <Plus />
        </Btn>
      </span>
    </footer>
  )
}
function Progress() {
  const score = useStore((s) => s.score)
  const loading = useStore((s) => s.loading)
  const bar = useRef<HTMLInputElement>(null)
  const text = useRef<HTMLSpanElement>(null)
  const total = useRef<HTMLSpanElement>(null)
  const playing = useStore((s) => s.playing)
  useEffect(() => {
    player.setScore(score)
    let last = -1
    const show = () => {
      const tl = player.timeline
      const p = player.position()
      if (!tl || !bar.current || !text.current || !total.current || Math.abs(p - last) < 0.03) return
      last = p
      bar.current.max = String(tl.duration)
      bar.current.value = String(p)
      const sl = tl.slots.find((q) => p < q.t + q.dur - 1e-6) ?? tl.slots.at(-1)
      text.current.textContent = `${barName(S.get().score, sl?.m ?? 0)} · ${clock(p)}`
      total.current.textContent = ` / ${clock(tl.duration)}`
    }
    let raf = 0
    const tick = () => {
      raf = requestAnimationFrame(tick)
      show()
    }
    if (playing) tick()
    // the times of an edited score can wait until nothing is written for a moment
    const timer = playing ? 0 : setTimeout(show, 150)
    player.onMove = () => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(playing ? tick : show)
    }
    return () => {
      cancelAnimationFrame(raf)
      clearTimeout(timer)
      player.onMove = () => {}
    }
  }, [score, playing])
  return (
    <div className="progress">
      <input ref={bar} type="range" min={0} step={0.01} defaultValue={0} aria-label="Position" onChange={(e) => player.seek(Number(e.target.value))} />
      <p hidden={loading !== undefined}>
        <span ref={text} />
        <span ref={total} className="roomy" />
      </p>
      {loading !== undefined && (
        <p>
          Loading<span className="roomy"> instruments</span> {Math.round(loading * 100)}%
        </p>
      )}
    </div>
  )
}
