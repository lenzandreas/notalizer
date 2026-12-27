import { expect, it } from 'vitest'
import { once } from '../src/io/once'

it('loads once, and again after a failure', async () => {
  let n = 0
  const load = once(async (x: string) => {
    if (++n === 1) throw new Error('offline')
    return x + n
  })
  await expect(load('a')).rejects.toThrow('offline')
  expect(await Promise.all([load('a'), load('b')])).toEqual(['a2', 'a2'])
  expect(await load('c')).toBe('a2')
})
