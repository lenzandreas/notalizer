/** Practice panel: speed, loop, sounds, the original recording. */
import { Disc3, Trash2, Gauge } from 'lucide-react'
import { barNumber, tempoAt } from '../../model/score'
import { Btn, Field, Num, Seg, size, Switch } from '../bits'
import * as S from '../store'
import { useStore } from '../store'
import { toggleLoop } from '../shortcuts'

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
export function PracticePanel() {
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
