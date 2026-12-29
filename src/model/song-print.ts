/** What of the words is printed: what comes again stands under the notes once, and verses that have no line there are text. */
import { rollOut, type Stretch } from './passes'
import { goesOn, read, said } from './song-row'
import type { Loc, Score } from './types'
import { versesOf, voiceWithWords } from './verses'

/** Words that are the same as before, from the beginning of a time through on: they are printed once. As event and line, with the line that is printed. */
export function hidden(s: Score, l: Loc, list = rollOut(s, l, 0, versesOf(s, l))): Map<string, number> {
  const out = new Map<string, number>()
  list.forEach((p, k) => {
    const before = list.slice(0, k).filter((q) => q.start === p.start)
    const ending = (i: number) => s.measures[p.notes[i].pos.m].volta?.join()
    for (let i = 0; i < p.notes.length; ) {
      let j = i
      while (j < p.notes.length && ending(j) === ending(i)) j++
      const span = p.notes.slice(i, j)
      const lineIn = (q: Stretch, ev: string) => q.notes.find((x) => x.ev.id === ev)?.line ?? q.line
      const same = (q: Stretch) => span.every((n) => (n.ev.lyrics?.[lineIn(q, n.ev.id)]?.text ?? '') === (n.ev.lyrics?.[n.line]?.text ?? ''))
      const again = before.filter((q) => q.notes.some((n) => n.ev.id === span[0].ev.id))
      // an upbeat can stand somewhere else each time
      const lead = !i && !again.length
      const first = again.find(same)
      if (!first && !lead) break
      if (first) for (const n of span) out.set(`${n.ev.id}.${n.line}`, lineIn(first, n.ev.id))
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
  const { row, list, homeless } = read(s, l)
  const under = linesUnder(s, l)
  const twice = hidden(s, l, list)
  // whatever has a line too many is text, and a further round as a whole; another ending has room under its own notes
  const fresh = (p: Stretch) =>
    p.line >= under &&
    p.notes.some((n) => said(n.ev.lyrics?.[n.line]) && !twice.has(`${n.ev.id}.${n.line}`) && (p.round || !s.measures[n.pos.m].volta))
  const rounds = new Set(list.filter((p) => p.round && fresh(p)).map((p) => p.round))
  const away = new Set([...twice.keys(), ...homeless])
  // as text, a time through is there as a whole, or not at all if an earlier round has it word for word
  const words = (p: Stretch) => p.notes.map((n) => `${n.ev.id} ${n.ev.lyrics?.[n.line]?.text ?? ''}`).join('\n')
  const known = (p: Stretch) => list.some((q) => q.round < p.round && q.start === p.start && words(q) === words(p))
  const found: { text: string; gap: string; round: number; open: boolean }[] = []
  let [at, gap] = [0, '']
  for (const p of list) {
    const from = at
    at += p.notes.length
    const below = rounds.has(p.round) || fresh(p)
    const again = below && known(p)
    p.notes.forEach((n, i) => {
      gap += row.breaks.get(from + i) ?? ''
      const x = row.cells[from + i]
      if (!below || from + i >= row.lost || !said(x)) return
      away.add(`${n.ev.id}.${n.line}`)
      if (again) return
      found.push({ text: x.text.trim(), gap, round: p.round, open: goesOn(x) })
      gap = ''
    })
  }
  // empty lines part the verses. Without any it is the melody, but not in the middle of a line.
  const empty = (x: string) => /\n[^]*\n/.test(x)
  const [anyEmpty, anyLine] = [empty, (x: string) => x.includes('\n')].map((is) => found.some((x, i) => i && is(x.gap)))
  const verses: string[] = []
  found.forEach((x, i) => {
    const before = found[i - 1]
    const parts = anyEmpty ? empty(x.gap) : x.round !== before?.round && (!anyLine || x.gap.includes('\n'))
    if (!before || parts) verses.push(x.text)
    else verses[verses.length - 1] += (x.gap.includes('\n') ? '\n' : before.open ? '' : ' ') + x.text
  })
  const { part, staff, voice } = l
  const p = s.parts[part]
  const measures = p.measures.map((pm) => {
    if (!pm.staves[staff][voice]?.some((e) => (e.lyrics?.length ?? 0) > 1)) return pm
    const events = pm.staves[staff][voice].map((e) => {
      if (!e.lyrics) return e
      const lyrics = e.lyrics.map((x, v) => (away.has(`${e.id}.${v}`) ? null : x))
      while (lyrics.length && !lyrics[lyrics.length - 1]) lyrics.pop()
      return { ...e, lyrics: lyrics.length ? lyrics : undefined }
    })
    return { ...pm, staves: pm.staves.map((st, i) => (i === staff ? st.map((v, k) => (k === voice ? events : v)) : st)) }
  })
  return { ...s, sung: undefined, ...(verses.length && { verses }), parts: s.parts.map((x, i) => (i === part ? { ...p, measures } : x)) }
}
