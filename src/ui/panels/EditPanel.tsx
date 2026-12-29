/** Edit panel: what can be done with the selected notes or bars. */
import { ArrowDown, ArrowUp, ChevronRight, ClipboardPaste, Copy, CopyPlus, Eraser, Scissors, Trash2, UnfoldHorizontal, X } from 'lucide-react'
import { useState } from 'react'
import * as E from '../../model/edit'
import { keyName, pitchLabel } from '../../model/pitch'
import { barName, barNumber, clefAt, keyAt, meterAt, tempoAt } from '../../model/score'
import type { ClefName, Jump, MeasureInfo } from '../../model/types'
import { Btn, Field, Num, Row, Seg, Switch } from '../bits'
import { AddBarIcon, BarlineIcon, BeamIcon } from '../icons'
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

/** The selected bars, with fields for the first and last one as soon as there are several */
function Range({ a, b }: { a: number; b: number }) {
  const score = useStore((s) => s.score)
  // the fields stay while a number is typed that makes it one bar for a moment
  const [typing, setTyping] = useState(false)
  const first = barNumber(score, 0)
  const last = score.measures.length - 1
  if (a === b && !typing)
    return (
      <div className="line head">
        <h3>{barName(score, a)}</h3>
        {last > 0 && (
          <Btn tip="Select more bars" onClick={() => S.selectBars(b < last ? { to: b + 1 } : { from: a - 1 })}>
            <UnfoldHorizontal />
          </Btn>
        )}
      </div>
    )
  return (
    <div className="line head" onFocus={() => setTyping(true)} onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setTyping(false)}>
      <h3>Bars</h3>
      <Num label="From bar" min={first} max={barNumber(score, b)} value={barNumber(score, a)} set={(v) => S.selectBars({ from: v - first })} />
      –
      <Num label="To bar" min={barNumber(score, a)} max={barNumber(score, last)} value={barNumber(score, b)} set={(v) => S.selectBars({ to: v - first })} />
    </div>
  )
}

