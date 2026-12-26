import fs from 'node:fs'
import path from 'node:path'
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
import { expect, it } from 'vitest'
import { fromMusicXml } from '../src/io/musicxml-read'
import type { Score } from '../src/model/types'
import { attachment } from '../src/omr/attachment'
import { readDrawing } from './omr/read'

// "Amazing Grace" as exported by the app
const file = path.join(import.meta.dirname, 'omr/fixtures/own.pdf')
const count = (s: Score) => [s.measures.length, s.parts[0].measures.flatMap((m) => m.staves.flat(2)).filter((e) => e.notes.length).length, s.parts[0].measures.flatMap((m) => m.chords).length]

it('our own PDFs carry the score with them', async () => {
  const task = pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(file)), verbosity: 0 })
  const xml = await attachment((await task.promise) as never)
  await task.destroy()
  expect(xml).toBeDefined()
  expect(count(fromMusicXml(xml!))).toEqual([17, 39, 16])
})
it('our own PDFs can also be read from the drawing alone', async () => {
  const { score, doubtful } = await readDrawing(file)
  expect(doubtful).toEqual([])
  expect(count(score)).toEqual([17, 39, 16])
})
