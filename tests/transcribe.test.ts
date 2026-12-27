// @vitest-environment node
import fs from 'node:fs'
import { resolve } from 'node:path'
import * as tf from '@tensorflow/tfjs-core'
import { setWasmPaths } from '@tensorflow/tfjs-backend-wasm'
import { loadGraphModel } from '@tensorflow/tfjs-converter'
import { expect, test } from 'vitest'
import { renderAudio } from '../src/audio/offline'
import { chordLabel } from '../src/model/chords'
import { validate } from '../src/model/score'
import { fluxes } from '../src/transcribe/dsp'
import { HOP, RATE, runPitchModel } from '../src/transcribe/pitchmodel'
import { metricGrid, transcribe } from '../src/transcribe/transcribe'
import { SONGS } from './audio/songs'

test('a sung-like note that swells slowly is written on its beat', () => {
  expect(metricGrid([0, 1.02, 2.27, 3.01, 4.25], [0, 0, 0.3, 0, 0.3])).toEqual([0, 1, 2, 3, 4])
})
test('a played song becomes a lead sheet', async () => {
  const sf = fs.readFileSync('public/sounds/notalizer.sf3')
  const [L, R] = await renderAudio(SONGS['saints-band'](), sf.buffer.slice(sf.byteOffset, sf.byteOffset + sf.byteLength) as ArrayBuffer, RATE)
  const mono = L.map((x, i) => (x + R[i]) / 2)
  setWasmPaths(resolve('public/models') + '/')
  await tf.setBackend('wasm')
  const json = JSON.parse(fs.readFileSync('public/models/pitch/model.json', 'utf8'))
  const bin = fs.readFileSync('public/models/pitch/group1-shard1of1.bin')
  const model = await loadGraphModel({ load: async () => ({ modelTopology: json.modelTopology, weightSpecs: json.weightsManifest[0].weights, weightData: bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength), format: json.format }) } as never)
  const [act, flux] = [await runPitchModel(model, mono), fluxes(mono, RATE, HOP)]
  const s = transcribe(act, flux)
  expect(validate(s)).toEqual([])
  expect(s.measures[0]).toMatchObject({ key: { fifths: -1 }, meter: { beats: 4, unit: 4 } })
  expect(Math.abs(s.measures[0].tempo! - 132)).toBeLessThan(2)
  const names = s.parts[0].measures.flatMap((m) => m.staves[0][0].flatMap((e) => e.notes.filter((n) => !n.tie).map((n) => n.step))).join('')
  expect(names).toContain('FABCFABCFABCAFAG')
  expect(s.parts[0].measures.flatMap((m) => m.chords.map((c) => chordLabel(c)))).toEqual(expect.arrayContaining(['F', 'C7', 'B♭']))
  // the bars know when they are heard; the song has a steady tempo and an empty beat at its start
  s.measures.slice(0, 16).forEach((m, i) => expect(Math.abs(m.heard![0] - (i * 4 * 60) / 132)).toBeLessThan(0.07))
  // further lines come as parts of their own and leave the melody alone
  const more = transcribe(act, flux, { extras: ['bass'] })
  const plain = (x: unknown) => JSON.stringify(x, (k, v) => (k === 'id' ? undefined : v))
  expect(more.parts.map((p) => p.name)).toEqual(['Melody', 'Bass'])
  expect(plain(more.parts[0])).toBe(plain(s.parts[0]))
  expect(plain(more.measures)).toBe(plain(s.measures))
  expect(validate(more)).toEqual([])
  expect(more.parts[1].measures.flatMap((m) => m.staves[0][0].filter((e) => e.notes.length)).length).toBeGreaterThan(8)
})
