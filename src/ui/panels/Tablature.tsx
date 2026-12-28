/** Tablature of a part, its strings and their tuning. */
import { useMemo, useState } from 'react'
import { pitchLabel, spellMidi } from '../../model/pitch'
import { FRETTED, openOf, stringNames, tabOf, TUNED, tuningName } from '../../model/tab'
import type { Fretted } from '../../model/types'
import { Field, Seg } from '../bits'
import * as S from '../store'
import { useStore } from '../store'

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
export function Tablature({ part }: { part: number }) {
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
