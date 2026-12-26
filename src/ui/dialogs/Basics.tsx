import { AudioLines, FilePlus2, FolderOpen, Mic, Trash2, Undo2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { FORMATS, SCORE_TYPES, type Format } from '../../io/files'
import { amazingGrace } from '../../model/demos'
import { PPQ } from '../../model/types'
import * as E from '../../model/edit'
import { keyName } from '../../model/pitch'
import { barName, INSTRUMENTS, keyAt, meterAt, newScore } from '../../model/score'
import { transposition } from '../../model/pitch'
import { exportAs, openAny, print } from '../actions'
import { Btn, Field, Modal, Num, Seg } from '../bits'
import { listEntries, saveEntry, type Entry } from '../library'
import { InstrumentOptions, KeySelect, MeterSelect } from '../Panel'
import { HELP } from '../shortcuts'
import * as S from '../store'
import { useStore } from '../store'

export const close = () => S.set({ dialog: null, songFile: undefined, songLink: undefined })

export function pickFile(accept: string, done: (f: File) => void) {
  const i = document.createElement('input')
  i.type = 'file'
  i.accept = accept
  i.onchange = () => i.files?.[0] && done(i.files[0])
  i.click()
}
const ago = (t: number) => {
  const d = (Date.now() - t) / 1000
  const f = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })
  return d < 3600 ? f.format(-Math.round(d / 60), 'minute') : d < 86400 ? f.format(-Math.round(d / 3600), 'hour') : d < 86400 * 30 ? f.format(-Math.round(d / 86400), 'day') : new Date(t).toLocaleDateString()
}
export function StartDialog() {
  const [list, setList] = useState<Entry[]>()
  const [gone, setGone] = useState<Entry>()
  const [find, setFind] = useState('')
  const current = useStore((s) => s.id)
  const install = useStore((s) => s.install)
  useEffect(() => {
    void S.flush().then(listEntries).then(setList, () => setList([]))
  }, [])
  const shown = list?.filter((e) => (e.title || 'Untitled').toLowerCase().includes(find.toLowerCase()))
  return (
    <Modal title="Scores" close={close} wide>
      <div className="starts">
        <button type="button" onClick={() => S.set({ dialog: 'new' })}>
          <FilePlus2 />
          <b>New lead sheet</b>
          <span>Start with empty bars</span>
        </button>
        <button type="button" onClick={() => S.set({ dialog: 'song' })}>
          <AudioLines />
          <b>From a song</b>
          <span>YouTube link or audio file</span>
        </button>
        <button type="button" onClick={() => S.set({ dialog: 'hum' })}>
          <Mic />
          <b>Sing or hum</b>
          <span>Your melody, written down</span>
        </button>
        <button type="button" onClick={() => pickFile(SCORE_TYPES, (f) => void openAny(f))}>
          <FolderOpen />
          <b>Open a file</b>
          <span>PDF, MusicXML, MIDI, MuseScore, Guitar Pro</span>
        </button>
      </div>
      {install && (
        <p className="tip">
          <button type="button" className="link" onClick={install}>
            Install Notalizer
          </button>{' '}
          to share YouTube links and recordings with it from other apps.
        </p>
      )}
      <div className="listhead">
        <h3>In this browser</h3>
        {list && list.length > 6 && <input type="search" placeholder="Find" aria-label="Find a score" value={find} onChange={(e) => setFind(e.target.value)} />}
      </div>
      <ul className="library">
        {shown?.map((e) => (
          <li key={e.id}>
            <button type="button" onClick={() => void S.openEntry(e.id)}>
              <b>{e.title || 'Untitled'}</b>
              <span>
                {e.score.composer && e.score.composer + ' · '}
                {e.score.measures.length} bars · {e.id === current ? 'open now' : ago(e.updated)}
              </span>
            </button>
            <Btn
              tip={`Delete ${e.title || 'Untitled'}`}
              onClick={async () => {
                await S.removeEntry(e.id)
                setGone(e)
                setList(await listEntries())
                if (e.id === current) await S.openScore(newScore(), undefined, false).then(() => S.set({ dialog: 'start' }))
              }}
            >
              <Trash2 />
            </Btn>
          </li>
        ))}
        {gone && (
          <li className="gone">
            Deleted “{gone.title || 'Untitled'}”.
            <Btn
              className="labelled"
              onClick={async () => {
                await saveEntry(gone)
                setGone(undefined)
                setList(await listEntries())
              }}
            >
              <Undo2 /> Bring back
            </Btn>
          </li>
        )}
        {list && !list.length && !gone && (
          <li className="none">
            Nothing here yet.{' '}
            <button type="button" className="link" onClick={() => void S.openScore(amazingGrace())}>
              Open an example, “Amazing Grace”
            </button>
          </li>
        )}
      </ul>
      {!!list?.length && (
        <p className="tip">
          Scores stay on this device and are saved as you work. Export a file to keep a copy elsewhere.{' '}
          <button type="button" className="link" onClick={() => void S.openScore(amazingGrace())}>
            Open the example
          </button>
        </p>
      )}
    </Modal>
  )
}

