import { FileImage } from 'lucide-react'
import { beatTicks, meterTicks } from '../../model/duration'
import * as E from '../../model/edit'
import { meterAt } from '../../model/score'
import { PPQ, type ScoreSettings } from '../../model/types'
import { attach } from '../actions'
import { Btn, Field, pickFile, Seg, Switch } from '../bits'
import * as S from '../store'
import { useStore } from '../store'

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
        <Btn className="labelled fill" onClick={() => S.set({ dialog: 'lyrics' })}>
          Lyrics from a text…
        </Btn>
      </section>
    </>
  )
}
