/** ChordPro export: lyrics with chords in brackets, the usual format of songbook apps. */
import { capoChord, chordLabel } from '../model/chords'
import { evTicks } from '../model/duration'
import { keyAt, measureLen, tempoAt, meterAt } from '../model/score'
import { MAJOR_KEYS, MINOR_KEYS } from '../model/pitch'
import type { Score } from '../model/types'
import { asPrinted } from '../model/song-print'
import { furtherVerses } from '../model/verses'

const ascii = (x: string) => x.replaceAll('♭', 'b').replaceAll('♯', '#')
export function toChordPro(score: Score): string {
  const s = asPrinted(score)
  const part = Math.max(0, s.parts.findIndex((p) => p.measures.some((m) => m.staves[0][0].some((e) => e.lyrics?.length))))
  const p = s.parts[part]
  if (!p) return ''
  const mt = meterAt(s, 0)
  const key = keyAt(s, 0)
  const out = [`{title: ${s.title || 'Untitled'}}`]
  if (s.subtitle) out.push(`{subtitle: ${s.subtitle}}`)
  if (s.composer) out.push(`{composer: ${s.composer}}`)
  if (s.lyricist) out.push(`{lyricist: ${s.lyricist}}`)
  out.push(`{key: ${ascii(key.minor ? MINOR_KEYS[key.fifths + 7] + 'm' : MAJOR_KEYS[key.fifths + 7])}}`, `{time: ${mt.beats}/${mt.unit}}`, `{tempo: ${tempoAt(s, 0)}}`)
  if (s.settings.capo) out.push(`{capo: ${s.settings.capo}}`)
  const verses = Math.max(1, ...p.measures.flatMap((m) => m.staves[0][0].map((e) => e.lyrics?.length ?? 0)))
  const hasLyrics = p.measures.some((m) => m.staves[0][0].some((e) => e.lyrics?.length))
  for (let v = 0; v < verses; v++) {
    let line = ''
    let words = 0
    out.push('')
    let open = false
    p.measures.forEach((pm, m) => {
      const sec = s.measures[m].section
      if (sec) {
        if (line.trim()) out.push(line.trim())
        line = ''
        words = 0
        if (open) out.push('{end_of_verse}', '')
        out.push(`{start_of_verse: ${sec}}`)
        open = true
      }
      const chords = [...pm.chords]
      const len = measureLen(s, m)
      let t = 0
      const flush = (until: number) => {
        while (chords.length && chords[0].tick < until) line += `[${ascii(chordLabel(capoChord(chords.shift()!, s.settings.capo)))}]${hasLyrics ? '' : ' '}`
      }
      for (const e of pm.staves[0][0]) {
        const d = evTicks(e, len)
        flush(t + 1)
        const l = e.lyrics?.[v]
        if (l) {
          line += l.text + (l.syl === 'single' || l.syl === 'end' ? ' ' : '')
          words++
        }
        flush(t + d)
        t += d
      }
      if (!hasLyrics) line += '| '
      const br = s.measures[m].break || (hasLyrics ? words >= 7 && /[,.!?;:]\s*(\[[^\]]*\])*$/.test(line) : (m + 1) % 4 === 0)
      if (br && line.trim()) {
        out.push(line.trim())
        line = ''
        words = 0
      }
    })
    if (line.trim()) out.push(line.trim())
    if (open) out.push('{end_of_verse}')
  }
  for (const v of furtherVerses(s)) out.push('', `{start_of_verse: ${v.no}}`, ...v.lines, '{end_of_verse}')
  return out.join('\n') + '\n'
}