export function NewDialog() {
  const [title, setTitle] = useState('')
  const [composer, setComposer] = useState('')
  const [inst, setInst] = useState('Voice')
  const [key, setKey] = useState<{ fifths: number; minor: boolean }>({ fifths: 0, minor: false })
  const [meter, setMeter] = useState({ beats: 4, unit: 4 })
  const [tempo, setTempo] = useState(100)
  const [bars, setBars] = useState(16)
  const [pickup, setPickup] = useState(0)
  const create = () => {
    const s = newScore({ title, composer, meter, fifths: key.fifths, minor: key.minor, tempo, measures: bars + (pickup ? 1 : 0), pickup: pickup || undefined, instruments: [INSTRUMENTS.find((i) => i.name === inst)!] })
    void S.openScore(s).then(() => S.setWrite(true))
  }
  return (
    <Modal
      title="New lead sheet"
      close={close}
      foot={
        <Btn className="primary" onClick={create}>
          Create
        </Btn>
      }
    >
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault()
          create()
        }}
      >
        <Field label="Title">
          <input autoFocus value={title} placeholder="Untitled" onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <Field label="Composer">
          <input value={composer} onChange={(e) => setComposer(e.target.value)} />
        </Field>
        <Field label="Instrument">
          <select value={inst} onChange={(e) => setInst(e.target.value)}>
            <InstrumentOptions />
          </select>
        </Field>
        <Field label="Key">
          <KeySelect value={key} set={(k) => k && setKey(k)} />
        </Field>
        <Field label="Time">
          <MeterSelect value={`${meter.beats}/${meter.unit}`} set={(m) => m && (setMeter(m), setPickup(0))} />
        </Field>
        <Field label="Tempo">
          <Num label="Tempo" min={20} max={300} value={tempo} set={setTempo} />
        </Field>
        <Field label="Bars">
          <Num label="Bars" min={1} max={500} value={bars} set={setBars} />
        </Field>
        <Field label="Pickup">
          <select value={pickup} onChange={(e) => setPickup(Number(e.target.value))}>
            <option value={0}>None</option>
            {Array.from({ length: meter.beats - 1 }, (_, i) => i + 1).map((n) => (
              <option key={n} value={(n * PPQ * 4) / meter.unit}>
                {n} beat{n > 1 ? 's' : ''}
              </option>
            ))}
          </select>
        </Field>
        <button type="submit" hidden />
      </form>
    </Modal>
  )
}

export function ExportDialog() {
  const score = useStore((s) => s.score)
  const viewPart = useStore((s) => s.viewPart)
  const [part, setPart] = useState(viewPart ?? -1)
  const go = (f: Format) => void exportAs(f, part >= 0 && FORMATS.find((x) => x.id === f)!.parts ? [part] : undefined)
  return (
    <Modal title="Export" close={close}>
      {score.parts.length > 1 && (
        <Field label="Pages show">
          <select value={part} onChange={(e) => setPart(Number(e.target.value))}>
            <option value={-1}>All parts</option>
            {score.parts.map((p, i) => (
              <option key={p.id} value={i}>
                Only {p.name}
              </option>
            ))}
          </select>
        </Field>
      )}
      <ul className="formats">
        {FORMATS.map((f) => (
          <li key={f.id}>
            <button type="button" onClick={() => go(f.id)}>
              <b>{f.name}</b>
              <span>{f.about}</span>
            </button>
          </li>
        ))}
        <li>
          <button type="button" onClick={() => void print()}>
            <b>Print</b>
            <span>Straight to a printer.</span>
          </button>
        </li>
      </ul>
    </Modal>
  )
}

