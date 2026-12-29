/** Score panel: titles and how the score looks and sounds. */
import { CircleHelp, FileImage } from 'lucide-react'
import * as E from '../../model/edit'
import { meterAt } from '../../model/score'
import type { ScoreSettings } from '../../model/types'
import { LINE_STEP, USUAL, type Sizes } from '../../render/fit'
import { attach, fitOn } from '../actions'
import { Btn, Field, pickFile, Row, Seg, Slide, Switch } from '../bits'
import * as S from '../store'
import { useStore } from '../store'
import { PickupSelect } from './choices'

export function ScorePanel() {
  const original = useStore((s) => s.original)
  const dark = useStore((s) => s.dark)
  const flow = useStore((s) => s.flow)
  const score = useStore((s) => s.score)
  const st = score.settings
  const put = (o: Partial<ScoreSettings>, key?: string) => S.edit((d) => void Object.assign(d.settings, o), { key })
  const text = (k: 'title' | 'subtitle' | 'composer' | 'lyricist' | 'copyright', label: string) => (
    <Field label={label} row>
      <input value={score[k]} onChange={(e) => S.edit((d) => void (d[k] = e.target.value), { key: k })} />
    </Field>
  )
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
      <section>
        <h3>Music</h3>
        <Field label="Pickup bar" row>
          <PickupSelect meter={meterAt(score, 0)} value={score.measures[0].length} set={(ticks) => S.edit((d) => E.setPickup(d, ticks))} />
        </Field>
        <Field label="Swing" row>
          <Seg label="Swing" value={st.swing <= 0.51 ? 0.5 : st.swing < 0.64 ? 0.6 : 0.67} items={[[0.5, 'Off'], [0.6, 'Light'], [0.67, 'Full']]} set={(swing) => put({ swing })} />
        </Field>
        <Btn className="labelled fill" onClick={() => S.set({ dialog: 'transpose' })}>
          Transpose, shift, change note values…
        </Btn>
      </section>
      <section>
        <h3>Page</h3>
        <Row label="Fit on">
          {[1, 2].map((n) => (
            <Btn key={n} className="labelled" tip="Make everything smaller, but only as far as needed" onClick={() => void fitOn(n)}>
              {n === 1 ? '1 page' : '2 pages'}
            </Btn>
          ))}
        </Row>
        <Slide label="Staff size" value={st.staffSize} min={50} max={130} unit="%" set={(staffSize) => put({ staffSize }, 'size')} />
        <Slide label="Lyrics size" value={st.lyricsSize} min={60} max={140} unit="%" set={(lyricsSize) => put({ lyricsSize }, 'lyrics-size')} />
        <Slide label="Line spacing" value={st.lineSpace} min={0} max={200} step={LINE_STEP} unit="%" set={(lineSpace) => put({ lineSpace }, 'line-space')} />
        <Slide label="Margins" value={st.margin} min={5} max={25} unit="mm" set={(margin) => put({ margin }, 'margin')} />
        {flow && <p className="tip">The lines fit the window now. Margins show on paper pages, in PDFs and in print.</p>}
        {Object.entries(USUAL).some(([k, v]) => st[k as keyof Sizes] !== v) && (
          <Btn className="labelled fill" onClick={() => put(USUAL)}>
            Back to the usual sizes
          </Btn>
        )}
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
      {!original && (
        <section>
          <h3>Original</h3>
          <p className="tip">Was this score read from a scan or PDF? Add the file, and you can compare with it. Your corrections stay.</p>
          <Btn className="labelled" onClick={() => pickFile('.pdf,.png,.jpg,.jpeg,.webp', (f) => void attach(f))}>
            <FileImage /> Add the original
          </Btn>
        </section>
      )}
      {/* where the bars have no room for these */}
      <section className="phone-only">
        <h3>On this screen</h3>
        <Switch label="Dark surroundings" on={dark} set={S.setDark} />
        <Switch label="Fit the lines to the window" on={flow} set={S.setFlow} />
        <Btn className="labelled fill" onClick={() => S.set({ dialog: 'help' })}>
          <CircleHelp /> Shortcuts and licences
        </Btn>
      </section>
    </>
  )
}
