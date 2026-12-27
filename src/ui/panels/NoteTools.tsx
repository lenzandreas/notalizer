/** What the Edit panel offers for the selected note. */
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Plus, Trash2 } from 'lucide-react'
import { useMemo } from 'react'
import * as E from '../../model/edit'
import { shiftWords, versesOf } from '../../model/lyrics'
import { DRUMS, midiOf, pitchLabel } from '../../model/pitch'
import { landings, placesOf, stringNames, tabOf } from '../../model/tab'
import type { Ev, Loc, Note, Play } from '../../model/types'
import { Btn, Switch } from '../bits'
import * as S from '../store'
import { useStore } from '../store'

/** The syllables of the selected note, to move them and those after them */
export function Words({ id, pos }: { id: string; pos: Loc }) {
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
export function Graces({ ev, chosen }: { ev: Ev; chosen?: string }) {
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
export function Strings({ notes, part }: { notes: Note[]; part: number }) {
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
export function Playing({ notes, part }: { notes: Note[]; part: number }) {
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
export function DrumPads() {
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
