import { ArrowDownToLine, ArrowUpToLine, Copy, Plus, Trash2 } from 'lucide-react'
import * as E from '../../model/edit'
import { keyName, pitchLabel } from '../../model/pitch'
import { barName, barNumber, clefAt, keyAt, meterAt, tempoAt } from '../../model/score'
import type { ClefName, Jump, MeasureInfo } from '../../model/types'
import { Btn, Field, Num, Seg, Switch } from '../bits'
import * as S from '../store'
import { useStore } from '../store'
import { KeySelect, MeterSelect } from './choices'
import { Words, Graces, Strings, Playing, DrumPads } from './NoteTools'
import { ChordEditor } from './ChordsPanel'

const JUMPS: [Jump | '', string][] = [
  ['', 'None'],
  ['segno', 'Segno'],
  ['coda', 'Coda'],
  ['toCoda', 'To Coda'],
  ['fine', 'Fine'],
  ['dc', 'D.C.'],
  ['ds', 'D.S.'],
  ['dcFine', 'D.C. al Fine'],
  ['dsFine', 'D.S. al Fine'],
  ['dcCoda', 'D.C. al Coda'],
  ['dsCoda', 'D.S. al Coda'],
]
const CLEFS: [ClefName, string][] = [
  ['G', 'Treble'],
  ['G8vb', 'Treble, octave lower'],
  ['F', 'Bass'],
  ['C', 'Alto'],
  ['T', 'Tenor'],
  ['perc', 'Percussion'],
]