export function HelpDialog() {
  return (
    <Modal title="Keyboard shortcuts" close={close} wide>
      <div className="help">
        {HELP.map(([name, rows]) => (
          <section key={name}>
            <h3>{name}</h3>
            <dl>
              {rows.map(([k, t]) => (
                <div key={k}>
                  <dt>
                    <kbd>{k}</kbd>
                  </dt>
                  <dd>{t}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
      <p className="tip">
        Notalizer runs entirely in your browser; scores and recordings are not uploaded. It builds on Verovio (engraving), Basic Pitch by Spotify (note detection), SpessaSynth and the FluidR3 sounds. <a href="./credits.txt" target="_blank">Licences</a>
      </p>
    </Modal>
  )
}

export function LyricsDialog() {
  const [text, setText] = useState('')
  const [verse, setVerse] = useState(0)
  const start = S.selEvent()
  const apply = () => {
    let left = 0
    S.edit((d) => {
      const ev = start?.ev.id ?? d.parts[0].measures.flatMap((m) => m.staves[0][0]).find((e) => e.notes.length)?.id
      if (ev) left = E.pasteLyrics(d, ev, verse, text)
    })
    close()
    if (left) S.toast(`${left} syllables did not fit on the remaining notes.`)
  }
  return (
    <Modal
      title="Paste lyrics"
      close={close}
      foot={
        <Btn className="primary" disabled={!text.trim()} onClick={apply}>
          Place under the notes
        </Btn>
      }
    >
      <Field label={start ? 'Words, from the selected note on' : 'Words, from the first note on'}>
        <textarea autoFocus rows={8} value={text} placeholder={'A-ma-zing _ _ grace, how sweet the sound'} onChange={(e) => setText(e.target.value)} />
      </Field>
      <p className="tip">Split words with hyphens. An underscore holds the syllable for one more note.</p>
      <Field label="Verse" row>
        <Num label="Verse" min={1} max={8} value={verse + 1} set={(v) => setVerse(v - 1)} />
      </Field>
    </Modal>
  )
}

export function TransposeDialog() {
  const s = useStore((x) => x)
  const key = keyAt(s.score, 0)
  const ranged = s.sel.kind === 'ev' && s.sel.a !== s.sel.b
  const [semis, setSemis] = useState(0)
  const [all, setAll] = useState(!ranged)
  const [a, b] = S.selMeasures(s)
  const name = (n: number) => keyName(transposition(n, key.fifths).fifths, key.minor)
  const beat = (PPQ * 4) / meterAt(s.score, 0).unit
  return (
    <Modal
      title="Transpose and shift"
      close={close}
      foot={
        <Btn
          className="primary"
          disabled={!semis}
          onClick={() => {
            S.edit((d) => E.transposeScore(d, semis, all ? undefined : { from: a, to: b, parts: s.sel.kind === 'ev' ? [S.selEvent(s)!.pos.part] : undefined }))
            close()
          }}
        >
          Transpose
        </Btn>
      }
    >
      {ranged && (
        <Seg label="What to transpose" value={all ? 'all' : 'sel'} items={[['all', 'Whole score'], ['sel', barName(s.score, a, b)]]} set={(v) => setAll(v === 'all')} />
      )}
      <Field label="To">
        <select value={semis} onChange={(e) => setSemis(Number(e.target.value))}>
          {Array.from({ length: 25 }, (_, i) => 12 - i).map((n) => (
            <option key={n} value={n}>
              {all ? name(n) : ''} {n === 0 ? '(now)' : Math.abs(n) === 12 ? `(octave ${n > 0 ? 'up' : 'down'})` : `(${Math.abs(n)} semitone${Math.abs(n) > 1 ? 's' : ''} ${n > 0 ? 'up' : 'down'})`}
            </option>
          ))}
        </select>
      </Field>
      <h3>Rhythm of the whole score</h3>
      <p className="tip">For a transcription or import whose bar lines or note values are off.</p>
      <div className="line wrap">
        <Btn className="labelled" onClick={() => S.edit((d) => E.shiftMusic(d, -beat))}>
          One beat earlier
        </Btn>
        <Btn className="labelled" onClick={() => S.edit((d) => E.shiftMusic(d, beat))}>
          One beat later
        </Btn>
        <Btn className="labelled" onClick={() => S.edit((d) => E.scaleDurations(d, 2))}>
          Double note values
        </Btn>
        <Btn className="labelled" onClick={() => S.edit((d) => E.scaleDurations(d, 0.5))}>
          Halve note values
        </Btn>
      </div>
    </Modal>
  )
}
