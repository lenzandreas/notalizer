/** Bars that are marked to be looked at again. */
import { staffList } from '../../model/score'
import type { Score } from '../../model/types'
import { edit } from './history'
import { hasSel, rowsShown, seekTo, selectMeasure, selEvent, selMeasures } from './selection'
import { state, toast } from './state'

export const marked = (s: Score) => s.measures.flatMap((m, i) => (m.check ? [i] : []))
export function goTo(m: number) {
  const f = selEvent()
  const { part, staff } = f?.pos ?? staffList(state.score)[rowsShown()[0]]
  selectMeasure(part, staff, m)
  if (!state.playing) seekTo(m, 0)
}
/** Selects the next marked bar, beginning again at the first one. */
export function nextMarked(dir: 1 | -1 = 1) {
  const list = marked(state.score)
  if (!list.length) return toast('No bar is marked. Mark one in the Edit panel.')
  const now = hasSel() ? selMeasures()[0] : dir > 0 ? -1 : Infinity
  goTo(dir > 0 ? (list.find((m) => m > now) ?? list[0]) : (list.findLast((m) => m < now) ?? list[list.length - 1]))
}
/** Takes the mark off the bar and goes on to the next one. */
export function settle(m = selMeasures()[0]) {
  if (!state.score.measures[m].check) return nextMarked()
  edit((d) => void delete d.measures[m].check)
  if (marked(state.score).length) nextMarked()
  else toast('All marked bars are done.')
}
