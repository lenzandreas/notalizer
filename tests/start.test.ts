import { beforeEach, expect, it, vi } from 'vitest'
import { newScore } from '../src/model/score'

vi.mock('../src/ui/library')
vi.mock('../src/audio/player', () => ({ player: { setScore() {}, setOptions() {}, setSound() {}, pause() {}, seek() {}, preview() {} } }))

/** The app as it starts, with these scores in the browser */
async function start(ids: string[]) {
  vi.resetModules()
  const library = await import('../src/ui/library')
  vi.mocked(library.loadEntry).mockImplementation(async (id) => (ids.includes(id) ? { id, title: id, updated: 7, score: newScore({ title: id }) } : undefined))
  vi.mocked(library.loadOriginal).mockResolvedValue(undefined)
  vi.mocked(library.loadPicture).mockResolvedValue({ id: 'last', score: ids[0], updated: 7, look: '', drawing: { sheets: [], width: 1, height: 1 } })
  return import('../src/ui/store')
}
beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  vi.unstubAllGlobals()
})

it('shows the list when nothing was open', async () => {
  const S = await start([])
  expect(S.get()).toMatchObject({ dialog: 'start', starting: false })
  await S.openLast()
  expect(S.get().dialog).toBe('start')
})
it('opens the last score again, with the picture of it', async () => {
  localStorage.setItem('nz-last', 'a')
  const S = await start(['a', 'b'])
  expect(S.get()).toMatchObject({ dialog: null, starting: true })
  await S.openLast()
  expect(S.get()).toMatchObject({ id: 'a', dialog: null, starting: false, stored: { updated: 7 } })
  expect(S.picture?.score).toBe('a')
})
it('keeps to the score of its own window', async () => {
  localStorage.setItem('nz-last', 'a')
  sessionStorage.setItem('nz-last', 'b')
  const S = await start(['a', 'b'])
  await S.openLast()
  expect(S.get().id).toBe('b')
})
it('shows the list when the last score is gone or open in another window', async () => {
  localStorage.setItem('nz-last', 'x')
  const S = await start(['a'])
  await S.openLast()
  expect(S.get()).toMatchObject({ dialog: 'start', starting: false })
  localStorage.setItem('nz-last', 'a')
  sessionStorage.clear()
  const T = await start(['a'])
  vi.stubGlobal('navigator', { locks: { query: async () => ({ held: [{ name: 'notalizer-score-a' }] }), request: async () => {} } })
  await T.openLast()
  expect(T.get()).toMatchObject({ dialog: 'start', starting: false })
  expect(T.get().id).not.toBe('a')
})
it('remembers a new score as soon as it is saved', async () => {
  const S = await start([])
  S.edit((d) => void (d.title = 'First'))
  await S.flush()
  expect(S.lastOpen()).toBe(S.get().id)
})
