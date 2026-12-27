import { ArrowDown, ArrowDownToLine, ArrowLeft, ArrowRight, ArrowUp, ArrowUpToLine, Copy, Disc3, FileImage, Guitar, Headphones, ListMusic, Plus, SlidersHorizontal, SquarePen, Trash2, Volume2, VolumeX, X, Gauge, Eye } from 'lucide-react'
import { useMemo, useState } from 'react'
import { player } from '../audio/player'
import { capoChord, chordLabel, parseChord, QUALITIES, voicingFor, voicings } from '../model/chords'
import { beatTicks, meterTicks } from '../model/duration'
import * as E from '../model/edit'
import { shiftWords, versesOf } from '../model/lyrics'
import { DRUMS, keyName, midiOf, pitchLabel, spellMidi, transposition } from '../model/pitch'
import { barName, barNumber, clefAt, findChord, INSTRUMENTS, keyAt, meterAt, tempoAt } from '../model/score'
import { diagramStrings, FRETTED, landings, openOf, placesOf, stringNames, tabOf, TUNED, tuningName } from '../model/tab'
import { PPQ, type ChordSym, type ClefName, type Ev, type Fretted, type Jump, type Loc, type MeasureInfo, type Note, type Play, type Score, type ScoreSettings, type Step } from '../model/types'
import { fretDiagram } from '../render/fretdiagram'
import { attach } from './actions'
import { Btn, Field, Num, pickFile, Seg, size, Switch } from './bits'
import * as S from './store'
import { useStore, type Panel as PanelId } from './store'
import { toggleLoop } from './shortcuts'

const TABS: [PanelId, string, typeof SquarePen][] = [
  ['edit', 'Edit', SquarePen],
  ['score', 'Score', SlidersHorizontal],
  ['parts', 'Parts', ListMusic],
  ['chords', 'Chords', Guitar],
  ['practice', 'Practice', Headphones],
]
export function Panel() {
  const panel = useStore((s) => s.panel)
  if (!panel) return null
  return (
    <aside className="panel" aria-label="Details">
      <nav role="tablist">
        {TABS.map(([id, name, Icon]) => (
          <button key={id} type="button" role="tab" aria-selected={panel === id} onClick={() => S.set({ panel: id })}>
            <Icon />
            {name}
          </button>
        ))}
        <Btn tip="Close" className="narrow-only" onClick={() => S.set({ panel: null })}>
          <X />
        </Btn>
      </nav>
      <div className="content" role="tabpanel">
        {panel === 'edit' && <EditPanel />}
        {panel === 'score' && <ScorePanel />}
        {panel === 'parts' && <PartsPanel />}
        {panel === 'chords' && <ChordsPanel />}
        {panel === 'practice' && <PracticePanel />}
      </div>
    </aside>
  )
}

// ---------------------------------------------------------------- edit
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
const KEYS = (minor: boolean) => Array.from({ length: 15 }, (_, i) => ({ fifths: i - 7, minor }))
const METERS = ['4/4', '3/4', '2/4', '6/8', '2/2', '3/8', '5/4', '7/8', '9/8', '12/8']

