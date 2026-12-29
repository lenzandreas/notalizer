/** Chooses what writing does with the notes that are there, and says how it works. */
import { InsertIcon, NoteIcon, RepitchIcon } from '../icons'
import * as S from '../store'
import { useStore } from '../store'
import { Btn } from '../bits'

export function Guide() {
  const insert = useStore((s) => s.insert)
  const repitch = useStore((s) => s.repitch)
  return (
    <div className="guide" role="group" aria-label="Writing notes">
      <div className="ways">
        <Btn className="labelled" tip="New notes replace what is there" aria-label="Replace" on={!insert && !repitch} onClick={() => (repitch ? S.setRepitch(false) : S.setInsert(false))}>
          <NoteIcon base={4} /> Replace
        </Btn>
        <Btn className="labelled" tip="New notes push the later ones back" keys="U" aria-label="Insert" on={insert} onClick={() => S.setInsert(true)}>
          <InsertIcon /> Insert
        </Btn>
        <Btn className="labelled" tip="New pitches, same rhythm" keys="Q" aria-label="Pitch only" on={repitch} onClick={() => S.setRepitch(true)}>
          <RepitchIcon /> Pitch only
        </Btn>
      </div>
      <p role="status">
        <span className="keys">
          Click {repitch ? 'the notes' : 'the staff'} or type <kbd>A</kbd>–<kbd>G</kbd>
          {!repitch && <>, <kbd>R</kbd> for a rest</>}. {repitch ? 'The rhythm stays.' : insert ? 'Later notes move back.' : 'Pale notes are replaced.'}
        </span>
        <span className="touch">Tap, or hold and slide to the right pitch.</span>
      </p>
      <Btn className="labelled" tip="Stop writing" keys="Escape" onClick={() => S.setWrite(false)}>
        Done
      </Btn>
    </div>
  )
}
