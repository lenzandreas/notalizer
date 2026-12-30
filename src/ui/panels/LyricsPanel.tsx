/** Lyrics panel: the words under the notes and the text after the music, see model/song-row.ts. */
import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { said, singable } from '../../model/lyrics'
import { MAX_VERSES, versesOf } from '../../model/passes'
import { render } from '../../model/song-row'
import { langOf, openText, refit, setVerses, wordsUnder, writeText, type Misfit, type SongText, type Way } from '../../model/song-text'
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
/** While someone types: the song as it was, from which each letter starts, and the text with its syllables */
interface Session {
  no: number
  base: Score
  text: string
  /** The first word for which there is no note. It is moved once the field is left, so that one can type on. */
  rest?: string
}
const HINT = `Type or paste the words here as they are sung, with everything that comes again.

[Verse 1]
Amazing grace, how sweet the sound,
That saved a wretch like me!`
let count = 0
const begin = (base: Score, l: Loc): Session => ({ no: ++count, base, text: openText(base, l).text })

/** The words in two fields: those under the notes, one syllable or sign for each note, and the text after the music. */
export function LyricsPanel() {
  const score = useStore((s) => s.score)
  const voices = useMemo(() => {
    const owner = voiceWithWords(score)
    return score.parts
      .map((p, part) => ({ name: p.name || `Part ${part + 1}`, l: owner?.part === part ? owner : { part, staff: 0, voice: 0 }, sung: !p.percussion }))
      .filter((v) => v.l === owner || (v.sung && singable(score, v.l).length > 0))
  }, [score])
  const [part, setPart] = useState(() => voiceWithWords(score)?.part ?? voices[0]?.l.part ?? 0)
  const l = (voices.find((v) => v.l.part === part) ?? voices[0])?.l
  const { after = '' } = score
  return (
    <div className="lyrics">
      {l && (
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
          <Under key={`${l.part}.${l.staff}.${l.voice}`} l={l} />
        </section>
      )}
      <section>
        <h3>After the music</h3>
        <textarea
          aria-label="Text after the music"
          className="after"
          spellCheck={false}
          value={after}
          placeholder={'2. Further verses, printed as you write them here'}
          onChange={(e) => S.setAfter(e.target.value)}
        />
        {!l && <p className="tip">There are no notes yet. Once there are some, the words can go under them.</p>}
      </section>
    </div>
  )
}
/** The words under the notes of a voice, and how they are set */
function Under({ l }: { l: Loc }) {
  const score = useStore((s) => s.score)
  const [session, setSession] = useState(() => begin(score, l))
  const [typed, setTyped] = useState<string>()
  const mine = useRef<Score>(undefined)
  const field = useRef<HTMLTextAreaElement>(null)
  const behind = useRef<HTMLDivElement>(null)
  const [split, setSplit] = useState<Lang>()
  const way: Way = { lang: split, other: other() }
  let now = session
  // something else has changed the song
  if (score !== session.base && score !== mine.current) {
    now = begin(score, l)
    setSession(now)
    setTyped(undefined)
  }
  const value = typed ?? now.text
  const timer = useRef(0)
  /** Puts the words on the notes, and all others in front of the text after the music. */
  const write = (text: string, pasted = false): Session => {
    clearTimeout(timer.current)
    timer.current = 0
    if (text === now.text && !pasted && S.get().score === now.base) return now
    const next = structuredClone(now.base)
    const { cells, under } = writeText(next, l, text, { ...way, pasted }, now.text)
    S.edit((d) => void Object.assign(d, { parts: next.parts, after: next.after, settings: next.settings }), { key: `words${now.no}` })
    mine.current = S.get().score
    return { ...now, text: render(cells).text, rest: cells.slice(under.length).find(said)?.text }
  }
  /** Writes what was typed and shows it with its syllables. Whoever leaves the field sees all that is sung, also repeats. */
  const finish = (text = typed, { pasted = false, leave = false } = {}) => {
    if (text === undefined && !leave) return
    const next = write(text ?? now.text, pasted)
    setSession(leave ? begin(S.get().score, l) : next)
    setTyped(undefined)
  }
  const moveOn = (e: HTMLTextAreaElement, text?: string, pasted = false) => {
    const [caret, old] = [e.selectionStart, e.value]
    flushSync(() => finish(text, { pasted }))
    if (e.value === old) return
    const place = caretIn(old, caret, e.value)
    e.setSelectionRange(place, place)
  }
  const change = (fn: (d: Score) => void) => {
    finish(typed, { leave: true })
    S.edit(fn)
  }
  const last = useRef<() => void>(undefined)
  last.current = () => void (timer.current && typed !== undefined && write(typed))
  useEffect(() => () => last.current?.(), [])

  // what is on the notes now, also while one types
  const status = openText(score, l)
  const red = redIn(value, status)
  const verses = versesOf(score, l)
  const { after = '' } = score
  return (
    <>
      <h3>Under the notes</h3>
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
          placeholder={HINT}
          onChange={(e) => {
            const text = e.target.value
            setTyped(text)
            clearTimeout(timer.current)
            const caret = e.target.selectionStart
            const by = text.length - value.length
            // pasted words are there at once, and typed ones when their line is done
            if (Math.abs(by) > 12 || (by === 1 && text[caret - 1] === '\n')) moveOn(e.target, text, by > 12)
            else timer.current = window.setTimeout(() => last.current?.(), 350)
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
          onBlur={() => finish(typed, { leave: true })}
        />
      </div>
      {!value && after ? (
        <Btn
          className="labelled fill primary"
          tip="From the text after the music. What the notes cannot take stays there."
          onClick={() => S.edit((d) => wordsUnder(d, l, way))}
        >
          Put the words under the notes
        </Btn>
      ) : now.rest ? (
        <p className="tip">The notes end before “{now.rest}”. The words from there on stand after the music.</p>
      ) : status.off ? (
        <p className="error" role="status">
          {misfit(status.off)}
        </p>
      ) : status.ending ? (
        <p className="tip">
          The last {status.ending === 1 ? 'note' : `${status.ending} notes`} of this part {status.ending === 1 ? 'has' : 'have'} no words.
        </p>
      ) : (
        <p className="tip">
          Each syllable has one note, and <b>_</b> is a note without a word. Add or delete one, and all that follows moves along. Headings
          and new lines move no words. What the notes cannot take goes to the text after the music.
        </p>
      )}
      {value && (
        <>
          <Field label="Verses under the notes" row>
            <Num label="Verses under the notes" min={1} max={MAX_VERSES} value={verses} set={(n) => change((d) => setVerses(d, l, n))} />
          </Field>
          <Row label="Other words in a repeat">
            <Seg
              label="Other words in a repeat"
              value={score.settings.sameWords ? 'red' : 'line'}
              items={[
                ['line', 'New line', 'They stand on a further line under the notes'],
                ['red', 'Red', 'They are marked, as a repeat should have the same words'],
              ]}
              set={(x) => change((d) => void (d.settings.sameWords = x === 'red'))}
            />
          </Row>
          <Field label="Split new words" row>
            <select value={split ?? ''} onChange={(e) => setSplit((e.target.value || undefined) as Lang | undefined)}>
              <option value="">Automatic ({LANGS.find(([x]) => x === langOf(value, { ...way, lang: undefined }))![1]})</option>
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
            onClick={() => change((d) => refit(d, l, way))}
          >
            Fit all words to the melody again
          </Btn>
        </>
      )}
    </>
  )
}
