import { FileImage } from 'lucide-react'
import { useMemo, useState } from 'react'
import { beatTicks, meterTicks } from '../../model/duration'
import * as E from '../../model/edit'
import { MAX_VERSES, versesOf } from '../../model/lyrics'
import { meterAt } from '../../model/score'
import { PPQ, type ScoreSettings } from '../../model/types'
import { verseToNotes, verseToText, voiceWithWords } from '../../model/verses'
import { attach } from '../actions'
import { Btn, Field, Num, pickFile, Seg, Switch } from '../bits'
import * as S from '../store'
import { useStore } from '../store'

/** How the verses are shown: under the notes, or as text after the music */
function Lyrics() {
  const score = useStore((s) => s.score)
  const loc = useMemo(() => voiceWithWords(score), [score])
  const lines = loc ? versesOf(score, loc) : 0
  const more = score.verses?.length ?? 0
  // the text as it is typed, with empty lines at the end
  const [typed, setTyped] = useState<string>()
  const move = (n: number) => {
    let left = 0
    S.edit((d) => {
      for (let i = lines; i > n; i--) verseToText(d)
      for (let i = lines; i < n && d.verses?.length; i++) left += verseToNotes(d)
    })
    if (left) S.toast(`${left} syllables did not fit on the notes.`)
  }
  return (
    <section>
      <h3>Lyrics</h3>
      <Btn className="labelled fill" onClick={() => S.set({ dialog: 'lyrics' })}>
        Lyrics from a text…
      </Btn>
      {lines + more > 1 && (
        <Field label="Verses under the notes" row>
          <Num label="Verses under the notes" min={0} max={Math.min(MAX_VERSES, lines + more)} value={lines} set={move} />
        </Field>
      )}
      <Field label={lines ? `Further verses, printed after the music from ${lines + 1}. on` : 'Verses printed after the music'}>
        <textarea
          rows={more ? 8 : 3}
          value={typed ?? score.verses?.join('\n\n') ?? ''}
          placeholder="An empty line begins the next verse"
          onChange={(e) => {
            const text = e.target.value
            setTyped(text)
            const list = text.split(/\n\s*\n/).map((v) => v.trim()).filter(Boolean)
            S.edit((d) => void (d.verses = list.length ? list : undefined), { key: 'verses' })
          }}
          onBlur={() => setTyped(undefined)}
        />
      </Field>
    </section>
  )
}
export function ScorePanel() {
  const original = useStore((s) => s.original)
  const score = useStore((s) => s.score)
  const st = score.settings
  const put = (o: Partial<ScoreSettings>, key?: string) => S.edit((d) => void Object.assign(d.settings, o), { key })
  const text = (k: 'title' | 'subtitle' | 'composer' | 'lyricist' | 'copyright', label: string) => (
    <Field label={label} row>
      <input value={score[k]} onChange={(e) => S.edit((d) => void (d[k] = e.target.value), { key: k })} />
    </Field>
  )
  const pickup = score.measures[0].length
  const m0 = meterAt(score, 0)
  const beat = beatTicks(m0) / (m0.unit === 4 ? 2 : 1)
  return (
    <>
      <section>
        <h3>Heading</h3>
        {text('title', 'Title')}
        {text('subtitle', 'Subtitle')}
        {text('composer', 'Composer')}
        {text('lyricist', 'Words by')}
        {text('copyright', 'Footer')}
      </section>
      {!original && (
        <section>
          <h3>Original</h3>
          <p className="tip">Was this score read from a scan or PDF? Add the file, and you can compare with it. Your corrections stay.</p>
          <Btn className="labelled" onClick={() => pickFile('.pdf,.png,.jpg,.jpeg,.webp', (f) => void attach(f))}>
            <FileImage /> Add the original
          </Btn>
        </section>
      )}
      <section>
        <h3>Page</h3>
        <Field label="Staff size" row>
          <input type="range" min={60} max={130} step={5} value={st.staffSize} onChange={(e) => put({ staffSize: Number(e.target.value) }, 'size')} />
        </Field>
        <Field label="Bars per line" row>
          <select value={st.barsPerLine} onChange={(e) => put({ barsPerLine: Number(e.target.value) })}>
            <option value={0}>Automatic</option>
            {[1, 2, 3, 4, 5, 6, 8].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </Field>
        <Field label="Paper" row>
          <Seg label="Paper" value={st.paper} items={[['a4', 'A4'], ['letter', 'Letter']]} set={(paper) => put({ paper })} />
        </Field>
        <Switch label="Bar numbers" on={st.measureNumbers} set={(measureNumbers) => put({ measureNumbers })} />
      </section>
      <section>
        <h3>Music</h3>
        <Field label="Pickup bar" row>
          <select value={pickup ?? ''} onChange={(e) => S.edit((d) => E.setPickup(d, Number(e.target.value) || undefined))}>
            <option value="">None</option>
            {Array.from({ length: Math.ceil(meterTicks(m0) / beat) - 1 }, (_, i) => (i + 1) * beat).map((t) => (
              <option key={t} value={t}>
                {(t * m0.unit) / (4 * PPQ)} × 1/{m0.unit}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Swing" row>
          <Seg label="Swing" value={st.swing <= 0.51 ? 0.5 : st.swing < 0.64 ? 0.6 : 0.67} items={[[0.5, 'Off'], [0.6, 'Light'], [0.67, 'Full']]} set={(swing) => put({ swing })} />
        </Field>
        <Btn className="labelled fill" onClick={() => S.set({ dialog: 'transpose' })}>
          Transpose, shift, change note values…
        </Btn>
      </section>
      <Lyrics />
    </>
  )
}
