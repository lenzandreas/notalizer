/** Prints the test scores with MuseScore and LilyPond. Usage: npx tsx tests/omr/prepare.ts <dir> [filter] */
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { toMusicXml } from '../../src/io/musicxml-write'
import { CASES } from './cases'

const [dir, filter = ''] = process.argv.slice(2)
fs.mkdirSync(dir, { recursive: true })
const names = Object.keys(CASES).filter((n) => n.includes(filter))
for (const n of names) {
  const s = CASES[n]()
  fs.writeFileSync(path.join(dir, n + '.json'), JSON.stringify(s))
  fs.writeFileSync(path.join(dir, n + '.musicxml'), toMusicXml(s))
}
const job = names.map((n) => ({ in: path.join(dir, n + '.musicxml'), out: path.join(dir, `${n}.ms.pdf`) }))
fs.writeFileSync(path.join(dir, 'job.json'), JSON.stringify(job))
const ms = new Promise((ok) => spawn('musescore3', ['-j', path.join(dir, 'job.json')], { env: { ...process.env, QT_QPA_PLATFORM: 'offscreen' }, stdio: 'ignore' }).on('exit', ok))
const ly = Promise.all(
  names.map(async (n) => {
    try {
      execFileSync('musicxml2ly', ['-o', path.join(dir, n + '.ly'), path.join(dir, n + '.musicxml')], { stdio: 'ignore' })
      await new Promise((ok) => spawn('lilypond', ['--loglevel=NONE', '-o', path.join(dir, n + '.ly'), path.join(dir, n + '.ly')], { stdio: 'ignore' }).on('exit', ok))
    } catch (e) {
      console.log(n, 'LilyPond failed', String(e).slice(0, 100))
    }
  }),
)
await Promise.all([ms, ly])
console.log(fs.readdirSync(dir).filter((f) => f.endsWith('.pdf')).join(' '))
