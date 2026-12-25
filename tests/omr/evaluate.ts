/** Reads the printed test scores back and compares. Usage: npx tsx tests/omr/evaluate.ts <dir> [filter] [-v] */
import fs from 'node:fs'
import path from 'node:path'
import type { Score } from '../../src/model/types'
import { compare, facts, type Facts } from './compare'
import { readDrawing } from './read'

const args = process.argv.slice(2)
const verbose = args.includes('-v')
const [dir, filter = ''] = args.filter((a) => a !== '-v')
const total: Record<string, number[]> = {}
for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.pdf') && x.includes(filter)).sort()) {
  const want = JSON.parse(fs.readFileSync(path.join(dir, f.split('.')[0] + '.json'), 'utf8')) as Score
  try {
    const { score, doubtful } = await readDrawing(path.join(dir, f))
    // musicxml2ly changes chord qualities, so only roots can be compared
    if (f.includes('.ly.')) for (const p of [...want.parts, ...score.parts]) for (const m of p.measures) for (const c of m.chords) c.kind = ''
    const c = compare(want, score)
    for (const [k, v] of Object.entries(c)) (total[k] ??= []).push(v)
    console.log(f.padEnd(16), Object.entries(c).map(([k, v]) => `${k} ${v.toFixed(3)}`).join('  '), 'doubtful', doubtful.length, '|', score.title, '|', score.composer, '|', score.parts.map((p) => p.name).join(','))
    if (verbose) {
      const a = facts(want)
      const b = facts(score)
      for (const k of Object.keys(a) as (keyof Facts)[]) {
        const miss = a[k].filter((x) => !b[k].includes(x))
        const extra = b[k].filter((x) => !a[k].includes(x))
        if (miss.length || extra.length) console.log(' ', k, '\n    missing', miss.slice(0, 14).join('  '), '\n    extra  ', extra.slice(0, 14).join('  '))
      }
    }
  } catch (e) {
    console.log(f, 'FAILED', e instanceof Error ? e.stack?.split('\n').slice(0, 4).join('\n') : e)
  }
}
console.log('mean', Object.entries(total).map(([k, v]) => `${k} ${(v.reduce((x, y) => x + y, 0) / v.length).toFixed(3)}`).join('  '))
