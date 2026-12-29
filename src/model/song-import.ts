/** Words as other programs and older versions have them, one line for each verse and what comes again only once, for the rolled out melody. */
import { rollOut, type Time } from './passes'
import { asPrinted } from './song-print'
import { common, LOST, notesIn, parse, read, render, said, save, shown, type Cell } from './song-row'
import { fitted } from './song-text'
import { languageOf } from './syllables'
import type { Loc, Score } from './types'
import { versesOf, voiceWithWords } from './verses'

/** Words can stand on the second line though their part comes only once: they go to a line that is sung. */
function toSungLines(s: Score, l: Loc): void {
  const list = rollOut(s, l, 0, 0)
  const done = new Set<string>()
  for (const start of new Set(list.map((p) => p.start))) {
    const same = list.filter((p) => p.start === start)
    const events = [...new Map(same.flatMap((p) => p.notes.map((n) => [n.ev.id, n.ev] as const))).values()].filter((e) => !done.has(e.id))
    for (const e of events) done.add(e.id)
    // more lines than times are further verses
    if (events.some((e) => (e.lyrics?.filter(said).length ?? 0) > same.length)) continue
    for (const e of events) {
      if (!e.lyrics || e.lyrics.findLastIndex(said) < same.length) continue
      const row: Cell[] = same.map((_, v) => e.lyrics![v] ?? null)
      for (const x of e.lyrics.slice(same.length)) if (said(x)) row[row.findIndex((y) => !said(y))] = x
      e.lyrics = row
    }
  }
}
/** What is the same as the time before is written once; every time through gets its words. */
function fillRepeats(s: Score, at: Loc, lines: number): void {
  const list = rollOut(s, at, 0, lines)
  const sung = new Set(list.flatMap((p) => p.notes.map((n) => `${n.ev.id}.${n.line}`)))
  // behind the last words nothing is known
  const last = list.findLastIndex((p) =>
    p.notes.some((n) => said(n.ev.lyrics?.[n.line]) || (p.line && !p.round && s.measures[n.pos.m].volta && n.ev.lyrics?.some(said))),
  )
  for (const p of list.slice(0, last + 1)) {
    if (!p.line) continue
    const ends = new Map<string, Time[]>()
    for (const n of p.notes) {
      const key = s.measures[n.pos.m].volta?.join() ?? ''
      ends.set(key, [...(ends.get(key) ?? []), n])
    }
    for (const span of ends.values()) {
      if (span.some((n) => said(n.ev.lyrics?.[n.line]))) continue
      const from = Array.from({ length: p.line }, (_, i) => p.line - 1 - i).find((v) => span.some((n) => said(n.ev.lyrics?.[v])))
      if (from === undefined) continue
      for (const { ev, line } of span) {
        if (!said(ev.lyrics?.[from]) || line === from) continue
        const row = [...ev.lyrics!]
        while (row.length < line) row.push(null)
        row[line] = row[from]
        // the only words under a second ending move, others are sung again
        if (!sung.has(`${ev.id}.${from}`)) row[from] = null
        ev.lyrics = row
      }
    }
  }
}
/** Verses after the music and words that had no note begin with the next time through; how they are split stays as it was. */
function addRest(s: Score, at: Loc): void {
  s.words &&= s.words.replaceAll(LOST, '')
  const { row } = read(s, at)
  const letters = (x: string) => x.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
  const sung = letters(row.cells.filter(said).map(shown).join(''))
  // a verse can stand under the notes and after the music, but one that only shares words with another is new
  const verses = s.verses?.filter((v) => !sung.includes(letters(v))) ?? []
  const typed = parse(s.words ?? verses.join('\n\n'), s.words ? undefined : () => languageOf(verses.join('\n')) ?? 'en')
  const partner = s.words ? common(typed.cells.map(shown), row.cells.map(shown)) : []
  const there = new Set(partner)
  // the text can have another order than the melody
  const others = s.words ? row.cells.filter((_, j) => partner[j] < 0).map(shown) : []
  const once = notesIn(rollOut(s, at, 0, 0)).length
  const first = once ? Math.ceil(row.cells.length / once) * once : 0
  const cells = [...row.cells]
  let gap = ''
  typed.cells.forEach((x, i) => {
    gap += typed.breaks.get(i) ?? ''
    const other = there.has(i) ? -1 : others.indexOf(shown(x))
    if (said(x) && other >= 0) others.splice(other, 1)
    if (there.has(i) || other >= 0) gap = ''
    if (there.has(i) || other >= 0 || !said(x)) return
    if (cells.length === row.cells.length) {
      row.breaks.delete(cells.length)
      if (!gap.includes('\n')) gap = '\n\n'
    }
    while (cells.length < first) cells.push(null)
    if (gap) row.breaks.set(cells.length, gap)
    cells.push(x)
    gap = ''
  })
  const all = { cells, breaks: row.breaks, lost: cells.length }
  save(s, at, cells.length > first && once ? fitted(s, all, first, rollOut(s, at, cells.length * 1.5 + once, 0), languageOf(render(all).text) ?? 'en') : all)
}
/** Gives every time through its words, if the song does not have them yet. */
export function asSung(s: Score): Score {
  const l = voiceWithWords(s)
  // the notes have the further verses too
  if (s.sung) delete s.verses
  if (s.sung || (!l && !s.verses)) return s
  const at = l ?? { part: 0, staff: 0, voice: 0 }
  if (l && s.words) {
    // our own files have the text, which says it all
    const own = structuredClone(s)
    save(own, at, parse(s.words))
    const lyrics = (x: Score) => JSON.stringify(x.parts[at.part].measures.map((m) => m.staves[at.staff][at.voice]?.map((e) => e.lyrics ?? [])))
    if (lyrics(asPrinted(own)) === lyrics(s)) {
      delete s.verses
      return Object.assign(s, own)
    }
  }
  toSungLines(s, at)
  const lines = versesOf(s, at)
  if (lines > 3 || s.verses?.length) s.settings.verses = Math.max(1, lines)
  fillRepeats(s, at, lines)
  addRest(s, at)
  return s
}
