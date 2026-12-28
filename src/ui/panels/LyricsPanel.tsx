import { ChevronDown, ChevronRight } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { MAX_VERSES, singable, versesOf } from '../../model/lyrics'
import { notesOf, passes } from '../../model/passes'
import { barName, staffList } from '../../model/score'
import { chunksOf, moved, openText, wayOf, withHyphens, withText, type Move, type SongText } from '../../model/song-text'
import { LANGS, type Lang } from '../../model/syllables'
import type { Loc, Score } from '../../model/types'
import { keyOf, letters, verseToNotes, verseToText, voiceWithWords, type Chunk } from '../../model/verses'
import { Btn, Field, Num, Seg, Switch } from '../bits'
import * as S from '../store'
import { useStore } from '../store'

/** Without any hint in the text, the language of the browser */
const other = (): Lang => LANGS.find(([l]) => navigator.language.startsWith(l))?.[0] ?? 'en'
const linesOf = (s: Score, l: Loc) => {
  const now = versesOf(s, l)
  // whoever has put verses after the music wants no more lines under the notes
  return s.verses?.length ? Math.max(1, now) : Math.max(3, now, ...passes(s, l).map((p) => p.line + 1))
}
const read = (value: string): Move => {
  const [kind, n] = value.split('.')
  return n === undefined ? (kind as Move) : ({ [kind]: Number(n) } as Move)
}
/** The parts of the song in order with the verses that are sung there, and what stands after the music */
function Places({ s, l, chunks, over, further, move }: { s: Score; l: Loc; chunks: Chunk[]; over: Map<string, number>; further: number; move: (c: Chunk, to: Move) => void }) {
  const list = passes(s, l)
  const parts = [...new Set(list.map((p) => p.start))].map((start) => {
    const own = list.filter((p) => p.start === start)
    const bars = own.flatMap((p) => p.bars)
    const [from, to] = [Math.min(...bars), Math.max(...bars)]
    return { start, from, to, name: s.measures[start].section, bars: barName(s, from, to), rows: chunks.filter((c) => typeof c.to === 'object' && c.to.start === start).sort((a, b) => lineOf(a) - lineOf(b) || chunks.indexOf(a) - chunks.indexOf(b)) }
  })
  const partName = (p: (typeof parts)[number]) => (p.name ? `${p.name} (${p.bars.toLowerCase()})` : p.bars)
  const show = (p: (typeof parts)[number]) => {
    const row = staffList(s).findIndex((x) => x.part === l.part && x.staff === l.staff)
    S.set({ sel: { kind: 'bars', a: { m: p.from, row }, b: { m: p.to, row } }, entry: undefined })
  }
  const text = chunks.filter((c) => c.to === 'text')
  const none = chunks.filter((c, i) => c.to === 'none' && chunks.findIndex((x) => letters(x.raw) === letters(c.raw)) === i)
  const row = (c: Chunk, no: number | undefined, p?: (typeof parts)[number]) => {
    const many = over.get(keyOf(c.to))
    const line = lineOf(c)
    const times = p ? 1 + chunks.filter((x) => x.to === 'same' && letters(x.raw) === letters(c.raw)).length : 1
    const ending = p && s.measures[notesOf(list, p.start, line).at(-1)?.pos.m ?? 0].volta
    // the verse before must have free notes at its end
    const before = p?.rows.some((x) => lineOf(x) === line - 1) && !notesOf(list, p.start, line - 1).at(-1)?.ev.lyrics?.[line - 1]?.text
    const joinedTo = p?.rows.find((x) => lineOf(x) === line) !== c
    const info = [times > 1 && `sung ${times} times`, ending && `ending ${ending.join('+')}`].filter(Boolean).join(', ')
    return (
      <li key={chunks.indexOf(c)}>
        <b>{no}</b>
        <span title={c.text.join('\n')}>
          {c.text[0]}
          {(info || many) && (
            <small>
              {info}
              {info && many && ' · '}
              {many && <em>{many === 1 ? '1 word' : `${many} words`} too many</em>}
            </small>
          )}
        </span>
        <span className="move">
          Move <ChevronDown />
          <select aria-label={`Move “${c.text[0]}”`} value="" onChange={(e) => move(c, read(e.target.value))}>
            <option value="" disabled hidden />
            {before && <option value={`join.${line - 1}`}>Join to verse {line}, sung right after it</option>}
            {p && joinedTo && <option value={`start.${p.start}`}>Make it a verse of its own</option>}
            {parts.filter((x) => x !== p).map((x) => (
              <option key={x.start} value={`start.${x.start}`}>
                To {parts.length > 1 ? partName(x) : 'the notes'}
              </option>
            ))}
            {c.to !== 'text' && <option value="text">Print after the music</option>}
            {c.to !== 'none' && <option value="none">Leave out of the score</option>}
          </select>
        </span>
      </li>
    )
  }
  return (
    <div className="places">
      {parts.map((p) => (
        <div key={p.start}>
          <button type="button" title="Show these bars in the score" onClick={() => show(p)}>
            {parts.length > 1 || p.name ? (p.name ?? p.bars) : 'Under the notes'} {(p.name || parts.length < 2) && <small>{p.bars.toLowerCase()}</small>}
          </button>
          {p.rows.length ? (
            <ol>{p.rows.map((c, i) => row(c, lineOf(p.rows[p.rows.length - 1]) > 0 && lineOf(c) !== (i ? lineOf(p.rows[i - 1]) : -1) ? lineOf(c) + 1 : undefined, p))}</ol>
          ) : (
            <p className="tip">No words yet</p>
          )}
        </div>
      ))}
      {text.length > 0 && (
        <div>
          <h4>
            After the music <small>as text</small>
          </h4>
          <ol>{text.map((c, i) => row(c, further + i + 1))}</ol>
        </div>
      )}
      {none.length > 0 && (
        <div>
          <h4>Left out of the score</h4>
          <ol>{none.map((c) => row(c, undefined))}</ol>
        </div>
      )}
    </div>
  )
}
const lineOf = (c: Chunk) => (typeof c.to === 'object' ? c.to.line : 0)
/** A stretch of typing: the text as it was, so that each letter does not move the words again */
interface Session {
  base: Score
  part: number
  l: Loc
  was: SongText
}
const begin = (base: Score, part: number, l: Loc): Session => ({ base, part, l, was: openText(base, l) })