export function EditPanel() {
  const s = useStore((x) => x)
  const [more, setMore] = useState(() => S.saved('more') === '1')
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
  const spoken = !!f?.ev.notes.some((n) => n.spoken)
  const range = f && (score.measures.length > 1 || staves.several)
  const times = score.measures[b].repeatEnd
  const barline = score.measures[b].barline
  const next = score.measures[b + 1]?.break
  // what is set below "More", to be seen while that is closed
  const rare = [
    info.volta && `${info.volta.join('. ')}. ending`,
    info.jump && JUMPS.find(([v]) => v === info.jump)![1],
    barline && `${barline} barline`,
    next && (next === 'page' ? 'new page' : 'new line'),
  ].filter(Boolean)
  return (
    <>
      {score.parts[part]?.percussion && s.write && <DrumPads />}
      {f && (
        <section className="edit">
          <div className="line head">
            <h3>{slash === 'beats' ? 'Slashes' : ids.length > 1 ? `${ids.length} selected` : slash && f.ev.notes.length ? 'Slash' : spoken ? 'Spoken note' : f.ev.notes.length ? f.ev.notes.map(pitchLabel).join(' ') : 'Rest'}</h3>
            <Btn tip="Copy" keys="Ctrl+C" onClick={() => S.copy()}>
              <Copy />
            </Btn>
            <Btn tip="Cut" keys="Ctrl+X" onClick={() => S.copy(true)}>
              <Scissors />
            </Btn>
            <Btn tip="Paste here" keys="Ctrl+V" onClick={S.paste}>
              <ClipboardPaste />
            </Btn>
            <Btn tip="Turn into rests" keys="Delete" onClick={S.remove}>
              <Eraser />
            </Btn>
          </div>
          {!slash && (
            <>
              <Row label="Octave">
                <Btn tip="Octave up" keys="Ctrl+ArrowUp" onClick={() => S.move(1, 'octave')}>
                  <ArrowUp />
                </Btn>
                <Btn tip="Octave down" keys="Ctrl+ArrowDown" onClick={() => S.move(-1, 'octave')}>
                  <ArrowDown />
                </Btn>
              </Row>
              {(!spoken || ids.length > 1) && <Row label="Spelling">
                <Btn className="labelled" tip="Same sound, other note name" keys="J" aria-label="Same sound, other note name" onClick={() => S.command((d, i, n) => E.respell(d, i, n))}>
                  F♯ ⇄ G♭
                </Btn>
              </Row>}
            </>
          )}
          {slash !== 'beats' && (
            <Row label="Beam">
              <Btn tip="Join with a beam" onClick={() => S.command((d, i) => E.setBeam(d, i, 'join'))}>
                <BeamIcon />
              </Btn>
              <Btn tip="Separate the beam before this note" onClick={() => S.command((d, i) => E.setBeam(d, i.slice(0, 1), 'break'))}>
                <BeamIcon split />
              </Btn>
            </Row>
          )}
          {single && !slash && ids.length === 1 && f.ev.notes.length > 0 && <Graces ev={f.ev} chosen={(s.sel as { note?: string }).note} />}
          {single && !slash && ids.length === 1 && f.ev.notes.length > 0 && !spoken && <Strings notes={S.sounding(f.ev, (s.sel as { note?: string }).note)} part={part} />}
          {single && !slash && ids.length === 1 && f.ev.notes.length > 0 && !spoken && <Playing notes={S.sounding(f.ev, (s.sel as { note?: string }).note)} part={part} />}
          {single && <Field label="Text" row>
            <input value={f.ev.text ?? ''} placeholder="rit., dolce, …" onChange={(e) => S.edit((d) => void (S.findEvent(d, f.ev.id)!.ev.text = e.target.value || undefined), { key: 'text' })} />
          </Field>}
          {single && f.ev.notes.length > 0 && <Words id={f.ev.id} pos={f.pos} />}
        </section>
      )}
      <section className="edit">
        {range ? <Range a={a} b={b} /> : <h3>{barName(score, a, b)}</h3>}
        {range && staves.several && <Switch label="In all staves" on={staves.on} set={(all) => S.selectBars({ all })} />}
        <div className="line">
          <Btn tip="Add a bar before" onClick={() => S.edit((d) => E.insertMeasures(d, a, 1))}>
            <AddBarIcon />
          </Btn>
          <Btn tip="Add a bar after" onClick={() => S.edit((d) => E.insertMeasures(d, b + 1, 1))}>
            <AddBarIcon after />
          </Btn>
          <Btn tip="Duplicate the bars" onClick={() => S.edit((d) => E.duplicateMeasures(d, a, b))}>
            <CopyPlus />
          </Btn>
          <Btn tip="Delete the bars" onClick={() => S.edit((d) => E.deleteMeasures(d, a, b), { sel: { kind: 'none' } })}>
            <Trash2 />
          </Btn>
          <Btn className="labelled" tip="Add 4 bars at the end" onClick={() => S.edit((d) => E.appendMeasures(d, 4))}>
            +4 at end
          </Btn>
        </div>
        <Field label="Section" row>
          <input value={info.section ?? ''} placeholder="Verse, Chorus, A" onChange={(e) => S.edit((d) => void (d.measures[a].section = e.target.value || undefined), { key: 'section' })} />
        </Field>
        <Row label="Repeat">
          <Btn tip="Repeat starts here" on={!!info.repeatStart} onClick={() => both((m) => void (m.repeatStart = !m.repeatStart || undefined))}>
            <BarlineIcon line="start" />
          </Btn>
          <Btn tip="Repeat ends here" on={!!times} onClick={() => S.edit((d) => void (d.measures[b].repeatEnd = times ? undefined : 2))}>
            <BarlineIcon line="end" />
          </Btn>
          {times && (
            <select aria-label="Times played" value={times} onChange={(e) => S.edit((d) => void (d.measures[b].repeatEnd = Number(e.target.value)))}>
              {[2, 3, 4].map((n) => (
                <option key={n} value={n}>
                  {n}×
                </option>
              ))}
            </select>
          )}
        </Row>
        <Field label="Show" row>
          <Seg label="Show" value={slash ?? ''} items={[['', 'Notes'], ['beats', 'Slashes'], ['rhythm', 'Rhythm']]} set={(v) => S.setSlashes(v || undefined)} />
        </Field>
        {slash && <p className="tip">{slash === 'beats' ? 'One slash per beat.' : 'Slashes in the rhythm of the notes; the chords play it.'} The notes are kept, but not heard.</p>}
        <Switch
          label="Check later"
          on={score.measures.slice(a, b + 1).every((m) => m.check)}
          set={(x) =>
            S.edit((d) => {
              for (const m of d.measures.slice(a, b + 1))
                if (!x) delete m.check
                else m.check ??= 'later'
            })
          }
        />
        <button
          type="button"
          className="more"
          aria-expanded={more}
          onClick={() => {
            setMore(!more)
            S.keep('more', !more)
          }}
        >
          <ChevronRight />
          More
          {!more && (rare.length ? <small className="set">{rare.join(' · ')}</small> : <small>Endings, jumps, barlines, breaks</small>)}
        </button>
        {more && (
          <>
            <Field label="Ending" row>
              <Seg
                label="Ending"
                value={info.volta?.join(',') ?? ''}
                items={[['', '–', 'None'], ['1', '1.'], ['2', '2.'], ['3', '3.'], ['1,2', '1. 2.']]}
                set={(v) =>
                  S.edit((d) => {
                    for (let m = a; m <= b; m++) d.measures[m].volta = v ? v.split(',').map(Number) : undefined
                  })
                }
              />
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
            <Field label="Barline" row>
              <Seg
                label="Barline"
                value={barline ?? ''}
                items={[['', <BarlineIcon key="single" line="single" />, 'Single'], ['double', <BarlineIcon key="double" line="double" />, 'Double'], ['final', <BarlineIcon key="final" line="final" />, 'Final']]}
                set={(v) => S.edit((d) => void (d.measures[b].barline = (v as 'double') || undefined))}
              />
            </Field>
            <Field label="Break after" row>
              <Seg label="Break after" value={next ?? ''} items={[['', 'Auto'], ['system', 'Line'], ['page', 'Page']]} set={(v) => S.edit((d) => void (d.measures[b + 1] && (d.measures[b + 1].break = (v as 'system') || undefined)))} />
            </Field>
          </>
        )}
      </section>
      <section className="edit">
        <h3>From here on</h3>
        <Field label="Time" row>
          <MeterSelect value={meter} none={a ? `${nowMeter.beats}/${nowMeter.unit}, as before` : undefined} set={(m) => S.edit((d) => (m ? E.setMeter(d, a, m) : a && d.measures[a].meter ? (E.setMeter(d, a, meterAt(d, a - 1)), void delete d.measures[a].meter) : undefined))} />
        </Field>
        <Field label="Key" row>
          <KeySelect value={info.key} none={a ? `${keyName(keyAt(score, a).fifths, keyAt(score, a).minor)}, as before` : undefined} set={(k) => S.edit((d) => E.setKey(d, a, k))} />
        </Field>
        <Row label="Tempo">
          <Num label="Tempo" min={20} max={300} value={tempoAt(score, a)} set={(n) => S.edit((d) => void (d.measures[a].tempo = n), { key: 'tempo' })} />
          {a > 0 && info.tempo && (
            <Btn tip="Remove the tempo change" onClick={() => both((m) => void delete m.tempo)}>
              <X />
            </Btn>
          )}
        </Row>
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
    </>
  )
}
