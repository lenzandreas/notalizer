/** Like evaluate.ts, but reads pictures of the pages. Usage: npx tsx tests/omr/evaluate-scan.ts <dir> <filter> [-v] [dpi] [tilt] */
import fs from 'node:fs'
import path from 'node:path'
import type { Score } from '../../src/model/types'
import { compare, facts, type Facts } from './compare'
import { pictures } from './pictures'
import { readScan, textReader } from './read'

const args = process.argv.slice(2)
const verbose = args.includes('-v')
const [dir, filter, dpi = '290', tilt = '0'] = args.filter((a) => a !== '-v')
const text = process.env.NO_TEXT ? undefined : await textReader()
const total: Record<string, number[]> = {}
for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.pdf') && x.includes(filter)).sort()) {
  const want = JSON.parse(fs.readFileSync(path.join(dir, f.split('.')[0] + '.json'), 'utf8')) as Score
  try {
    const t0 = Date.now()
    const { score, doubtful } = await readScan(pictures(path.join(dir, f), Number(dpi), Number(tilt)), text)
    if (f.includes('.ly.')) for (const p of [...want.parts, ...score.parts]) for (const m of p.measures) for (const c of m.chords) c.kind = ''
    const c = compare(want, score)
    for (const [k, v] of Object.entries(c)) (total[k] ??= []).push(v)
    console.log(f.padEnd(16), Object.entries(c).map(([k, v]) => `${k} ${v.toFixed(3)}`).join('  '), 'doubtful', doubtful.length, 'of', score.measures.length, `${Date.now() - t0} ms`, score.title, '|', score.composer, '|', score.parts.map((p) => p.name).join())
    if (verbose) {
      const a = facts(want)
      const b = facts(score)
      for (const k of ['pitches', 'notes', 'chords', 'lyrics', 'bars'] as (keyof Facts)[]) {
        const miss = a[k].filter((x) => !b[k].includes(x))
        const extra = b[k].filter((x) => !a[k].includes(x))
        if (miss.length || extra.length) console.log(' ', k, '\n    missing', miss.slice(0, 14).join('  '), '\n    extra  ', extra.slice(0, 14).join('  '))
      }
    }
  } catch (e) {
    console.log(f, 'FAILED', e instanceof Error ? e.stack?.split('\n').slice(0, 4).join('\n') : e)
  }
}
await text?.close()
