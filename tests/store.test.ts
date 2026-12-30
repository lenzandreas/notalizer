import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import * as E from '../src/model/edit'
import { instrument, newScore } from '../src/model/score'
import { openText } from '../src/model/song-text'
import { tinyScore } from '../src/model/tiny'
import * as library from '../src/ui/library'
import * as S from '../src/ui/store'

vi.mock('../src/ui/library')
vi.mock('../src/audio/player', () => ({ player: { setScore() {}, setOptions() {}, setSound() {}, pause() {}, seek() {}, preview() {} } }))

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
it('inserts notes and closes the gap again', async () => {
  await S.openScore(tinyScore({ title: '', voices: ['C4:4 D4:4 E4:4 F4:4 | R'] }))
  const notes = () => S.get().score.parts[0].measures.flatMap((m) => m.staves[0][0].map((e) => e.notes[0]?.step ?? '-')).join('')
  S.setCaret({ part: 0, staff: 0, voice: 0, m: 0, tick: 10080 })
  S.setWrite(true)
  S.setInsert(true)
  S.typeLetter('B', false)
  S.typeLetter('A', false)
  expect(notes().slice(0, 6)).toBe('CBADEF')
  S.backspace()
  expect(notes().slice(0, 5)).toBe('CBDEF')
  S.setWrite(false)
  S.setWrite(true)
  S.typeLetter('G', false)
  expect(notes().slice(0, 5)).toBe('CBGEF')
  S.setWrite(false)
})
it('tells before writing which notes will be replaced', async () => {
  await S.openScore(tinyScore({ title: '', voices: ['C4:4 D4:4 E4:4 F4:4 | { G4:8 A4:8 B4:8 } C5:2.'], lyrics: ['how sweet the sound'] }))
  const before = S.get().score
  const evs = () => S.get().score.parts[0].measures.flatMap((m) => m.staves[0][0])
  const names = new Map(evs().map((e) => [e.id, e.notes[0].step]))
  const lost = (tick: number, m = 0, pitches = [{ step: 'C' as const, alter: 0, octave: 5 }]) =>
    S.replacedAt({ part: 0, staff: 0, voice: 0, m, tick }, pitches).map((x) => names.get(x.id) + (x.words ? '!' : '')).join(' ')
  S.setWrite(true)
  S.setDur(4)
  // the words stay with a note in the same place
  expect(lost(10080)).toBe('D')
  expect(lost(10080, 0, [])).toBe('D!')
  S.setDur(2)
  expect(lost(10080)).toBe('D E!')
  // over the barline a triplet goes as a whole
  expect(lost(30240)).toBe('F G! A! B!')
  // what is said is what happens
  S.writeNotes({ part: 0, staff: 0, voice: 0, m: 0, tick: 30240 }, [{ step: 'C', alter: 0, octave: 5 }])
  expect(evs().flatMap((e) => names.get(e.id) ?? []).join('')).toBe('CDEC')
  S.undo()
  S.setInsert(true)
  expect(lost(10080)).toBe('')
  S.setRepitch(true)
  expect(lost(10080)).toBe('D')
  expect(S.get().score).toBe(before)
  S.setWrite(false)
})
it('pushes words back while typing and pastes several at once', async () => {
  await S.openScore(tinyScore({ title: '', voices: ['C4:4 D4:4 E4:4 F4:4 | C4:4 D4:4 E4:4 F4:4'], lyrics: ['how sweet the sound'] }))
  const evs = () => S.get().score.parts[0].measures.flatMap((m) => m.staves[0][0])
  const words = () => evs().map((e) => e.lyrics?.[0]?.text ?? '_').join(' ')
  S.select(evs()[1].id)
  S.startLyrics()
  S.setInsert(true)
  // looking at a word does not push it
  S.commitEntry('sweet')
  expect(words()).toBe('how sweet the sound _ _ _ _')
  S.commitEntry('ve-')
  S.lyricStep(1)
  S.commitEntry('ry')
  expect(words()).toBe('how ve ry sweet the sound _ _')
  expect(evs().slice(1, 4).map((e) => e.lyrics![0]!.syl)).toEqual(['begin', 'end', 'single'])
  S.lyricStep(1)
  S.pasteWords('oh so')
  expect(words()).toBe('how ve ry oh so sweet the sound')
  expect(S.get().entry).toMatchObject({ ev: evs()[5].id, verse: 0 })
  // a word that is deleted takes the later ones along, a sign does not
  S.setInsert(false)
  S.commitEntry('_')
  expect(words()).toBe('how ve ry oh so _ the sound')
  S.select(evs()[3].id)
  S.startLyrics()
  S.commitEntry('')
  expect(words()).toBe('how ve ry so _ the sound _')
  expect(openText(S.get().score, { part: 0, staff: 0, voice: 0 }).text).toBe('how ve-ry so _ the sound')
})

it('leaves behind what is not saved yet, also while it is being saved', async () => {
  const left = vi.mocked(library.leaveBehind)
  await S.flush()
  left.mockClear()
  S.leave()
  expect(left).not.toHaveBeenCalled()
  S.edit((d) => void (d.title = 'New'))
  S.leave()
  expect(left).toHaveBeenLastCalledWith(expect.objectContaining({ id: S.get().id, title: 'New' }))
  // that has begun to save it, but not finished
  S.leave()
  expect(left).toHaveBeenCalledTimes(2)
  await S.flush()
  await vi.advanceTimersByTimeAsync(0)
  S.leave()
  expect(left).toHaveBeenCalledTimes(2)
  S.edit((d) => void (d.title = 'Gone'))
  S.discard()
  S.leave()
  expect(left).toHaveBeenCalledTimes(2)
})
