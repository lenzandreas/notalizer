/**
 * Scores the further melodies (bass, second voice, leading instrument) of real recordings.
 * Usage: tsx lines.ts <cache> <stems> <refs> [filter] — <refs>/<nnn>.tr.json holds the notes of every track.
 */
import fs from 'node:fs'
import { bassLine, instrumentLine, secondVoice } from '../../src/transcribe/extras'
import type { MelodyNote } from '../../src/transcribe/melody'
import { fluxes } from '../../src/transcribe/dsp'
import { HOP, RATE } from '../../src/transcribe/pitchmodel'
import { analyse } from '../../src/transcribe/transcribe'
import { acts, clues, fOf, match, rd } from './real'

const stem = (path: string) => ({ act: acts(path), flux: fluxes(rd(path + '.audio'), RATE, HOP).all })
type N = { t: number; midi: number }
const pc = (l: N[]) => l.map((n) => ({ t: n.t, midi: n.midi % 12 }))
/** Share of the notes that some instrument really plays then */
export const real = (est: N[], all: N[]) => match(pc(est), pc(all)).length / (est.length || 1)
if (process.argv[1]?.endsWith('lines.ts')) {
  const [cache, stems, refs, filter = ''] = process.argv.slice(2)
  const sum: Record<string, number[]> = {}
  for (const f of fs.readdirSync(refs).filter((x) => x.endsWith('.tr.json') && new RegExp(filter).test(x)).sort()) {
    const n = f.slice(0, 3)
    if (!fs.existsSync(`${stems}/rwc${n}.o.contours`) || !fs.existsSync(`${stems}/rwc${n}.b.contours`)) continue
    const tracks = Object.entries(JSON.parse(fs.readFileSync(`${refs}/${f}`, 'utf8')) as Record<string, [number, number, number][]>).map(([name, l]) => ({ name, notes: l.map(([t, , midi]): N => ({ t, midi })) }))
    const all = tracks.flatMap((t) => t.notes).sort((a, b) => a.t - b.t)
    const bass = tracks.filter((t) => /bass/i.test(t.name)).sort((a, b) => b.notes.length - a.notes.length)[0]?.notes
    const mix = stem(`${cache}/rwc${n}`)
    const an = analyse(mix.act, fluxes(rd(`${cache}/rwc${n}.audio`), RATE, HOP), {}, clues(cache, 'rwc' + n, 'vb'))
    const r: Record<string, number> = {}
    const score = (k: string, est: MelodyNote[], ref?: N[]) => {
      if (ref?.length) r[k] = fOf(match(pc(ref), pc(est)).length, ref.length, est.length)
      if (est.length > 3) r[k + 'Real'] = real(est, all)
    }
    if (bass?.length) {
      score('bass', bassLine(stem(`${stems}/rwc${n}.b`)), bass)
      score('bassMix', bassLine(mix), bass)
    }
    score('inst', instrumentLine(stem(`${stems}/rwc${n}.o`)))
    const second = secondVoice(stem(`${cache}/rwc${n}.v`), an.notes)
    score('second', second, tracks.find((t) => /chorus/i.test(t.name))?.notes)
    for (const [k, v] of Object.entries(r)) (sum[k] ??= []).push(v)
    console.log(n, Object.entries(r).map(([k, v]) => `${k} ${v.toFixed(2)}`).join('  '), `(second: ${second.length})`)
  }
  console.log('mean', Object.entries(sum).map(([k, v]) => `${k} ${(v.reduce((a, b) => a + b, 0) / v.length).toFixed(3)}`).join('  '))
}
