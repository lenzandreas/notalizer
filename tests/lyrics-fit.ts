/**
 * Takes the words off real songs, pastes them back as plain text and counts how many syllables begin on the right note.
 * Usage: tsx tests/lyrics-fit.ts <directory with scores as json> [tune|test|all] [-v] [weight=value …]
 */
import fs from 'node:fs'
import path from 'node:path'
import { FIT, fitWords, languageOf, singable, sung, type Slot, type Sung } from '../src/model/lyrics'
import type { Lang } from '../src/model/syllables'
import type { Score } from '../src/model/types'

/** One syllable for each note, to compare with */
function countWords(notes: Slot[], words: Sung[]): number[] {
  let j = 0
  return words.map((x) => {
    const at = j < notes.length ? j : -1
    j += 1 + x.held
    return at
  })
}

interface Song {
  name: string
  notes: Slot[]
  words: Sung[]
  /** The same words, split as in the score */
  exact: Sung[]
  lang?: Lang
  /** Note → position of its first letter in the text */
  want: Map<number, number>
  half: number
}
const letters = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
export function load(dir: string): Song[] {
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .flatMap((f) => {
      const s = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) as Score
      const notes = singable(s, { part: 0, staff: 0, voice: 0 })
      const want = new Map<number, number>()
      const lines: string[] = ['']
      let split = ''
      let n = 0
      let open = false
      let words = 0
      let parts = 0
      notes.forEach(({ ev }, j) => {
        const x = ev.lyrics?.[0]
        if (!x || !letters(x.text)) return
        // web pages begin a new line with a capital letter after a comma or full stop
        if (!open && /[,.;:!?][^\p{L}]*$/u.test(lines[lines.length - 1]) && /^[^\p{L}]*\p{Lu}/u.test(x.text)) {
          lines.push('')
          split += '\n'
        }
        want.set(j, n)
        n += letters(x.text).length
        parts++
        if (!open) words++
        open = x.syl === 'begin' || x.syl === 'middle'
        lines[lines.length - 1] += x.text + (open ? '' : ' ')
        split += x.text.trim().replace(/\s+/g, '') + (open ? '-' : ' ')
      })
      // some scores have unsplit words or several words on a note
      if (want.size < 20 || parts < words * 1.08 || /apos;|quot;/.test(split)) return []
      const lang = languageOf(lines.join(' '))
      return [{ name: f.slice(0, 10), notes: notes.map((q) => ({ ...q })), words: sung(lines, lang ?? 'en'), exact: sung(split.split('\n')), lang, want, half: [...f].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 100003, 7) % 2 }]
    })
}
/** Share of the notes with words that get their own words back */
export function right(song: Song, words: Sung[], at: number[]): number {
  let n = 0
  const got = new Map<number, number>()
  words.forEach((x, i) => {
    if (at[i] >= 0 && letters(x.text) && !got.has(at[i])) got.set(at[i], n)
    n += letters(x.text).length
  })
  // the words may part one letter earlier or later
  return [...song.want].filter(([j, p]) => Math.abs((got.get(j) ?? -9) - p) <= 1).length / song.want.size
}
if (process.argv[1]?.endsWith('lyrics-fit.ts')) {
  const [dir, which = 'tune', ...rest] = process.argv.slice(2)
  const w = { ...FIT, ...Object.fromEntries(rest.filter((x) => x.includes('=')).map((x) => [x.split('=')[0], Number(x.split('=')[1])])) }
  const songs = load(dir).filter((s) => which === 'all' || s.half === (which === 'tune' ? 0 : 1))
  const sum = [0, 0, 0]
  const good = [0, 0, 0]
  for (const s of songs) {
    const r = [right(s, s.words, countWords(s.notes, s.words)), right(s, s.words, fitWords(s.notes, s.words, s.lang, w)), right(s, s.exact, fitWords(s.notes, s.exact, s.lang, w))]
    r.forEach((x, k) => ((sum[k] += x), (good[k] += +(x > 0.95))))
    if (rest.includes('-v')) console.log(s.name, s.lang, s.words.length, s.exact.length, s.notes.length, ...r.map((x) => x.toFixed(2)))
  }
  const f = (k: number) => `${(sum[k] / songs.length).toFixed(3)} (${good[k]} nearly perfect)`
  console.log(`${songs.length} songs | one note each ${f(0)} | fitted ${f(1)} | fitted, split as in the score ${f(2)}`)
}
