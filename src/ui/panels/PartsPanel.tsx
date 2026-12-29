/** Parts panel: instruments, volume, tablature. */
import { ArrowUpToLine, Trash2, Volume2, VolumeX, Eye } from 'lucide-react'
import * as E from '../../model/edit'
import { INSTRUMENTS } from '../../model/score'
import { Btn, Field } from '../bits'
import * as S from '../store'
import { useStore } from '../store'
import { InstrumentOptions } from './choices'
import { Tablature } from './Tablature'

export function PartsPanel() {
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
              <Btn tip="Remove this part" disabled={parts.length < 2} onClick={() => S.edit((d) => E.removePart(d, i), { sel: { kind: 'none' } })}>
                <Trash2 />
              </Btn>
            </div>
            <select aria-label="Instrument" value={inst?.name ?? ''} onChange={(e) => S.edit((d) => E.changeInstrument(d, i, INSTRUMENTS.find((q) => q.name === e.target.value)!))}>
              {!inst && <option value="">Imported sound</option>}
              <InstrumentOptions />
            </select>
            <div className="line">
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
