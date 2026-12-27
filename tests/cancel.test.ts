import { expect, it } from 'vitest'
import { unlessCancelled } from '../src/io/cancel'

it('passes on results and errors of work that is not cancelled', async () => {
  const { signal } = new AbortController()
  expect(await unlessCancelled(signal, async () => 7)).toBe(7)
  await expect(unlessCancelled(signal, () => Promise.reject(new Error('broken')))).rejects.toThrow('broken')
})
it('stops waiting at once, and does not start work after that', async () => {
  const stop = new AbortController()
  const waiting = unlessCancelled(stop.signal, () => new Promise(() => {}))
  stop.abort()
  await expect(waiting).rejects.toThrow()
  let started = false
  await expect(unlessCancelled(stop.signal, async () => (started = true))).rejects.toThrow()
  expect(started).toBe(false)
})
