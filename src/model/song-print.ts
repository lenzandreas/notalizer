/** What of the words is printed: what comes again stands under the notes once, and verses that have no line there are text. */
import { rollOut, type Stretch } from './passes'
import { goesOn, read, said } from './song-row'
import type { Loc, Score } from './types'
import { versesOf, voiceWithWords } from './verses'

/** Words that are the same as before, from the beginning of a time through on: they are printed once. As event and line. */
export function hidden(s: Score, l: Loc, list = rollOut(s, l, 0, versesOf(s, l))): Set<string> {
  const out = new Set<string>()
  list.forEach((p, k) => {
    const before = list.slice(0, k).filter((q) => q.start === p.start)
    const ending = (i: number) => s.measures[p.notes[i].pos.m].volta?.join()
    for (let i = 0; i < p.notes.length; ) {
      let j = i
      while (j < p.notes.length && ending(j) === ending(i)) j++
      const span = p.notes.slice(i, j)
      const same = (line: number) => span.every((n) => (n.ev.lyrics?.[line]?.text ?? '') === (n.ev.lyrics?.[p.line]?.text ?? ''))
      const again = before.filter((q) => q.notes.some((n) => n.ev.id === span[0].ev.id))
      // an upbeat can stand somewhere else each time
      const lead = !i && !again.length
      if (!again.some((q) => same(q.line)) && !lead) break
      if (again.length) for (const n of span) out.add(`${n.ev.id}.${p.line}`)
      i = j
    }
  })
  return out
}
/** How many lines of words stand under the notes; what is more is printed after the music. */
export const linesUnder = (s: Score, l: Loc): number => s.settings.verses ?? Math.max(3, ...rollOut(s, l, 0, 0).map((p) => p.line + 1))
/** The song as it is printed: words that come again stand there once, and further verses are text. */
export function asPrinted(s: Score): Score {
  const l = voiceWithWords(s)
  const count = l ? versesOf(s, l) : 0
  if (!l || !s.sung || count < 2) return s
  const { row, list } = read(s, l)
  const under = linesUnder(s, l)
  const twice = hidden(s, l, list)
  // whatever has a line too many is text, and a further round as a whole
  const fresh = (p: Stretch) => p.line >= under && p.notes.some((n) => said(n.ev.lyrics?.[p.line]) && !twice.has(`${n.ev.id}.${p.line}`))
  const rounds = new Set(list.filter((p) => p.round && fresh(p)).map((p) => p.round))
  const away = new Set(twice)
  const verses: string[] = []
  let [at, gap, open, last] = [0, '', false, -1]
  for (const p of list) {
    const from = at
    at += p.notes.length
    const below = rounds.has(p.round) || fresh(p)
    p.notes.forEach((n, i) => {
      gap += row.breaks.get(from + i) ?? ''
      const x = row.cells[from + i]
      if (!below || from + i >= row.lost || !said(x) || twice.has(`${n.ev.id}.${p.line}`)) return
      away.add(`${n.ev.id}.${p.line}`)
      // an empty line begins a new verse, and so does the melody
      if (last !== p.round || /\n[^]*\n/.test(gap)) verses.push(x.text.trim())
      else verses[verses.length - 1] += (gap.includes('\n') ? '\n' : open ? '' : ' ') + x.text.trim()
      open = goesOn(x)
      last = p.round
      gap = ''
    })
  }
  const { part, staff, voice } = l
  const p = s.parts[part]
  const measures = p.measures.map((pm) => {
    if (!pm.staves[staff][voice]?.some((e) => (e.lyrics?.length ?? 0) > 1)) return pm
    const events = pm.staves[staff][voice].map((e) => {
      if (!e.lyrics) return e
      const lyrics = e.lyrics.slice(0, under).map((x, v) => (away.has(`${e.id}.${v}`) ? null : x))
      while (lyrics.length && !lyrics[lyrics.length - 1]) lyrics.pop()
      return { ...e, lyrics: lyrics.length ? lyrics : undefined }
    })
    return { ...pm, staves: pm.staves.map((st, i) => (i === staff ? st.map((v, k) => (k === voice ? events : v)) : st)) }
  })
  return { ...s, sung: undefined, ...(verses.length && { verses }), parts: s.parts.map((x, i) => (i === part ? { ...p, measures } : x)) }
}