/** All the words in one field. The notes follow while one types. */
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
  const [split, setSplit] = useState<'auto' | 'hyphens' | Lang>('auto')
  const [follow, setFollow] = useState<'auto' | 'phrases' | 'notes'>('auto')
  const [more, setMore] = useState(false)
  let now = session
  // something else has changed the song
  if (session.part !== part || (score !== session.base && score !== mine.current)) {
    now = begin(score, part, l)
    setSession(now)
    setTyped(undefined)
  }
  const { base, was } = now
  const text = typed ?? was.text
  const under = linesOf(base, now.l)
  const wayFor = (t: string) => wayOf(t, was, { split, follow, under, other: other() })
  const way = wayFor(text)
  const notes = singable(base, now.l).length
  const chunks = notes ? chunksOf(base, now.l, text, was, way) : []

  const timer = useRef(0)
  const write = (t: string, o: { chunks?: Chunk[]; keep?: boolean } = {}) => {
    clearTimeout(timer.current)
    timer.current = 0
    const s = S.get().score
    if (s !== base && s !== mine.current) return
    const w = wayFor(t)
    const next = notes ? withText(base, now.l, t, was, o.chunks ?? chunksOf(base, now.l, t, was, w), w, o.keep) : { ...base, words: t || undefined }
    S.edit((d) => void Object.assign(d, { parts: next.parts, verses: next.verses, words: next.words }), { key: 'words' })
    mine.current = S.get().score
  }
  /** Reads the text again as the notes have it now */
  const settle = () => {
    mine.current = undefined
    setTyped(undefined)
    setSession(begin(S.get().score, part, now.l))
  }
  const at = (t: string, o: { chunks?: Chunk[]; keep?: boolean } = {}) => {
    write(t, o)
    settle()
  }
  /** Between two places in the text: a chorus that comes again follows the first one, and the caret stays where it is. */
  const moveOn = (e: HTMLTextAreaElement, t = typed) => {
    if (t === undefined) return
    const caret = e.selectionStart
    flushSync(() => at(t))
    if (e.value !== t) {
      const place = e.value.startsWith(t.slice(0, caret)) ? caret : e.value.length - (t.length - caret)
      e.setSelectionRange(place, place)
    }
  }
  const pending = useRef<() => void>(undefined)
  pending.current = () => void (timer.current && typed !== undefined && write(typed))
  useEffect(() => () => pending.current?.(), [])

  const put = (n: number) =>
    S.edit((d) => {
      for (let i = versesOf(d, now.l); i > n; i--) verseToText(d)
      for (let i = versesOf(d, now.l); i < n && d.verses?.length; i++) verseToNotes(d)
    })
  const [lines, after] = [versesOf(score, now.l), score.verses?.length ?? 0]
  // what is written now, also while one types
  const status = openText(score, now.l)
  const over = [...status.over.values()].reduce((a, b) => a + b, 0)
  const waiting = notes > 0 && !!was.blocks.length && was.blocks.every((b) => b.to === 'none') && typed === undefined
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
        <textarea
          aria-label="Lyrics"
          spellCheck={false}
          value={text}
          placeholder={'Type or paste all the words here as they are sung: one line for each phrase, and an empty line after each verse.\n\n[Verse 1]\nAmazing grace, how sweet the sound,\nThat saved a wretch like me!'}
          onChange={(e) => {
            const t = e.target.value
            setTyped(t)
            clearTimeout(timer.current)
            timer.current = 0
            // pasted words are there at once
            if (Math.abs(t.length - text.length) > 12) moveOn(e.target, t)
            else timer.current = window.setTimeout(() => pending.current?.(), 350)
          }}
          onPointerDown={(e) => moveOn(e.currentTarget)}
          onKeyDown={(e) => /^(Arrow(Up|Down)|Page|Home|End)/.test(e.key) && moveOn(e.currentTarget)}
          onBlur={() => typed !== undefined && at(typed)}
        />
        {!notes ? (
          <p className="tip">There are no notes yet. The text is kept, and the words can go under the notes later.</p>
        ) : waiting ? (
          <Btn className="labelled fill primary" onClick={() => at(text)}>
            Put the words under the notes
          </Btn>
        ) : over > 0 ? (
          <>
            <p className="error" role="status">
              {over === 1 ? 'One word has' : `${over} words have`} no note yet.
            </p>
            {status.room && (
              <Btn className="labelled fill" onClick={() => at(text)}>
                Put them under the free notes
              </Btn>
            )}
          </>
        ) : (
          <p className="tip">The notes follow what you type. Words you do not change stay where they are.</p>
        )}
      </section>
      {chunks.length > 0 && !waiting && (
        <section>
          <h3>Where the words go</h3>
          <Places s={base} l={now.l} chunks={chunks} over={status.over} further={lines} move={(c, to) => at(text, { chunks: moved(chunks, c, to) })} />
          {lines + after > 2 && (
            <Field label="Verses under the notes" row>
              <Num label="Verses under the notes" min={0} max={Math.min(MAX_VERSES, lines + after)} value={lines} set={put} />
            </Field>
          )}
        </section>
      )}
      {chunks.length > 0 && !waiting && (
        <section>
          <button type="button" className="more" aria-expanded={more} onClick={() => setMore(!more)}>
            <ChevronRight />
            Syllables
          </button>
          {more && (
            <>
              <Switch label="Show them in the text" on={was.hyphens} set={(on) => at(withHyphens(base, now.l, was, on, way))} />
              <p className="tip">With hyphens you can split a word in another way. An underscore _ holds a syllable for one more note.</p>
              <Field label="Split new words" row>
                <select value={split} onChange={(e) => setSplit(e.target.value as typeof split)}>
                  <option value="auto">Automatic ({way.byHand ? 'at hyphens' : LANGS.find(([x]) => x === way.lang)![1]})</option>
                  {LANGS.map(([x, name]) => (
                    <option key={x} value={x}>
                      {name}
                    </option>
                  ))}
                  <option value="hyphens">Only at hyphens</option>
                </select>
              </Field>
              <Field label="New words follow" row>
                <Seg label="New words follow" value={way.count ? 'notes' : 'phrases'} set={setFollow} items={[['phrases', 'The phrases', 'Lines end at rests and long notes, and slurs hold a syllable'], ['notes', 'Every note', 'One syllable for each note']]} />
              </Field>
              <Btn className="labelled fill" onClick={() => at(text, { keep: false })}>
                Place all words anew
              </Btn>
            </>
          )}
        </section>
      )}
    </div>
  )
}
