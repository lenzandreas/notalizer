/** Chords panel, and the editor for one chord symbol. */
import { Trash2, Volume2 } from 'lucide-react'
import { player } from '../../audio/player'
import { capoChord, chordLabel, parseChord, QUALITIES, voicingFor, voicings } from '../../model/chords'
import * as E from '../../model/edit'
import { keyName, transposition } from '../../model/pitch'
import { barName, findChord, keyAt } from '../../model/score'
import { diagramStrings, FRETTED, stringNames } from '../../model/tab'
import type { ChordSym, Score, ScoreSettings, Step } from '../../model/types'
import { fretDiagram } from '../../render/fretdiagram'
import { Btn, Field, Seg } from '../bits'
import * as S from '../store'
import { useStore } from '../store'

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
export function ChordEditor({ id }: { id: string }) {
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
export function ChordsPanel() {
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
