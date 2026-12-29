import { beforeEach, expect, it, vi } from 'vitest'
import { newScore } from '../src/model/score'
import { HELP, onKey } from '../src/ui/shortcuts'
import * as S from '../src/ui/store'

vi.mock('../src/ui/library')
vi.mock('../src/audio/player', () => ({ player: { setScore() {}, setOptions() {}, setSound() {}, pause() {}, seek() {}, preview() {} } }))

const press = (key: string, more: KeyboardEventInit = {}) => {
  const e = new KeyboardEvent('keydown', { key, cancelable: true, ...more })
  Object.defineProperty(e, 'target', { value: document.body })
  onKey(e)
  return e.defaultPrevented
}
beforeEach(() => S.openScore(newScore({ measures: 2 })))

it('no key stands twice in the table', () => {
  const keys = HELP.flatMap((x) => x.lines.flatMap((l) => Object.keys(l.press)))
  expect(keys.filter((k, i) => keys.indexOf(k) !== i)).toEqual([])
})
it('Shift has its own meaning, or none', () => {
  S.set({ write: false, metronome: false })
  press('M', { shiftKey: true })
  expect(S.get().metronome).toBe(true)
  press('N')
  expect(S.get().write).toBe(true)
  press('L', { shiftKey: true })
  expect(S.get().panel).toBe('lyrics')
})
it('Alt with a digit goes by the place of the key, and other keys stay with the browser', () => {
  S.set({ write: true, caret: { part: 0, staff: 0, voice: 0, m: 0, tick: 0 } })
  expect(press('£', { altKey: true, code: 'Digit3' })).toBe(true)
  expect(press('3', { altKey: true, code: 'Numpad3' })).toBe(false)
  expect(press('t', { ctrlKey: true })).toBe(false)
  expect(press('Escape')).toBe(false)
  expect(S.get().write).toBe(false)
})
