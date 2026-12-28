import { useMemo, useState } from 'react'
import { alreadySplit, clearVerse, countWords, fitWords, hyphenated, languageOf, MAX_VERSES, placeWords, readWords, singable, sung, versesOf } from '../../model/lyrics'
import { notesOf, passes, type Pass } from '../../model/passes'
import { barName } from '../../model/score'
import { LANGS, type Lang } from '../../model/syllables'
import type { Loc, Score } from '../../model/types'
import { deal, joined, layWords, type Goal } from '../../model/verses'
import { Btn, Field, Modal, Num, Seg } from '../bits'
import * as S from '../store'
import { useStore } from '../store'

const close = () => S.set({ dialog: null })
type Split = 'auto' | 'hyphens' | Lang
const keyOf = (g: Goal) => (typeof g === 'string' ? g : `${g.start}.${g.line}`)
const goalOf = (key: string): Goal => {
  const [start, line] = key.split('.').map(Number)
  return line === undefined ? (key as Goal) : { start, line }
}
/** What a stretch of the song is called: its section and its bars, with the ending played this time */
function nameOf(s: Score, p: Pass): string {
  const own = p.bars.filter((m) => !s.measures[m].volta)
  const ending = p.bars.map((m) => s.measures[m].volta).find(Boolean)
  const bars = barName(s, own[0], own[own.length - 1])
  const section = s.measures[p.start].section
  return `${section ? `${section}, ${bars.toLowerCase()}` : bars}${ending ? `, ending ${ending.join('+')}` : ''}`
}

