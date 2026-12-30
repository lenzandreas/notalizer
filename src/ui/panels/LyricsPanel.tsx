/** Lyrics panel: all the words in one text field, see model/song-row.ts. */
import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { singable } from '../../model/lyrics'
import { countVerses } from '../../model/song-print'
import { langOf, openText, refit, writeText, type Misfit, type SongText, type Way } from '../../model/song-text'
import { LANGS, type Lang } from '../../model/syllables'
import type { Loc, Score } from '../../model/types'
import { voiceWithWords } from '../../model/verses'
import { Btn, Field, Num, Row, Seg } from '../bits'
import * as S from '../store'
import { useStore } from '../store'

/** Without any hint in the text, the language of the browser */
const other = (): Lang => LANGS.find(([l]) => navigator.language.startsWith(l))?.[0] ?? 'en'
/** The place in the text after the same letters, once syllables and signs have been put in */
export function caretIn(text: string, at: number, now: string): number {
  const isLetter = (c: string) => /[\p{L}\p{N}]/u.test(c)
  let left = [...text.slice(0, at)].filter(isLetter).length
  let p = 0
  while (left > 0 && p < now.length) if (isLetter(now[p++])) left--
  const after = /[^\p{L}\p{N}]*$/u.exec(text.slice(0, at))![0]
  let rows = after.split('\n').length - 1
  if (rows) {
    while (rows && p < now.length) if (now[p++] === '\n') rows--
    return p
  }
  for (const c of after) if (now[p] === c) p++
  return p
}
/** The text as it was typed, after a change in the field, where finished lines show their syllables and signs */
export function typedIn(field: string, before: string, typed: string): string {
  const [now, was, own] = [field, before, typed].map((x) => x.split('\n'))
  if (was.length !== own.length) return field
  let a = 0
  while (a < now.length && a < was.length && now[a] === was[a]) a++
  let z = 0
  while (z < now.length - a && z < was.length - a && now[now.length - 1 - z] === was[was.length - 1 - z]) z++
  return [...own.slice(0, a), ...now.slice(a, now.length - z), ...own.slice(own.length - z)].join('\n')
}
/** What the notes have, except for the line that is being typed */
export function fieldText(typed: string, notes: string, row: number): string {
  const [own, now] = [typed.split('\n'), notes.split('\n')]
  return own.length === now.length ? own.map((x, i) => (i === row ? x : now[i])).join('\n') : typed
}
/** The red places of the text in the field, which can have a word more that is not on the notes yet */
export function redIn(field: string, { text, red }: Pick<SongText, 'text' | 'red'>): [number, number][] {
  let [head, tail] = [0, 0]
  while (head < field.length && head < text.length && field[head] === text[head]) head++
  while (tail < field.length - head && tail < text.length - head && field[field.length - 1 - tail] === text[text.length - 1 - tail]) tail++
  const by = field.length - text.length
  return red.flatMap(([a, b]): [number, number][] => (b <= head ? [[a, b]] : a >= text.length - tail ? [[a + by, b + by]] : []))
}
/** Says how the line and the melody part at the first red word */
function misfit(off: Misfit): string {
  if ('says' in off) return `The text has “${off.says}” here, but the melody plays “${off.plays}”.`
  if ('first' in off) return `The melody repeats here, but the words do not: “${off.word}” in place of “${off.first}”.`
  const { word, by } = off
  const n = Math.abs(by)
  const some = `${n} ${n === 1 ? 'syllable' : 'syllables'}`
  if (by > 0) return `The next part of the melody begins at “${word}”, before the line is over: ${some} too many up to there.`
  return `“${word}” is still sung to the end of the part before: ${some} too few up to there. Put _ where a note has no word of its own.`
}
/** A stretch of typing: the song as it was, so that each letter does not move the words again */
interface Session {
  no: number
  base: Score
  part: number
  l: Loc
  was: SongText
}
let count = 0
const begin = (base: Score, part: number, l: Loc): Session => ({ no: ++count, base, part, l, was: openText(base, l) })

