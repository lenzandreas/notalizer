import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import * as E from '../src/model/edit'
import { instrument, newScore } from '../src/model/score'
import * as library from '../src/ui/library'
import * as S from '../src/ui/store'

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
  S.edit((d) => void d.parts.splice(0, 1))
  expect(S.get()).toMatchObject({ caret: { part: 1, staff: 1, m: 1 }, viewPart: 1 })
  S.undo()
  expect(S.get()).toMatchObject({ caret: { part: 2 }, viewPart: 2 })
  S.edit((d) => void d.parts.splice(2, 1))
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