/** Puts a whole text under the notes. */
export function LyricsDialog() {
  const score = useStore((s) => s.score)
  const sel = useMemo(() => S.selEvent(), [])
  const [text, setText] = useState('')
  const [split, setSplit] = useState<Split>('auto')
  const [chosen, setFollow] = useState<'phrases' | 'notes'>()
  const [order, setOrder] = useState<'sung' | 'line'>('sung')
  const [verse, setVerse] = useState(0)
  // voices that have notes: the beginning of each instrument, or the selected note
  const starts = useMemo(() => {
    const list: { name: string; loc: Loc; from?: string }[] = score.parts.flatMap((p, part) => {
      const loc = { part, staff: 0, voice: 0 }
      return !p.percussion && singable(score, loc).length ? [{ name: `${p.name || `Part ${part + 1}`}, from the start`, loc }] : []
    })
    if (sel && singable(score, sel.pos, sel.ev.id).length) list.unshift({ name: `Selected note, ${barName(score, sel.pos.m).toLowerCase()}`, loc: sel.pos, from: sel.ev.id })
    return list
  }, [score, sel])
  const [start, setStart] = useState(0)
  const at = starts[start]
  const notes = useMemo(() => (at ? singable(score, at.loc, at.from) : []), [score, at])
  const list = useMemo(() => (at ? passes(score, at.loc, at.from) : []), [score, at])
  const times = Math.max(0, ...list.map((p) => p.line)) + 1
  const [most, setMost] = useState<number>()
  const under = most ?? Math.max(3, times)

  const words = useMemo(() => readWords(text), [text])
  const lang = useMemo(() => languageOf(words.stanzas.flat().join(' ')), [words])
  const byHand = split === 'hyphens' || (split === 'auto' && alreadySplit(text))
  const rules: Lang | undefined = byHand ? undefined : split === 'auto' ? (lang ?? guess()) : (split as Lang)
  // whoever writes underscores has counted the notes
  const follow = chosen ?? (/(^|\s)_|_(\s|$)/.test(text) ? 'notes' : 'phrases')
  const stanzas = useMemo(
    () =>
      words.stanzas.map((s) =>
        s.map((line) => {
          const x = sung([line], rules)
          return { text: byHand ? joined(x) : line, words: x }
        }),
      ),
    [words, rules, byHand],
  )
  const total = stanzas.flat().reduce((a, l) => a + l.words.length, 0)
  const dealt = useMemo(() => deal(score, list, stanzas, { ...words, under }), [score, list, stanzas, words, under])
  // what was chosen by hand holds as long as the text is divided in the same way
  const shape = `${start}/${dealt.map((c) => c.text.length)}`
  const [own, setOwn] = useState<{ shape: string; to: Record<number, Goal> }>({ shape: '', to: {} })
  const chunks = dealt.map((c, i) => ({ ...c, to: (own.shape === shape && own.to[i]) || c.to }))
  const inOrder = order === 'sung'
  const goals = [...new Map(list.map((p) => [p.start, p])).values()].flatMap((p) => {
    const same = list.filter((q) => q.start === p.start)
    const lines = Math.min(MAX_VERSES, Math.max(under, 1 + Math.max(...same.flatMap((q) => q.notes.map((n) => n.ev.lyrics?.length ?? 0)), ...chunks.map((c) => (typeof c.to === 'object' && c.to.start === p.start ? c.to.line : 0)))))
    return Array.from({ length: lines }, (_, line) => ({ start: p.start, line, name: nameOf(score, same.find((q) => q.line === line) ?? same[same.length - 1]) }))
  })
  // stretches that get more than they have notes for
  const load = new Map<string, number>()
  if (inOrder) for (const c of chunks) if (typeof c.to === 'object') load.set(keyOf(c.to), (load.get(keyOf(c.to)) ?? 0) + c.words.length)
  const tight = [...load].filter(([k, n]) => n > notesOf(list, ...(k.split('.').map(Number) as [number, number])).length)
  const old = !!at && (inOrder ? [...load.keys()].some((k) => ((g) => typeof g === 'object' && notesOf(list, g.start, g.line).some((n) => n.ev.lyrics?.[g.line]))(goalOf(k))) : versesOf(score, at.loc) > verse)

  const apply = () => {
    if (!at) return
    let left = 0
    S.edit((d) => {
      if (inOrder) {
        const whole = !at.from && chunks.some((c) => typeof c.to === 'object' && c.to.line === 0)
        left = layWords(d, passes(d, at.loc, at.from), chunks, { lang: rules ?? lang, count: follow === 'notes', append: !whole })
        return
      }
      const row = stanzas.flat().flatMap((l) => l.words)
      const slots = singable(d, at.loc, at.from)
      if (!at.from) clearVerse(d, at.loc, verse)
      left = placeWords(d, slots, row, follow === 'notes' ? countWords(slots, row) : fitWords(slots, row, rules ?? lang), verse)
    })
    close()
    S.toast(left ? `${left} syllables did not fit on the notes.` : 'Words out of step? Select a note and move them with the arrows in the Edit panel.')
  }
  if (!starts.length)
    return (
      <Modal title="Lyrics from a text" close={close}>
        <p>Write some notes first. Then the words can go under them.</p>
      </Modal>
    )
  return (
    <Modal
      title="Lyrics from a text"
      close={close}
      foot={
        <Btn className="primary" disabled={!total} onClick={apply}>
          Place under the notes
        </Btn>
      }
    >
      <textarea autoFocus rows={8} aria-label="Words" value={text} placeholder={'Paste or type all the words here as they are sung, one line for each phrase and an empty line after each verse.\n\nAmazing grace, how sweet the sound,\nThat saved a wretch like me!'} onChange={(e) => setText(e.target.value)} />
      <div className="form">
        <Field label="Begin at">
          <select value={start} onChange={(e) => setStart(Number(e.target.value))}>
            {starts.map((x, i) => (
              <option key={i} value={i}>
                {x.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Split words">
          <select value={split} onChange={(e) => setSplit(e.target.value as Split)}>
            <option value="auto">Automatic{total ? ` (${byHand ? 'at the hyphens' : LANGS.find(([l]) => l === rules)![1]})` : ''}</option>
            {LANGS.map(([l, name]) => (
              <option key={l} value={l}>
                {name}
              </option>
            ))}
            <option value="hyphens">Only at hyphens</option>
          </select>
        </Field>
        <div className="field">
          <span>Order</span>
          <Seg label="Order" value={order} set={setOrder} items={[['sung', 'As it is sung', 'Verses, repeats and endings each get their own words'], ['line', 'All in one line', 'Straight through the bars, one stanza after the other']]} />
        </div>
        <div className="field">
          <span>Follow</span>
          <Seg label="Follow" value={follow} set={setFollow} items={[['phrases', 'The phrases'], ['notes', 'Every note']]} />
        </div>
        {inOrder ? (
          <Field label="Verses under the notes, at most">
            <Num label="Verses under the notes, at most" min={1} max={MAX_VERSES} value={under} set={setMost} />
          </Field>
        ) : (
          <Field label="Verse">
            <Num label="Verse" min={1} max={MAX_VERSES} value={verse + 1} set={(v) => setVerse(v - 1)} />
          </Field>
        )}
      </div>
      {total > 0 && (
        <>
          {inOrder && (
            <div className="deal" role="group" aria-label="Where the words go">
              {chunks.map((c, i) => (
                <label key={i} className={tight.some(([k]) => k === keyOf(c.to)) ? 'tight' : ''}>
                  <span title={c.text.join('\n')}>{c.text[0]}</span>
                  <select aria-label={`Where “${c.text[0]}” goes`} value={keyOf(c.to)} onChange={(e) => setOwn({ shape, to: { ...(own.shape === shape && own.to), [i]: goalOf(e.target.value) } })}>
                    {goals.map((g) => (
                      <option key={keyOf(g)} value={keyOf(g)}>
                        {g.name}: verse {g.line + 1}
                      </option>
                    ))}
                    <option value="text">As text after the music</option>
                    <option value={c.to === 'same' ? 'same' : 'none'}>{c.to === 'same' ? 'Same words again, written once' : 'Leave out'}</option>
                  </select>
                </label>
              ))}
            </div>
          )}
          <p className={(inOrder ? tight.length : total > notes.length) ? 'error' : 'tip'} role="status">
            {inOrder
              ? tight.length > 0 && `There are more syllables than notes where it is marked, up to ${Math.max(...tight.map(([k, n]) => n - notesOf(list, ...(k.split('.').map(Number) as [number, number])).length))} too many. The last ones will not fit. `
              : `${total} syllables for ${notes.length} notes. ${total > notes.length ? 'The last words will not fit. ' : ''}`}
            {old && (inOrder || !at?.from) && 'The words that are there now will be replaced.'}
          </p>
          {!byHand && (
            <div className="split">
              <pre aria-label="Syllables">{hyphenated(words.stanzas, rules!)}</pre>
              <Btn
                className="labelled"
                onClick={() => {
                  setText(hyphenated(words.stanzas, rules!))
                  setSplit('hyphens')
                }}
              >
                Correct the syllables
              </Btn>
            </div>
          )}
        </>
      )}
      <p className="tip">{follow === 'phrases' ? 'Lines end at rests and long notes, and slurs hold a syllable. ' : ''}Headings and chord names are left out. An underscore _ holds the syllable before it for one more note.</p>
    </Modal>
  )
}
/** Without any hint in the text, the language of the browser */
const guess = (): Lang => LANGS.find(([l]) => navigator.language.startsWith(l))?.[0] ?? 'en'