export function KeySelect({ value, set, none }: { value?: { fifths: number; minor?: boolean }; set: (k?: { fifths: number; minor: boolean }) => void; none?: string }) {
  return (
    <select
      value={value ? `${value.fifths}${value.minor ? 'm' : ''}` : ''}
      onChange={(e) => {
        const v = e.target.value
        set(v ? { fifths: parseInt(v), minor: v.endsWith('m') } : undefined)
      }}
    >
      {none && <option value="">{none}</option>}
      {[false, true].map((m) => (
        <optgroup key={String(m)} label={m ? 'Minor' : 'Major'}>
          {KEYS(m).map((k) => (
            <option key={k.fifths} value={`${k.fifths}${m ? 'm' : ''}`}>
              {keyName(k.fifths, m)}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  )
}
export function MeterSelect({ value, set, none }: { value?: string; set: (m?: { beats: number; unit: number }) => void; none?: string }) {
  const list = value && !METERS.includes(value) ? [value, ...METERS] : METERS
  return (
    <select
      value={value ?? ''}
      onChange={(e) => {
        const [beats, unit] = e.target.value.split('/').map(Number)
        set(e.target.value ? { beats, unit } : undefined)
      }}
    >
      {none && <option value="">{none}</option>}
      {list.map((m) => (
        <option key={m}>{m}</option>
      ))}
    </select>
  )
}

/** The syllables of the selected note, to move them and those after them */
function Words({ id, pos }: { id: string; pos: Loc }) {
  const score = useStore((s) => s.score)
  const ev = S.findEvent(score, id)?.ev
  const verses = versesOf(score, pos)
  if (!ev || !verses) return null
  const move = (verse: number, dir: 1 | -1) => {
    let ok = false
    S.edit((d) => void (ok = shiftWords(d, pos, id, verse, dir)))
    if (!ok) S.toast(dir > 0 ? (ev.lyrics?.[verse] ? 'There is no free note after these words.' : 'This note has no word of its own.') : 'The note before already has a word.')
  }
  return (
    <div className="words" role="group" aria-label="Move the words">
      <span>Words from here on</span>
      {Array.from({ length: verses }, (_, v) => (
        <div className="line" key={v}>
          <button type="button" className="word" onClick={() => S.startLyrics(v)} title="Change this syllable">
            {verses > 1 && <small>{v + 1}.</small>} {ev.lyrics?.[v]?.text || '–'}
          </button>
          <Btn tip="One note earlier" onClick={() => move(v, -1)}>
            <ArrowLeft />
          </Btn>
          <Btn tip="One note later" onClick={() => move(v, 1)}>
            <ArrowRight />
          </Btn>
        </div>
      ))}
    </div>
  )
}
/** The grace notes of the selected note */
function Graces({ ev, chosen }: { ev: Ev; chosen?: string }) {
  const list = ev.graces ?? []
  return (
    <div className="graces" role="group" aria-label="Grace notes">
      <span>Grace notes</span>
      <div className="line wrap">
        {list.map((g) => (
          <Btn key={g.id} className="labelled" tip="Select it, then move it with the arrow keys or drag it" on={g.notes.some((n) => n.id === chosen)} onClick={() => S.select(ev.id, g.notes[0].id)}>
            {g.notes.map(pitchLabel).join(' ')}
          </Btn>
        ))}
        <Btn className="labelled" tip="Add a grace note (/)" onClick={S.grace}>
          <Plus /> Add
        </Btn>
        {list.some((g) => g.notes.some((n) => n.id === chosen)) && (
          <>
            <Btn tip="A step higher" onClick={() => S.move(1, 'dia')}>
              <ArrowUp />
            </Btn>
            <Btn tip="A step lower" onClick={() => S.move(-1, 'dia')}>
              <ArrowDown />
            </Btn>
            <Btn tip="Remove this grace note" onClick={S.remove}>
              <Trash2 />
            </Btn>
          </>
        )}
      </div>
      {list.length > 0 && <Switch label="As short as possible (with a stroke)" on={list.every((g) => g.slash)} set={(x) => S.edit((d) => E.strokeGraces(d, ev.id, x))} />}
    </div>
  )
}
/** The strings on which the selected notes can be played */
function Strings({ notes, part }: { notes: Note[]; part: number }) {
  const score = useStore((s) => s.score)
  const tab = useMemo(() => tabOf(score, part), [score, part])
  if (!tab) return null
  const names = stringNames(tab.open.map((o) => o - tab.capo))
  return (
    <div className="graces" role="group" aria-label="Strings">
      <span>String and fret</span>
      {notes.map((n) => {
        const now = tab.frets.get(n.id)
        const places = placesOf(score, part, tab, n)
        return (
          <div key={n.id} className="line wrap">
            {notes.length > 1 && <small>{pitchLabel(n)}</small>}
            {places.map((p) => (
              <Btn key={p.string} className="labelled" tip={`String ${p.string}, ${p.fret ? `fret ${p.fret}` : 'open'} (X for the next)`} on={now?.string === p.string} onClick={() => S.putString(n.id, p.string)}>
                <small>{names[names.length - p.string]}</small> {p.fret}
              </Btn>
            ))}
            {n.string && (
              <Btn className="labelled" tip="Let the program choose the string" onClick={() => S.putString(n.id)}>
                Automatic
              </Btn>
            )}
            {!now && <small>{places.length ? 'Too far away from the other notes' : 'Out of reach'}</small>}
          </div>
        )
      })}
    </div>
  )
}
/** How the selected notes are played: signs that lead to the next note, and bends */
function Playing({ notes, part }: { notes: Note[]; part: number }) {
  const score = useStore((s) => s.score)
  const tab = useMemo(() => tabOf(score, part), [score, part])
  const next = useMemo(() => landings(score, part, true), [score, part])
  if (!tab) return null
  return (
    <div className="graces" role="group" aria-label="Playing">
      <span>Playing</span>
      {notes.map((n) => {
        if (tab.held.has(n.id)) return <small key={n.id}>The sign goes to the note where the tie starts.</small>
        const to = next.get(n.id)
        const sign = (play: Play, label: string, tip: string) => (
          <Btn key={play} className="labelled" tip={`${tip} (W for the next sign)`} on={n.play === play} disabled={!to && typeof play !== 'number'} onClick={() => S.putPlay(n.id, n.play === play ? undefined : play)}>
            {label}
          </Btn>
        )
        return (
          <div key={n.id} className="line wrap">
            {notes.length > 1 && <small>{pitchLabel(n)}</small>}
            {sign('hammer', to && midiOf(to) < midiOf(n) ? 'Pull-off' : 'Hammer-on', 'Only the first note is plucked')}
            {sign('slide', 'Slide', 'Slide to the next note')}
            {sign(1, 'Bend ½', 'Bend by a half step')}
            {sign(2, 'Bend 1', 'Bend by a whole step')}
            {sign(3, 'Bend 1½', 'Bend by one and a half steps')}
            {(n.play === 'hammer' || n.play === 'slide') && !tab.signs.some((x) => x.id === n.id) && <small>{to ? 'Both notes have to be on the same string' : 'There is no next note to lead to'}</small>}
          </div>
        )
      })}
    </div>
  )
}
/** Tunings by name, or string by string */
function Tuning({ part, kind }: { part: number; kind: Fretted }) {
  const score = useStore((s) => s.score)
  const [own, setOwn] = useState(false)
  const p = score.parts[part]
  const open = openOf(p, kind)
  const name = tuningName(kind, open)
  const free = own || !name
  // strings can be tuned up or down by a fifth from what is usual with so many
  const usual = TUNED[kind].find(([, o]) => o.length === open.length)?.[1] ?? open
  return (
    <>
      <Field label="Tuning" row>
        <select
          aria-label={`Tuning for ${p.name}`}
          value={free ? '' : name}
          onChange={(e) => {
            setOwn(!e.target.value)
            const known = TUNED[kind].find(([n]) => n === e.target.value)
            if (known) S.tune(part, known[1])
          }}
        >
          {TUNED[kind].map(([n, o]) => (
            <option key={n} value={n}>
              {n === stringNames(o).join('') ? n : `${n} (${stringNames(o).join(' ')})`}
            </option>
          ))}
          <option value="">Each string…</option>
        </select>
      </Field>
      {free && (
        <div className="strings" role="group" aria-label="Strings from low to high">
          {open.map((o, i) => (
            <select key={i} aria-label={`String ${open.length - i}`} value={o} onChange={(e) => S.tune(part, open.map((x, k) => (k === i ? Number(e.target.value) : x)))}>
              {[...new Set([...Array.from({ length: 15 }, (_, k) => usual[i] + 7 - k), o])].sort((a, b) => b - a).map((m) => (
                <option key={m} value={m}>
                  {pitchLabel(spellMidi(m, 0))}
                </option>
              ))}
            </select>
          ))}
        </div>
      )}
    </>
  )
}
/** Switches the tablature of a part on, and says what to know about it. */
function Tablature({ part }: { part: number }) {
  const score = useStore((s) => s.score)
  const p = score.parts[part]
  const tab = useMemo(() => tabOf(score, part), [score, part])
  if (p.percussion || p.clefs.length > 1) return null
  const octaves = tab ? Math.abs(tab.shift) / 12 : 0
  return (
    <>
      <Field label="Tablature" row>
        <select aria-label={`Tablature for ${p.name}`} value={p.tab ?? ''} onChange={(e) => S.showTab(part, (e.target.value as Fretted) || undefined, p.tabOnly)}>
          <option value="">None</option>
          {(Object.keys(FRETTED) as Fretted[]).map((k) => (
            <option key={k} value={k}>
              {FRETTED[k].name}
            </option>
          ))}
        </select>
      </Field>
      {tab && <Seg label="Show" value={tab.only ? 'only' : 'both'} items={[['both', 'Notes and tablature'], ['only', 'Only tablature']]} set={(v) => S.showTab(part, tab.kind, v === 'only')} />}
      {tab && <Tuning key={tab.kind} part={part} kind={tab.kind} />}
      {tab && (octaves > 0 || tab.capo > 0 || tab.outside.size > 0) && (
        <p className="tip">
          {octaves > 0 && `The numbers sound ${octaves > 1 ? `${octaves} octaves` : 'an octave'} ${tab.shift < 0 ? 'lower' : 'higher'} than the notes. `}
          {tab.capo > 0 && `Frets are counted from the capo at fret ${tab.capo}. `}
          {tab.outside.size > 0 && `${tab.outside.size === 1 ? 'One note is' : `${tab.outside.size} notes are`} out of reach and left out.`}
        </p>
      )}
    </>
  )
}
function EditPanel() {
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
function DrumPads() {
  return (
    <section>
      <h3>Drums</h3>
      <div className="pads">
        {DRUMS.map((d) => (
          <Btn key={d.name} className="labelled" onClick={() => S.writeNotes(S.get().caret!, [{ step: d.step, octave: d.octave, alter: 0 }])}>
            {d.name}
          </Btn>
        ))}
      </div>
    </section>
  )
}

// ---------------------------------------------------------------- score
function ScorePanel() {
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

// ---------------------------------------------------------------- parts
const GROUPS = [...new Set(INSTRUMENTS.map((i) => i.group))]
export function InstrumentOptions() {
  return GROUPS.map((g) => (
    <optgroup key={g} label={g}>
      {INSTRUMENTS.filter((i) => i.group === g).map((i) => (
        <option key={i.name}>{i.name}</option>
      ))}
    </optgroup>
  ))
}
function PartsPanel() {
  const s = useStore((x) => x)
  const parts = s.score.parts
  return (
    <>
      {parts.map((p, i) => {
        const inst = INSTRUMENTS.find((q) => q.program === p.program && !!q.percussion === !!p.percussion && q.transpose?.chrom === (p.transpose.chrom || undefined) && q.clefs.length === p.clefs.length)
        const ch = (o: Partial<typeof p>, key?: string) => S.edit((d) => void Object.assign(d.parts[i], o), { key })
        return (
          <section key={p.id} className="part">
            <div className="line">
              <input aria-label="Name" value={p.name} onChange={(e) => ch({ name: e.target.value }, 'name' + i)} />
              <Btn tip="Show only this part" on={s.viewPart === i} disabled={parts.length < 2} onClick={() => S.set({ viewPart: s.viewPart === i ? null : i })}>
                <Eye />
              </Btn>
              <Btn tip="Remove this part" disabled={parts.length < 2} onClick={() => S.edit((d) => void d.parts.splice(i, 1), { sel: { kind: 'none' } })}>
                <Trash2 />
              </Btn>
            </div>
            <select aria-label="Instrument" value={inst?.name ?? ''} onChange={(e) => S.edit((d) => E.changeInstrument(d, i, INSTRUMENTS.find((q) => q.name === e.target.value)!))}>
              {!inst && <option value="">Imported sound</option>}
              <InstrumentOptions />
            </select>
            <div className="line mix">
              <Btn tip={p.mute ? 'Unmute' : 'Mute'} on={p.mute} onClick={() => ch({ mute: !p.mute || undefined })}>
                {p.mute ? <VolumeX /> : <Volume2 />}
              </Btn>
              <input type="range" aria-label="Volume" min={0} max={1} step={0.02} value={p.volume} onChange={(e) => ch({ volume: Number(e.target.value) }, 'vol' + i)} />
              <Btn className="labelled" tip="Hear only this part" on={p.solo} onClick={() => ch({ solo: !p.solo || undefined })}>
                Solo
              </Btn>
            </div>
            <div className="line">
              <small>Left</small>
              <input type="range" aria-label="Stereo position" min={-1} max={1} step={0.1} value={p.pan} onChange={(e) => ch({ pan: Number(e.target.value) }, 'pan' + i)} />
              <small>Right</small>
              {i > 0 && (
                <Btn tip="Move up" onClick={() => S.edit((d) => void d.parts.splice(i - 1, 0, d.parts.splice(i, 1)[0]))}>
                  <ArrowUpToLine />
                </Btn>
              )}
            </div>
            <Tablature part={i} />
          </section>
        )
      })}
      <section>
        <Field label="Add an instrument">
          <select value="" onChange={(e) => S.edit((d) => E.addPart(d, INSTRUMENTS.find((q) => q.name === e.target.value)!))}>
            <option value="" disabled>
              Choose…
            </option>
            <InstrumentOptions />
          </select>
        </Field>
      </section>
    </>
  )
}

// ---------------------------------------------------------------- chords
function Diagram({ frets }: { frets: number[] }) {
  const n = frets.length
  return <svg viewBox={`-9 0 ${n * 10 + 25} 66`} width={n * 10 + 25} height="66" dangerouslySetInnerHTML={{ __html: fretDiagram({ frets }, 2, 13, 10) }} />
}
/** Says that the chord diagrams follow the tablature, when its strings are not tuned as usual */
function tunedOtherwise(s: Score) {
  const open = diagramStrings(s)
  if (open === FRETTED[s.settings.tuning].open) return
  return `The shapes follow the tuning of the tablature: ${stringNames(open).join(' ')}.`
}
function ChordEditor({ id }: { id: string }) {
  const score = useStore((s) => s.score)
  const f = findChord(score, id)
  if (!f) return null
  const st = score.settings
  const c = f.chord
  const shape = capoChord(c, st.capo)
  const strings = diagramStrings(score)
  const tuned = tunedOtherwise(score)
  const list = voicings(shape, strings, 9)
  const now = voicingFor(c, strings, st.capo)
  const put = (o: Partial<ChordSym>) => S.edit((d) => void Object.assign(findChord(d, id)!.chord, { voicing: undefined }, o))
  return (
    <>
      <section>
        <h3>
          {chordLabel(c)} <small>{barName(score, f.m).toLowerCase()}</small>
        </h3>
        <div className="line">
          <Btn className="labelled" onClick={S.startChord}>
            Rename
          </Btn>
          <Btn className="labelled" onClick={() => player.previewChord(score, f.part, c)}>
            <Volume2 /> Listen
          </Btn>
          <Btn tip="Remove the chord" onClick={S.remove}>
            <Trash2 />
          </Btn>
        </div>
        <Field label="Type" row>
          <select value={c.kind} onChange={(e) => put({ kind: e.target.value })}>
            {!QUALITIES.some((q) => q.kind === c.kind) && <option value={c.kind}>{c.kind}</option>}
            {QUALITIES.map((q) => (
              <option key={q.kind} value={q.kind}>
                {chordLabel({ ...c, kind: q.kind, bass: undefined })}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Bass note" row>
          <select
            value={c.bass ? c.bass.step + c.bass.alter : ''}
            onChange={(e) => {
              const v = e.target.value
              put({ bass: v ? { step: v[0] as Step, alter: Number(v.slice(1)) } : undefined })
            }}
          >
            <option value="">Root</option>
            {['C0', 'C1', 'D-1', 'D0', 'E-1', 'E0', 'F0', 'F1', 'G0', 'G1', 'A-1', 'A0', 'B-1', 'B0'].concat(c.bass && Math.abs(c.bass.alter) > 1 ? [c.bass.step + c.bass.alter] : []).map((v) => (
              <option key={v} value={v}>
                {v[0] + ({ '-1': '♭', '0': '', '1': '♯' }[v.slice(1)] ?? '')}
              </option>
            ))}
          </select>
        </Field>
      </section>
      <section>
        <h3>
          {st.tuning === 'guitar' ? 'Guitar' : 'Ukulele'} shapes{st.capo ? ` for ${chordLabel(shape)}, capo ${st.capo}` : ''}
        </h3>
        {tuned && <p className="tip">{tuned}</p>}
        <div className="shapes">
          {list.map((v) => (
            <button
              key={v.frets.join()}
              type="button"
              aria-pressed={now?.frets.join() === v.frets.join()}
              aria-label={v.frets.map((x) => (x < 0 ? 'x' : x)).join(' ')}
              onClick={() => {
                put({ voicing: v })
                player.previewChord(score, f.part, c, v.frets.flatMap((x, i) => (x < 0 ? [] : [strings[i] + x + st.capo])))
              }}
            >
              <Diagram frets={v.frets} />
            </button>
          ))}
        </div>
        <Btn
          className="labelled fill"
          disabled={!c.voicing}
          onClick={() =>
            S.edit((d) => {
              for (const p of d.parts) for (const m of p.measures) for (const x of m.chords) if (chordLabel(x) === chordLabel(c)) x.voicing = c.voicing && { frets: [...c.voicing.frets] }
            })
          }
        >
          Use this shape for every {chordLabel(c)}
        </Btn>
      </section>
    </>
  )
}
function ChordsPanel() {
  const score = useStore((s) => s.score)
  const st = score.settings
  const put = (o: Partial<ScoreSettings>) => S.edit((d) => void Object.assign(d.settings, o))
  const used = new Map<string, { c: ChordSym; n: number }>()
  for (const p of score.parts) for (const m of p.measures) for (const c of m.chords) {
    const k = chordLabel(c)
    used.set(k, { c: used.get(k)?.c ?? c, n: (used.get(k)?.n ?? 0) + 1 })
  }
  const key = keyAt(score, 0)
  const capo = [...Array(8).keys()].map((n) => ({ n, open: [...used.values()].filter((u) => ['C', 'D', 'E', 'G', 'A', 'Am', 'Dm', 'Em', 'C7', 'D7', 'E7', 'G7', 'A7', 'B7', 'Am7', 'Dm7', 'Em7'].includes(chordLabel(capoChord(u.c, n)).split('/')[0])).length }))
  const tuned = tunedOtherwise(score)
  const best = capo.reduce((a, b) => (b.open > a.open ? b : a))
  return (
    <>
      <section>
        <h3>Diagrams</h3>
        <Seg label="Diagrams" value={st.diagrams} items={[['none', 'Off'], ['top', 'At the top'], ['inline', 'At each chord']]} set={(diagrams) => put({ diagrams })} />
        <Field label="Instrument" row>
          <Seg label="Instrument" value={st.tuning} items={[['guitar', 'Guitar'], ['ukulele', 'Ukulele']]} set={(tuning) => put({ tuning })} />
        </Field>
        {tuned && <p className="tip">{tuned}</p>}
        <Field label="Capo" row>
          <select value={st.capo} onChange={(e) => put({ capo: Number(e.target.value) })}>
            <option value={0}>None</option>
            {[1, 2, 3, 4, 5, 6, 7].map((n) => (
              <option key={n} value={n}>
                Fret {n} (play in {keyName(transposition(-n, key.fifths).fifths, key.minor)})
              </option>
            ))}
          </select>
        </Field>
        {!tuned && used.size > 1 && best.n !== st.capo && best.open > (capo[st.capo]?.open ?? 0) && (
          <p className="tip">
            {best.n ? `Capo ${best.n}` : 'No capo'} gives {best.open} of {used.size} chords easy open shapes.{' '}
            <button type="button" className="link" onClick={() => put({ capo: best.n })}>
              Use it
            </button>
          </p>
        )}
      </section>
      <section>
        <h3>Sound of the chords</h3>
        <Seg label="Chord playback" value={st.chordPlayback} items={[['off', 'Off'], ['sustain', 'Held'], ['strum', 'Strummed']]} set={(chordPlayback) => put({ chordPlayback })} />
        <Field label="Sound" row>
          <select value={st.chordProgram} onChange={(e) => put({ chordProgram: Number(e.target.value) })}>
            {[[25, 'Steel guitar'], [24, 'Nylon guitar'], [27, 'Electric guitar'], [0, 'Piano'], [4, 'Electric piano'], [16, 'Organ'], [48, 'Strings']].map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </Field>
      </section>
      <section>
        <h3>In this song</h3>
        {used.size ? (
          <div className="shapes">
            {[...used].map(([k, { c, n }]) => {
              const v = voicingFor(c, diagramStrings(score), st.capo)
              return (
                <button key={k} type="button" title={`${n} times. Click to change the shape.`} onClick={() => S.set({ sel: { kind: 'chord', id: c.id }, panel: 'edit' })}>
                  <b>{chordLabel(capoChord(c, st.capo))}</b>
                  {v && <Diagram frets={v.frets} />}
                </button>
              )
            })}
          </div>
        ) : (
          <p className="tip">
            No chords yet. Select a note and press <kbd>K</kbd>, then type a name such as Am7 or D/F#.
          </p>
        )}
      </section>
      <QuickChords />
    </>
  )
}
/** The usual chords of the key, one click each. */
function QuickChords() {
  const s = useStore((x) => x)
  const [m] = S.selMeasures(s)
  const k = keyAt(s.score, m)
  const f = S.selEvent(s)
  const list = [0, -1, 1, 3, 2, 4].map((n) => {
    const major = n <= 1
    const names = ['F', 'C', 'G', 'D', 'A', 'E', 'B']
    const i = k.fifths + n + 1
    const acc = Math.floor(i / 7)
    return parseChord(names[((i % 7) + 7) % 7] + (acc > 0 ? '#'.repeat(acc) : 'b'.repeat(-acc)) + (major ? '' : 'm'))
  })
  return (
    <section>
      <h3>Chords in {keyName(k.fifths, k.minor)}</h3>
      <div className="line wrap">
        {list.map(
          (c) =>
            c && (
              <Btn
                key={chordLabel(c)}
                className="labelled"
                disabled={!f && !s.caret}
                onClick={() => {
                  const at = f?.pos ?? s.caret!
                  S.edit((d) => void E.putChord(d, at.part, at.m, at.tick, c))
                  player.previewChord(s.score, at.part, c)
                }}
              >
                {chordLabel(c)}
              </Btn>
            ),
        )}
      </div>
      <p className="tip">Adds the chord at the selected note.</p>
    </section>
  )
}

// ---------------------------------------------------------------- practice
function Heard() {
  const o = useStore((s) => s.original)
  const sound = useStore((s) => s.sound)
  if (!o?.mark) return null
  return (
    <section>
      <h3>
        <Disc3 /> Original recording
      </h3>
      <Seg label="What you hear" value={sound} items={[['score', 'Score'], ['both', 'Both'], ['recording', 'Recording']]} set={(v) => void S.setSound(v)} />
      <p className="tip">The key O switches between the two, also while it plays. Bars that you have added are played by the instruments.</p>
      <div className="line">
        <Btn className="labelled" disabled={o.storing} onClick={() => void S.dropOriginal()}>
          <Trash2 /> {o.storing ? 'Being stored…' : o.data.byteLength ? `Remove it (${size(o.data.byteLength)})` : 'Remove it'}
        </Btn>
      </div>
    </section>
  )
}
function PracticePanel() {
  const s = useStore((x) => x)
  const n = s.score.measures.length
  const first = barNumber(s.score, 0)
  const setLoop = (a: number, b: number) => S.practice({ loop: [Math.max(0, Math.min(a, b, n - 1)), Math.min(n - 1, Math.max(a, b))] })
  const sections = s.score.measures.flatMap((m, i) => (m.section ? [{ name: m.section, from: i }] : []))
  return (
    <>
      <Heard />
      <section>
        <h3>
          <Gauge /> Speed
        </h3>
        <Field label={`${Math.round(s.speed * 100)}% · ${Math.round(tempoAt(s.score, S.selMeasures(s)[0]) * s.speed)} beats per minute`}>
          <input type="range" min={0.25} max={1.5} step={0.05} value={s.speed} onChange={(e) => S.practice({ speed: Number(e.target.value) })} />
        </Field>
        <div className="line">
          {[0.5, 0.75, 1].map((v) => (
            <Btn key={v} className="labelled" on={s.speed === v} onClick={() => S.practice({ speed: v })}>
              {v * 100}%
            </Btn>
          ))}
        </div>
      </section>
      <section>
        <h3>Loop</h3>
        <Switch label="Repeat a passage" on={!!s.loop} set={toggleLoop} />
        {s.loop && (
          <Field label="Bars" row>
            <span className="line">
              <Num label="From bar" min={first} max={n - 1 + first} value={s.loop[0] + first} set={(v) => setLoop(v - first, Math.max(v - first, s.loop![1]))} />
              to
              <Num label="To bar" min={first} max={n - 1 + first} value={s.loop[1] + first} set={(v) => setLoop(Math.min(v - first, s.loop![0]), v - first)} />
            </span>
          </Field>
        )}
        {sections.length > 0 && (
          <div className="line wrap">
            {sections.map((x, i) => (
              <Btn key={x.from} className="labelled" onClick={() => setLoop(x.from, (sections[i + 1]?.from ?? n) - 1)}>
                {x.name}
              </Btn>
            ))}
          </div>
        )}
        <Field label="Get faster each round" row>
          <select value={s.trainer} disabled={!s.loop} onChange={(e) => S.practice({ trainer: Number(e.target.value) })}>
            <option value={0}>No</option>
            <option value={0.02}>by 2%</option>
            <option value={0.05}>by 5%</option>
            <option value={0.1}>by 10%</option>
          </select>
        </Field>
        {s.trainer > 0 && s.loop && <p className="tip">Starts at the speed above and stops rising at 100%.</p>}
      </section>
      <section>
        <h3>Clicks</h3>
        <Switch label="Metronome" on={s.metronome} set={(metronome) => S.practice({ metronome })} />
        <Field label="Count in" row>
          <Seg label="Count in" value={s.countIn} items={[[0, 'Off'], [1, '1 bar'], [2, '2 bars']]} set={(countIn) => S.practice({ countIn })} />
        </Field>
      </section>
      <section>
        <h3>Play along</h3>
        <p className="tip">Mute the part you want to play yourself.</p>
        {s.score.parts.map((p, i) => (
          <Switch key={p.id} label={p.name} on={!p.mute} set={(x) => S.edit((d) => void (d.parts[i].mute = !x || undefined))} />
        ))}
        <Switch label="Chords" on={s.score.settings.chordPlayback !== 'off'} set={(x) => S.edit((d) => void (d.settings.chordPlayback = x ? 'strum' : 'off'))} />
      </section>
    </>
  )
}
