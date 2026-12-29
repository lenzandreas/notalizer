/** Text field on the score for chord names and lyrics. */
import { useLayoutEffect, useRef, useState } from 'react'
import { chordLabel } from '../../model/chords'
import { evTicks } from '../../model/duration'
import { findEvent, measureLen } from '../../model/score'
import { verseId } from '../../io/mei'
import { MAX_VERSES } from '../../model/passes'
import { wordAt } from '../../model/song-text'
import { sungLine } from '../../model/verses'
import { xOfTick, type Geometry } from './geometry'
import * as S from '../store'
import { useStore } from '../store'
import { Btn } from '../bits'
import { InsertIcon } from '../icons'

export function EntryField({ geo }: { geo: Geometry }) {
  const entry = useStore((s) => s.entry)!
  const score = useStore((s) => s.score)
  const insert = useStore((s) => s.insert)
  const key = entry.kind === 'lyric' ? `l${entry.ev}.${entry.verse}` : `c${entry.part}.${entry.m}.${entry.tick}`
  const initial =
    entry.kind === 'lyric'
      ? ((f) => (f && wordAt(score, f.pos, entry.ev, entry.verse)?.text) ?? '')(findEvent(score, entry.ev))
      : ((c) => (c ? chordLabel(c).replaceAll('♯', '#').replaceAll('♭', 'b') : ''))(score.parts[entry.part]?.measures[entry.m]?.chords.find((c) => c.tick === entry.tick))
  const [text, setText] = useState(initial)
  const [bad, setBad] = useState(false)
  const ref = useRef<HTMLInputElement>(null)
  const fresh = useRef<string>(undefined)
  const live = useRef({ key, text, done: false })
  useLayoutEffect(() => {
    setText(initial)
    setBad(false)
    live.current = { key, text: initial, done: false }
    ref.current?.focus({ preventScroll: true })
    fresh.current = initial
    // only when the field moves to another place
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  // at once, so that whoever types on does not write behind the word that is there
  useLayoutEffect(() => {
    if (fresh.current === undefined || ref.current?.value !== fresh.current) return
    fresh.current = undefined
    ref.current.select()
  })

  let x = 0
  let y = 0
  let gap = 6
  if (entry.kind === 'lyric') {
    const f = findEvent(score, entry.ev)
    const b = geo.items.get(entry.ev)
    const sb = f && geo.staves.find((s) => s.m === f.pos.m && s.part === f.pos.part && s.staff === f.pos.staff)
    if (!b || !sb) return null
    gap = sb.gap
    // in line with the words that are there already
    const row = geo.staves.filter((s) => s.part === sb.part && s.staff === sb.staff && Math.abs(s.top - sb.top) < gap)
    const word = (ev: string) => geo.items.get(verseId(ev, entry.verse))
    const own = word(entry.ev)
    const words = own ?? row.flatMap((s) => score.parts[s.part].measures[s.m].staves[s.staff].flat()).map((e) => word(e.id)).find(Boolean)
    x = (own ?? b).x - 4
    const line = gap * (sb.tab?.only ? 4.2 : 2.4) * (score.settings.lyricsSize / 100)
    y = words ? words.y - 2 : (sb.tab?.only ? sb.bottom + gap * 1.6 : sb.top + gap * 7) + entry.verse * line
  } else {
    const sb = geo.staves.find((s) => s.m === entry.m && s.part === entry.part && s.staff === 0)
    if (!sb) return null
    gap = sb.gap
    const len = measureLen(score, entry.m)
    x = xOfTick(geo, score, sb, entry.tick, len, (e) => evTicks(e, len)) - 6
    const old = score.parts[entry.part].measures[entry.m].chords.find((c) => c.tick === entry.tick)
    const ob = old && geo.items.get(old.id)
    y = ob ? ob.y - 3 : sb.top - gap * 6.5
  }
  const commit = (t = text) => {
    const ok = S.commitEntry(t)
    if (!ok) {
      setBad(true)
      ref.current?.select()
    } else live.current.done = true
    return ok
  }
  return (
    <div className="entry" style={{ left: x, top: y }}>
      <input
        ref={ref}
        className={bad ? 'bad' : ''}
        style={{ fontSize: gap * 2, width: Math.max(gap * 8, (text.length + 2) * gap * 1.05) }}
        value={text}
        aria-label={entry.kind === 'lyric' ? `Lyrics, verse ${entry.verse + 1}` : 'Chord symbol'}
        aria-invalid={bad}
        placeholder={entry.kind === 'lyric' ? 'la' : 'Am7'}
        autoCapitalize="off"
        autoComplete="off"
        spellCheck={false}
        onChange={(e) => {
          setText(e.target.value)
          setBad(false)
        }}
        onPaste={(e) => {
          const words = e.clipboardData.getData('text/plain')
          if (entry.kind !== 'lyric' || !/\S\s+\S/.test(words)) return
          e.preventDefault()
          live.current.done = true
          S.pasteWords(words)
        }}
        onBlur={() => {
          if (!live.current.done && S.get().entry === entry) {
            S.commitEntry(text)
            S.set({ entry: undefined })
          }
        }}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.key === 'Escape') {
            live.current.done = true
            return S.set({ entry: undefined })
          }
          if (e.key === 'Enter') {
            if (commit()) S.set({ entry: undefined })
            return
          }
          if (e.key === 'Insert' && entry.kind === 'lyric') {
            e.preventDefault()
            return S.setInsert(!insert)
          }
          const at0 = (end = 0) => ref.current?.selectionStart === 0 && ref.current.selectionEnd === end
          const atEnd = ref.current?.selectionStart === text.length
          if (entry.kind === 'lyric') {
            const hy = e.key === '-' && !e.shiftKey
            if (e.key === ' ' || e.key === 'Tab' || hy || e.key === '_') {
              e.preventDefault()
              const back = e.shiftKey && e.key !== '_'
              // over the whole word or an empty field, _ is a note without a word
              const sign = e.key === '_' && at0(text.length)
              commit(sign ? '_' : text + (hy ? '-' : ''))
              S.lyricStep(back ? -1 : 1)
            } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              commit()
              const verse = Math.min(MAX_VERSES - 1, Math.max(0, entry.verse + (e.key === 'ArrowDown' ? 1 : -1)))
              const pos = findEvent(score, entry.ev)?.pos
              S.set({ entry: { ...entry, verse: pos ? sungLine(score, pos, entry.ev, verse) : verse } })
            } else if ((e.key === 'ArrowLeft' && at0()) || (e.key === 'ArrowRight' && atEnd)) {
              e.preventDefault()
              commit()
              S.lyricStep(e.key === 'ArrowLeft' ? -1 : 1)
            }
          } else if (e.key === ' ' || e.key === 'Tab') {
            e.preventDefault()
            if (commit()) S.chordStep(e.shiftKey ? -1 : 1, e.key === 'Tab' ? 'measure' : 'beat')
          }
        }}
      />
      <div className="aid" style={x > Math.max(...geo.staves.map((s) => s.x + s.w)) / 2 ? { right: 0 } : { left: 0 }} onPointerDown={(e) => e.preventDefault()}>
        {bad ? (
          <small>Not a chord name I know</small>
        ) : entry.kind === 'lyric' ? (
          <>
            <Btn className="labelled" on={insert} tip="New words push the later ones back instead of replacing them" keys="Insert" onClick={() => S.setInsert(!insert)}>
              <InsertIcon /> Insert
            </Btn>
            <small>Verse {entry.verse + 1}</small>
            <small className="keys">Space: next note · - : next syllable · _ : no word here · ↑↓: verse</small>
          </>
        ) : (
          <small className="keys">Space: next beat · Tab: next bar</small>
        )}
      </div>
    </div>
  )
}
