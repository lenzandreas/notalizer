import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import * as E from '../src/model/edit'
import { instrument, newScore } from '../src/model/score'
import * as library from '../src/ui/library'
import * as S from '../src/ui/store'
import { reopened } from '../src/ui/store/state'

vi.mock('../src/ui/library')
vi.mock('../src/audio/player', () => ({ player: { setScore() {}, setOptions() {}, setSound() {}, pause() {}, seek() {} } }))

beforeEach(async () => {
  vi.useFakeTimers()
  await S.openScore(newScore({ measures: 2, instruments: ['Voice', 'Flute', 'Piano'].map(instrument) }))
})
afterEach(() => void vi.useRealTimers())

it('the caret and the part on show follow their part, or go with it', () => {
  S.selectMeasure(2, 1, 1)
  S.set({ viewPart: 2 })
  S.edit((d) => void E.removePart(d, 0))
  expect(S.get()).toMatchObject({ caret: { part: 1, staff: 1, m: 1 }, viewPart: 1 })
  S.undo()
  expect(S.get()).toMatchObject({ caret: { part: 2 }, viewPart: 2 })
  S.edit((d) => void E.removePart(d, 2))
  expect([S.get().caret, S.get().viewPart]).toEqual([undefined, null])
  S.edit((d) => E.addPart(d, instrument('Flute')))
  S.selectMeasure(2, 0, 0)
  S.undo()
  expect(S.get().caret).toBeUndefined()
})
it('tries again when a score could not be saved', async () => {
  const save = vi.mocked(library.saveEntry)
  save.mockReset().mockRejectedValue(new Error('full'))
  S.edit((d) => void (d.title = 'New'))
  await vi.advanceTimersByTimeAsync(25000)
  const tried = save.mock.calls.length
  expect(tried).toBeGreaterThan(1)
  save.mockResolvedValue('id')
  await vi.advanceTimersByTimeAsync(60000)
  expect(save.mock.calls.length).toBe(tried + 1)
  expect(save.mock.lastCall![0].title).toBe('New')
})
it('steps through the beats of the metre with chord names', () => {
  const steps = (meter: { beats: number; unit: number }, pickup?: number) => {
    S.edit((d) => {
      d.measures[0].meter = meter
      d.measures[0].length = pickup
    })
    S.set({ entry: { kind: 'chord', part: 0, m: 0, tick: 0 } })
    const at = () => ((e) => (e?.kind === 'chord' ? `${e.m}:${e.tick / 5040}` : '-'))(S.get().entry)
    const go = (dir: 1 | -1) => [0, 0, 0, 0].map(() => (S.chordStep(dir, 'beat'), at()))
    return [go(1), go(-1)]
  }
  expect(steps({ beats: 6, unit: 8 })).toEqual([['0:3', '1:0', '1:3', '-'], ['-', '-', '-', '-']])
  // an upbeat of three eighths
  expect(steps({ beats: 4, unit: 4 }, 3 * 5040)).toEqual([['0:1', '1:0', '1:2', '1:4'], ['1:2', '1:0', '0:1', '0:0']])
  expect(steps({ beats: 2, unit: 2 })[0]).toEqual(['0:2', '0:4', '0:6', '1:0'])
})
it('loads the page again only once to get several threads', async () => {
  const reload = vi.fn()
  vi.stubGlobal('crossOriginIsolated', false)
  vi.stubGlobal('navigator', { serviceWorker: { controller: {} } })
  vi.stubGlobal('location', { reload })
  sessionStorage.clear()
  S.isolate('song')
  await vi.advanceTimersByTimeAsync(0)
  expect(reload).toHaveBeenCalledTimes(1)
  // the page opens the dialog again, in a browser that does not know the header
  expect(reopened()).toBe('song')
  S.isolate('song')
  await vi.advanceTimersByTimeAsync(0)
  expect(reload).toHaveBeenCalledTimes(1)
  vi.unstubAllGlobals()
})
