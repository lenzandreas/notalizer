/** Copying notes of one voice, or whole bars. */
import { clearBars, copyBars, pasteBars, type Block } from '../../model/blocks'
import * as E from '../../model/edit'
import { findEvent, neighbour } from '../../model/score'
import { edit } from './history'
import { rowOf, selBars, selEvent, selIds } from './selection'
import { set, state, toast } from './state'

let clip: { notes: E.Clip } | { bars: Block } | undefined
export function copy(cut = false) {
  if (state.sel.kind === 'chord') return
  const bars = selBars()
  if (bars) {
    clip = { bars: copyBars(state.score, bars) }
    const staves = bars.bottom - bars.top + 1
    toast(`${cut ? 'Cut' : 'Copied'} ${bars.to > bars.from ? `${bars.to - bars.from + 1} bars` : 'one bar'}${staves > 1 ? ` of ${staves} staves` : ''}`)
    if (cut) edit((d) => clearBars(d, bars, true))
    return
  }
  const ids = selIds()
  const notes = E.copyEvents(state.score, ids)
  if (!notes) return toast('Select a note or a bar first.')
  clip = { notes }
  toast(`${cut ? 'Cut' : 'Copied'} ${ids.length === 1 ? 'one item' : ids.length + ' items'}`)
  if (cut) edit((d) => E.clearEvents(d, ids))
}
function putBars(m: number, row: number, block: Block) {
  let r: ReturnType<typeof pasteBars> | undefined
  edit((d) => void (r = pasteBars(d, m, row, block)))
  if (!r) return
  const { from, to, top, bottom } = r.bars
  set({ sel: { kind: 'bars', a: { m: from, row: top }, b: { m: to, row: bottom } } })
  if (r.left) toast(`${r.left === 1 ? 'One staff was' : `${r.left} staves were`} left out, because there are no more staves below.`)
}
export function paste() {
  if (!clip) return toast('Nothing to paste yet. Copy some notes first.')
  const f = selEvent()
  if (!f) return toast('Select where to paste.')
  // bars go where bars are, but a single voice can also begin within one
  const line = 'notes' in clip ? clip.notes : f.pos.tick ? clip.bars.line : undefined
  if (!line) return 'bars' in clip && putBars(f.pos.m, rowOf(f.pos), clip.bars)
  let r: [string, string] | undefined
  edit((d) => {
    r = E.pasteClip(d, f.ev.id, line)
  })
  if (r) set({ sel: { kind: 'ev', a: r[0], b: r[1] } })
}
/** Repeats the selection right after itself. */
export function duplicate() {
  const bars = selBars()
  if (bars) return putBars(bars.to + 1, bars.top, copyBars(state.score, bars))
  const ids = selIds()
  if (!ids.length) return
  const c = E.copyEvents(state.score, ids)
  const last = findEvent(state.score, ids[ids.length - 1])
  if (!c || !last) return
  let r: [string, string] | undefined
  edit((d) => {
    let n = neighbour(d, last.pos, 1)
    if (!n) {
      E.appendMeasures(d, 1)
      n = neighbour(d, last.pos, 1)
    }
    if (n) r = E.pasteClip(d, n.ev.id, c)
  })
  if (r) set({ sel: { kind: 'ev', a: r[0], b: r[1] } })
}