export function EditPanel() {
  const s = useStore((x) => x)
  const { score } = s
  if (s.sel.kind === 'chord') return <ChordEditor id={s.sel.id} />
  const [a, b] = S.selMeasures(s)
  const info = score.measures[a]
  const f = S.selEvent(s)
  const single = s.sel.kind === 'ev'
  const ids = S.selIds(s)
  const staves = S.allStaves(s)
  const part = f?.pos.part ?? s.caret?.part ?? 0
  const staff = f?.pos.staff ?? s.caret?.staff ?? 0
  const both = (fn: (m: MeasureInfo) => void) => S.edit((d) => fn(d.measures[a]))
  const meter = info.meter ? `${info.meter.beats}/${info.meter.unit}` : undefined
  const nowMeter = meterAt(score, a)
  const slash = S.slashStyle(s)
  return (
    <>
      {score.parts[part]?.percussion && s.write && <DrumPads />}
      {f && (
        <section>
          <h3>{slash === 'beats' ? 'Slashes' : ids.length > 1 ? `${ids.length} notes and rests` : slash && f.ev.notes.length ? 'Slash' : f.ev.notes.length ? f.ev.notes.map(pitchLabel).join(' ') : 'Rest'}</h3>
          <div className="line">
            <Btn className="labelled" tip="Copy (Ctrl+C)" onClick={() => S.copy()}>
              Copy
            </Btn>
            <Btn className="labelled" tip="Cut (Ctrl+X)" onClick={() => S.copy(true)}>
              Cut
            </Btn>
            <Btn className="labelled" tip="Paste here (Ctrl+V)" onClick={S.paste}>
              Paste
            </Btn>
            <Btn className="labelled" tip="Turn into rests (Delete)" onClick={S.remove}>
              Clear
            </Btn>
          </div>
          {!slash && <div className="line">
            <Btn className="labelled" onClick={() => S.move(1, 'octave')}>
              Octave up
            </Btn>
            <Btn className="labelled" onClick={() => S.move(-1, 'octave')}>
              Octave down
            </Btn>
          </div>}
          {slash !== 'beats' && <div className="line">
            {!slash && <Btn className="labelled" tip="Same sound, other note name (J)" onClick={() => S.command((d, i, n) => E.respell(d, i, n))}>
              Respell
            </Btn>}
            <Btn className="labelled" tip="Join beams" onClick={() => S.command((d, i) => E.setBeam(d, i, 'join'))}>
              Beam
            </Btn>
            <Btn className="labelled" tip="Separate the beam before this note" onClick={() => S.command((d, i) => E.setBeam(d, i.slice(0, 1), 'break'))}>
              Split beam
            </Btn>
          </div>}
          {single && !slash && ids.length === 1 && f.ev.notes.length > 0 && <Graces ev={f.ev} chosen={(s.sel as { note?: string }).note} />}
          {single && !slash && ids.length === 1 && f.ev.notes.length > 0 && <Strings notes={S.sounding(f.ev, (s.sel as { note?: string }).note)} part={part} />}
          {single && !slash && ids.length === 1 && f.ev.notes.length > 0 && <Playing notes={S.sounding(f.ev, (s.sel as { note?: string }).note)} part={part} />}
          {single && <Field label="Text above">
            <input value={f.ev.text ?? ''} placeholder="rit., dolce, …" onChange={(e) => S.edit((d) => void (S.findEvent(d, f.ev.id)!.ev.text = e.target.value || undefined), { key: 'text' })} />
          </Field>}
          {single && f.ev.notes.length > 0 && <Words id={f.ev.id} pos={f.pos} />}
        </section>
      )}
      <section>
        <h3>{barName(s.score, a, b)}</h3>
        {f && (score.measures.length > 1 || staves.several) && (
          <>
            <Field label="Select bars" row>
              <span className="line">
                <Num label="From bar" min={barNumber(score, 0)} max={barNumber(score, b)} value={barNumber(score, a)} set={(v) => S.selectBars({ from: v - barNumber(score, 0) })} />
                to
                <Num label="To bar" min={barNumber(score, a)} max={barNumber(score, score.measures.length - 1)} value={barNumber(score, b)} set={(v) => S.selectBars({ to: v - barNumber(score, 0) })} />
              </span>
            </Field>
            {staves.several && <Switch label="Select them in all staves" on={staves.on} set={(all) => S.selectBars({ all })} />}
          </>
        )}
        <div className="line">
          <Btn tip="Insert a bar before" onClick={() => S.edit((d) => E.insertMeasures(d, a, 1))}>
            <ArrowUpToLine className="turn" />
          </Btn>
          <Btn tip="Insert a bar after" onClick={() => S.edit((d) => E.insertMeasures(d, b + 1, 1))}>
            <ArrowDownToLine className="turn" />
          </Btn>
          <Btn tip="Duplicate the bars" onClick={() => S.edit((d) => E.duplicateMeasures(d, a, b))}>
            <Copy />
          </Btn>
          <Btn tip="Delete the bars" onClick={() => S.edit((d) => E.deleteMeasures(d, a, b), { sel: { kind: 'none' } })}>
            <Trash2 />
          </Btn>
          <Btn className="labelled" tip="Add bars at the end" onClick={() => S.edit((d) => E.appendMeasures(d, 4))}>
            <Plus /> 4 at the end
          </Btn>
        </div>
        <span>{a === b ? 'Show this bar with' : 'Show these bars with'}</span>
        <Seg label="Show with" value={slash ?? ''} items={[['', 'Notes'], ['beats', 'Slashes'], ['rhythm', 'Rhythm']]} set={(v) => S.setSlashes(v || undefined)} />
        {slash && <p className="tip">{slash === 'beats' ? 'A slash for each beat, to play along with the chords.' : 'Slashes in the rhythm of the notes; the chords are played in it. Write notes of any pitch to change it.'} The notes stay underneath and are not heard.</p>}
        <Switch
          label={a === b ? 'Mark to look at again' : 'Mark them to look at again'}
          on={score.measures.slice(a, b + 1).every((m) => m.check)}
          set={(x) =>
            S.edit((d) => {
              for (const m of d.measures.slice(a, b + 1))
                if (!x) delete m.check
                else m.check ??= 'later'
            })
          }
        />
        <Switch label="Repeat starts here" on={!!info.repeatStart} set={(x) => both((m) => void (m.repeatStart = x || undefined))} />
        <Field label="Repeat ends here" row>
          <select value={score.measures[b].repeatEnd ?? ''} onChange={(e) => S.edit((d) => void (d.measures[b].repeatEnd = Number(e.target.value) || undefined))}>
            <option value="">No</option>
            <option value="2">Play twice</option>
            <option value="3">Play 3 times</option>
            <option value="4">Play 4 times</option>
          </select>
        </Field>
        <Field label="Ending" row>
          <select
            value={info.volta?.join(',') ?? ''}
            onChange={(e) =>
              S.edit((d) => {
                const v = e.target.value ? e.target.value.split(',').map(Number) : undefined
                for (let m = a; m <= b; m++) d.measures[m].volta = v
              })
            }
          >
            <option value="">None</option>
            <option value="1">1.</option>
            <option value="2">2.</option>
            <option value="3">3.</option>
            <option value="1,2">1. 2.</option>
          </select>
        </Field>
        <Field label="Section" row>
          <input value={info.section ?? ''} placeholder="Verse, Chorus, A" onChange={(e) => S.edit((d) => void (d.measures[a].section = e.target.value || undefined), { key: 'section' })} />
        </Field>
        <Field label="Jump" row>
          <select value={info.jump ?? ''} onChange={(e) => both((m) => void (m.jump = (e.target.value as Jump) || undefined))}>
            {JUMPS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </Field>
      </section>
      <section>
        <h3>From {barNumber(score, a) ? `bar ${barNumber(score, a)}` : 'the upbeat'} on</h3>
        <Field label="Time" row>
          <MeterSelect value={meter} none={a ? `${nowMeter.beats}/${nowMeter.unit}, as before` : undefined} set={(m) => S.edit((d) => (m ? E.setMeter(d, a, m) : a && d.measures[a].meter ? (E.setMeter(d, a, meterAt(d, a - 1)), void delete d.measures[a].meter) : undefined))} />
        </Field>
        <Field label="Key" row>
          <KeySelect value={info.key} none={a ? `${keyName(keyAt(score, a).fifths, keyAt(score, a).minor)}, as before` : undefined} set={(k) => S.edit((d) => E.setKey(d, a, k))} />
        </Field>
        <Field label="Tempo" row>
          <Num label="Tempo" min={20} max={300} value={tempoAt(score, a)} set={(n) => S.edit((d) => void (d.measures[a].tempo = n), { key: 'tempo' })} />
        </Field>
        {a > 0 && info.tempo && (
          <Btn className="labelled" onClick={() => both((m) => void delete m.tempo)}>
            Remove the tempo change
          </Btn>
        )}
        <Field label="Clef" row>
          <select
            value={clefAt(score.parts[part], a, staff)}
            onChange={(e) =>
              S.edit((d) => {
                const p = d.parts[part]
                const v = e.target.value as ClefName
                if (a === 0) p.clefs[staff] = v
                else {
                  const list = p.measures[a].clefs ?? p.clefs.map(() => null)
                  list[staff] = v
                  p.measures[a].clefs = list
                }
              })
            }
          >
            {CLEFS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </Field>
      </section>
      <section>
        <h3>Layout after {barName(s.score, b).toLowerCase()}</h3>
        <Seg label="Break" value={score.measures[b + 1]?.break ?? ''} items={[['', 'Automatic'], ['system', 'New line'], ['page', 'New page']]} set={(v) => S.edit((d) => void (d.measures[b + 1] && (d.measures[b + 1].break = (v as 'system') || undefined)))} />
        <Field label="Barline" row>
          <select value={score.measures[b].barline ?? ''} onChange={(e) => S.edit((d) => void (d.measures[b].barline = (e.target.value as 'double') || undefined))}>
            <option value="">Single</option>
            <option value="double">Double</option>
            <option value="final">Final</option>
          </select>
        </Field>
      </section>
    </>
  )
}