/** All the words in one field, one syllable or sign for each note. */
export function LyricsPanel() {
  const score = useStore((s) => s.score)
  const voices = useMemo(() => {
    const owner = voiceWithWords(score)
    return score.parts.map((p, part) => ({ name: p.name || `Part ${part + 1}`, l: owner?.part === part ? owner : { part, staff: 0, voice: 0 }, sung: !p.percussion && singable(score, { part, staff: 0, voice: 0 }).length > 0 })).filter((v, i) => v.sung || v.l === owner || (!owner && !i))
  }, [score])
  const [part, setPart] = useState(() => voiceWithWords(score)?.part ?? voices[0]?.l.part ?? 0)
  const voice = voices.find((v) => v.l.part === part) ?? voices[0]
  const l = voice?.l ?? { part: 0, staff: 0, voice: 0 }
  const mine = useRef<Score>(undefined)
  const [session, setSession] = useState(() => begin(score, part, l))
  const [typed, setTyped] = useState<string>()
  // the same with the syllables of the finished lines
  const [shown, setShown] = useState<string>()
  const field = useRef<HTMLTextAreaElement>(null)
  const behind = useRef<HTMLDivElement>(null)
  const composing = useRef(false)
  const [split, setSplit] = useState<Lang>()
  let now = session
  // something else has changed the song
  if (session.part !== part || (score !== session.base && score !== mine.current)) {
    now = begin(score, part, l)
    setSession(now)
    setTyped(undefined)
    setShown(undefined)
  }
  const { base, was } = now
  const text = typed ?? was.text
  const way: Way = { lang: split, other: other() }
  const notes = singable(base, now.l).length

  const timer = useRef(0)
  const write = (t: string, pasted = false) => {
    clearTimeout(timer.current)
    timer.current = 0
    const s = S.get().score
    if (s !== base && s !== mine.current) return
    if (t === was.text && !pasted && s === base) return
    const next = structuredClone(base)
    if (notes) writeText(next, now.l, t, { ...way, pasted })
    else next.words = t || undefined
    S.edit((d) => void Object.assign(d, { parts: next.parts, words: next.words, sung: next.sung }), { key: `words${now.no}` })
    mine.current = S.get().score
  }
  /** Reads the text again as the notes have it now */
  const settle = () => {
    mine.current = undefined
    setTyped(undefined)
    setShown(undefined)
    setSession(begin(S.get().score, part, now.l))
  }
  const at = (t: string, pasted = false) => {
    write(t, pasted)
    settle()
  }
  const change = (fn: (d: Score) => void) => {
    if (typed !== undefined) at(typed)
    S.edit(fn)
  }
  /** Shows what the notes have now, while the caret stays where it is */
  const moveOn = (e: HTMLTextAreaElement, t = typed, pasted = false) => {
    if (t === undefined) return
    const [caret, old] = [e.selectionStart, e.value]
    flushSync(() => at(t, pasted))
    if (e.value !== old) {
      const place = caretIn(old, caret, e.value)
      e.setSelectionRange(place, place)
    }
  }
  const pending = useRef<() => void>(undefined)
  pending.current = () => {
    if (!timer.current || typed === undefined) return
    write(typed)
    const e = field.current
    if (!e || composing.current || document.activeElement !== e || e.selectionStart !== e.selectionEnd) return
    const head = e.value.slice(0, e.selectionStart).split('\n')
    const next = fieldText(typed, openText(S.get().score, now.l).text, head.length - 1)
    if (next === e.value) return
    flushSync(() => setShown(next))
    const place = next.split('\n').slice(0, head.length - 1).join('\n').length + (head.length > 1 ? 1 : 0) + head[head.length - 1].length
    e.setSelectionRange(place, place)
  }
  const last = useRef<() => void>(undefined)
  last.current = () => void (timer.current && typed !== undefined && write(typed))
  useEffect(() => () => last.current?.(), [])

  const verses = countVerses(score, now.l)
  // what is written now, also while one types
  const status = openText(score, now.l)
  const waiting = notes > 0 && was.waiting && typed === undefined
  const value = shown ?? text
  const red = redIn(value, status)
  if (!voice) return <p className="tip">Add an instrument with notes first.</p>
  return (
    <div className="lyrics">
      <section>
        {voices.length > 1 && (
          <Field label="Part" row>
            <select value={l.part} onChange={(e) => setPart(Number(e.target.value))}>
              {voices.map((v) => (
                <option key={v.l.part} value={v.l.part}>
                  {v.name}
                </option>
              ))}
            </select>
          </Field>
        )}
        {/* a field has only one colour, so the letters that show stand behind it */}
        <div className="words">
          <div className="behind" aria-hidden ref={behind}>
            {red.map(([a, b], i) => (
              <Fragment key={a}>
                {value.slice(i ? red[i - 1][1] : 0, a)}
                <em>{value.slice(a, b)}</em>
              </Fragment>
            ))}
            {`${value.slice(red.at(-1)?.[1] ?? 0)}\n`}
          </div>
          <textarea
            aria-label="Lyrics"
            spellCheck={false}
            ref={field}
            value={value}
            onScroll={(e) => behind.current && (behind.current.scrollTop = e.currentTarget.scrollTop)}
            onCompositionStart={() => (composing.current = true)}
            onCompositionEnd={() => (composing.current = false)}
            placeholder={'Type or paste all the words here as they are sung, with everything that comes again.\n\n[Verse 1]\nAmazing grace, how sweet the sound,\nThat saved a wretch like me!'}
            onChange={(e) => {
              const now = e.target.value
              const t = typedIn(now, shown ?? text, text)
              setTyped(t)
              setShown(now)
              clearTimeout(timer.current)
              timer.current = 0
              const caret = e.target.selectionStart
              // pasted words are there at once, and typed ones when their line is done
              const pasted = t.length - text.length > 12
              if (pasted || text.length - t.length > 12 || (now.length === (shown ?? text).length + 1 && now[caret - 1] === '\n' && !/_\s*$/.test(now.slice(0, caret)))) moveOn(e.target, t, pasted)
              else timer.current = window.setTimeout(() => pending.current?.(), 350)
            }}
            onPointerDown={(e) => moveOn(e.currentTarget)}
            onKeyDown={(e) => {
              const key = e.key.toLowerCase()
              if ((e.ctrlKey || e.metaKey) && !e.altKey && (key === 'z' || key === 'y')) {
                // the field does not know the steps in which the notes were changed
                e.preventDefault()
                e.stopPropagation()
                if (typed !== undefined) write(typed)
                return key === 'y' || e.shiftKey ? S.redo() : S.undo()
              }
              if (/^(arrow(up|down)|page|home|end)/.test(key) && !e.shiftKey) moveOn(e.currentTarget)
            }}
            onBlur={() => typed !== undefined && at(typed)}
          />
        </div>
        {!notes ? (
          <p className="tip">There are no notes yet. The text is kept, and the words can go under the notes later.</p>
        ) : waiting ? (
          <Btn className="labelled fill primary" onClick={() => at(text, true)}>
            Put the words under the notes
          </Btn>
        ) : status.lost ? (
          <p className="error" role="status">
            No note is left for “{status.lost.length > 60 ? `${status.lost.slice(0, 60).replace(/\s+\S*$/, '')} …` : status.lost}”.
          </p>
        ) : red.length ? (
          <p className="error" role="status">
            {status.off && misfit(status.off)}
          </p>
        ) : status.ending ? (
          <p className="tip">
            The last {status.ending === 1 ? 'note' : `${status.ending} notes`} of this part {status.ending === 1 ? 'has' : 'have'} no words.
          </p>
        ) : status.open ? (
          <p className="tip">The melody repeats after the last word, and the {status.open} notes there have no words yet.</p>
        ) : (
          <p className="tip">
            Each syllable has one note, and <b>_</b> is a note without a word. Add or delete one, and all that follows moves along. Headings and new lines move no words; an empty line begins a new verse.
          </p>
        )}
      </section>
      {verses.all > 0 && notes > 0 && !waiting && (
        <section>
          <Row label="Other words in a repeat">
            <Seg
              label="Other words in a repeat"
              value={score.settings.sameWords ? 'red' : 'line'}
              items={[['line', 'New line', 'They stand on a further line under the notes'], ['red', 'Red', 'They are marked, as a repeat should have the same words']]}
              set={(x) => change((d) => void (d.settings.sameWords = x === 'red'))}
            />
          </Row>
          {verses.all > 1 && (
            <Field label="Verses under the notes" row>
              <Num label="Verses under the notes" min={1} max={verses.all} value={verses.under} set={(n) => change((d) => void (d.settings.verses = n))} />
            </Field>
          )}
          <Field label="Split new words" row>
            <select value={split ?? ''} onChange={(e) => setSplit((e.target.value || undefined) as Lang | undefined)}>
              <option value="">Automatic ({LANGS.find(([x]) => x === langOf(text, { ...way, lang: undefined }))![1]})</option>
              {LANGS.map(([x, name]) => (
                <option key={x} value={x}>
                  {name}
                </option>
              ))}
            </select>
          </Field>
          <Btn
            className="labelled fill"
            tip="Puts signs _ where the melody wants them, and leaves out those that are there"
            onClick={() => change((d) => refit(d, now.l, way))}
          >
            Fit all words to the melody again
          </Btn>
        </section>
      )}
    </div>
  )
}
