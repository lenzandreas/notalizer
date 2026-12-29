import { expect, it } from 'vitest'
import { pickups } from '../src/model/duration'
import { PPQ } from '../src/model/types'

const names = (beats: number, unit: number, now?: number) => pickups({ beats, unit }, now).map((p) => p.name)

it('offers half beats, and eighths where the meter counts them', () => {
  expect(names(3, 4)).toEqual(['½ beat', '1 beat', '1½ beats', '2 beats', '2½ beats'])
  expect(names(6, 8)).toEqual(['1 eighth', '2 eighths', '3 eighths', '4 eighths', '5 eighths'])
  expect(names(2, 2)).toEqual(['½ beat', '1 beat', '1½ beats'])
})
it('has the pickup of an imported score too, whatever its length', () => {
  expect(names(2, 4, PPQ / 4)).toEqual(['¼ beat', '½ beat', '1 beat', '1½ beats'])
  expect(names(2, 4, PPQ)).toHaveLength(3)
})
