import { expect, test } from 'vitest'
import { PPQ } from '../src/model/types'
import { estimateKey, histogram } from '../src/model/quantize'

const key = (tune: [number, number][]) => estimateKey(histogram(tune.map(([midi, beats]) => ({ midi, start: 0, len: beats * PPQ, vel: 0.7 }))))

test('an F natural rules out G major even when the tune dwells on G', () => {
  expect(key([[60, 1], [62, 1], [64, 1], [65, 1], [67, 2], [67, 2], [69, 2], [67, 4]])).toEqual({ fifths: 0, minor: false })
})
test('a minor tune with its raised seventh', () => {
  expect(key([[57, 2], [60, 1], [64, 2], [62, 1], [60, 1], [59, 1], [56, 1], [57, 4]])).toEqual({ fifths: 0, minor: true })
})
