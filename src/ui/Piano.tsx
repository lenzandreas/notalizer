import { useEffect, useRef } from 'react'
import * as E from '../model/edit'
import { midiOf, spellMidi } from '../model/pitch'
import * as S from './store'
import { useStore } from './store'

const BLACK = new Set([1, 3, 6, 8, 10])
const LOW = 36
const HIGH = 96
const KEYS = Array.from({ length: HIGH - LOW + 1 }, (_, i) => LOW + i)
const WHITE = KEYS.filter((k) => !BLACK.has(k % 12))

/** Touch piano: writes notes at the caret (sounding pitch). */
export function Piano() {
  const sel = useStore((s) => s.sel)
  const score = useStore((s) => s.score)
  const f = sel.kind === 'ev' ? S.findEvent(score, sel.a) : undefined
  const tr = f && score.parts[f.pos.part].transpose
  const lit = new Set(f?.ev.notes.map((n) => midiOf(n) + (tr?.chrom ?? 0)))
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = box.current!
    el.scrollLeft = (el.scrollWidth - el.clientWidth) * 0.45
  }, [])
  const press = (midi: number, add: boolean) => {
    if (!S.get().write) S.setWrite(true)
    const s = S.get()
    const c = s.caret!
    const p = s.score.parts[c.part]
    const fifths = E.partKey(s.score, c.part, c.m)
    const written = spellMidi(midi - p.transpose.chrom, fifths)
    const e = S.selEvent()
    if (add && e?.ev.notes.length) return S.edit((d) => void E.addNote(d, e.ev.id, written))
    S.writeNotes(c, [written])
  }
  return (
    <div className="piano" ref={box} role="group" aria-label="Piano">
      <div style={{ width: WHITE.length * 34 }}>
        {KEYS.map((k) => {
          const black = BLACK.has(k % 12)
          const i = WHITE.findIndex((w) => w >= k)
          return (
            <button
              key={k}
              type="button"
              tabIndex={-1}
              aria-label={`${spellMidi(k, 0).step}${black ? ' sharp' : ''} ${Math.floor(k / 12) - 1}`}
              className={`${black ? 'black' : 'white'}${lit.has(k) ? ' lit' : ''}`}
              style={{ left: black ? i * 34 - 10 : i * 34 }}
              onPointerDown={(e) => {
                if (e.pointerType === 'mouse') press(k, e.shiftKey)
              }}
              onClick={(e) => (e.nativeEvent as PointerEvent).pointerType !== 'mouse' && press(k, false)}
            >
              {k % 12 === 0 && <span>C{k / 12 - 1}</span>}
            </button>
          )
        })}
      </div>
    </div>
  )
}
