/** Leads from one marked bar to the next. */
import { Check, ChevronLeft, ChevronRight, X } from 'lucide-react'
import { barNumber } from '../../model/score'
import * as S from '../store'
import { useStore } from '../store'
import { Btn } from '../bits'

export function Review() {
  const s = useStore((x) => x)
  const list = S.marked(s.score)
  if (!list.length) return null
  const m = S.hasSel(s) ? S.selMeasures(s)[0] : -1
  const at = list.indexOf(m)
  return (
    <div className="review" role="region" aria-label="Marked bars">
      <p>
        {at < 0 ? (
          list.length === 1 ? 'One bar to check' : `${list.length} bars to check`
        ) : (
          <>
            <b>Bar {barNumber(s.score, m)}</b>
            {s.score.measures[m].check === 'rhythm' && <span className="why">The note values did not add up here</span>}
            <span>
              {at + 1} of {list.length}
            </span>
          </>
        )}
      </p>
      <Btn tip="Marked bar before" onClick={() => S.nextMarked(-1)}>
        <ChevronLeft />
      </Btn>
      <Btn tip="Next marked bar" keys="V" onClick={() => S.nextMarked()}>
        <ChevronRight />
      </Btn>
      <Btn className="labelled" tip="Take the mark away and go to the next bar" keys="Shift+V" disabled={at < 0} onClick={() => S.settle(m)}>
        <Check />
        Looks right
      </Btn>
      <Btn
        tip="Take all marks away"
        onClick={() => {
          S.edit((d) => d.measures.forEach((q) => void delete q.check))
          S.toast('The marks are gone. Undo brings them back.')
        }}
      >
        <X />
      </Btn>
    </div>
  )
}
