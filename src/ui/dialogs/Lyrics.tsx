import { useMemo, useState } from 'react'
import { alreadySplit, clearVerse, countWords, fitWords, hyphenated, languageOf, MAX_VERSES, placeWords, readWords, singable, sung, versesOf } from '../../model/lyrics'
import { barName } from '../../model/score'
import { LANGS, type Lang } from '../../model/syllables'
import type { Loc } from '../../model/types'
import { Btn, Field, Modal, Num, Seg } from '../bits'
import * as S from '../store'
import { useStore } from '../store'

const close = () => S.set({ dialog: null })
type Split = 'auto' | 'hyphens' | Lang

/** Puts a whole text under the notes. */
export function LyricsDialog() {
  const score = useStore((s) => s.score)
  const sel = useMemo(() => S.selEvent(), [])
  const [text, setText] = useState('')
  const [split, setSplit] = useState<Split>('auto')
  const [chosen, setFollow] = useState<'phrases' | 'notes'>()
  const [stacked, setStacked] = useState<boolean>()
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

  const words = useMemo(() => readWords(text), [text])
  const lang = useMemo(() => languageOf(words.stanzas.flat().join(' ')), [words])
  const byHand = split === 'hyphens' || (split === 'auto' && alreadySplit(text))
  const rules: Lang | undefined = byHand ? undefined : split === 'auto' ? (lang ?? guess()) : (split as Lang)
  const stanzas = useMemo(() => words.stanzas.map((s) => sung(s, rules)), [words, rules])
  const total = stanzas.reduce((a, s) => a + s.length, 0)
  const longest = Math.max(0, ...stanzas.map((s) => s.length))
  // numbered or equally long stanzas for a tune that is too short for all of them are verses
  const likely = stanzas.length > 1 && (words.numbered || (total > notes.length * 1.1 && Math.min(...stanzas.map((s) => s.length)) > longest * 0.75))
  const verses = stanzas.length > 1 && (stacked ?? likely)
  const need = verses ? longest : total
  // whoever writes underscores has counted the notes
  const follow = chosen ?? (/(^|\s)_|_(\s|$)/.test(text) ? 'notes' : 'phrases')
  const old = at && versesOf(score, at.loc) > verse

  const apply = () => {
    if (!at) return
    let left = 0
    S.edit((d) => {
      const list = singable(d, at.loc, at.from)
      const rows = verses ? stanzas.slice(0, MAX_VERSES - verse) : [stanzas.flat()]
      left = stanzas.slice(verses ? rows.length : stanzas.length).reduce((a, s) => a + s.length, 0)
      rows.forEach((row, i) => {
        if (!at.from) clearVerse(d, at.loc, verse + i)
        left += placeWords(d, list, row, follow === 'notes' ? countWords(list, row) : fitWords(list, row, rules ?? lang), verse + i)
      })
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
      <textarea autoFocus rows={8} aria-label="Words" value={text} placeholder={'Paste or type the words here, one line for each phrase.\n\nAmazing grace, how sweet the sound,\nThat saved a wretch like me!'} onChange={(e) => setText(e.target.value)} />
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
        <Field label={verses ? 'First verse' : 'Verse'}>
          <Num label="Verse" min={1} max={MAX_VERSES} value={verse + 1} set={(v) => setVerse(v - 1)} />
        </Field>
        <div className="field">
          <span>Follow</span>
          <Seg label="Follow" value={follow} set={setFollow} items={[['phrases', 'The phrases'], ['notes', 'Every note']]} />
        </div>
        {stanzas.length > 1 && (
          <div className="field wide">
            <span>{stanzas.length} stanzas</span>
            <Seg label="Stanzas" value={verses ? 'v' : 'n'} set={(x) => setStacked(x === 'v')} items={[['n', 'One after another'], ['v', 'Verses under the same notes']]} />
          </div>
        )}
      </div>
      {total > 0 && (
        <>
          <p className={need > notes.length ? 'error' : 'tip'} role="status">
            {need} syllables{verses ? ' in the longest verse' : ''} for {notes.length} notes.
            {need > notes.length && ' The last words will not fit.'}
            {old && !at?.from && ' The words that are there now will be replaced.'}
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
