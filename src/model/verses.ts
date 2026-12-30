/** Songs with several verses: which note comes next, on which line a word is printed, and the text after the music. */
import { said } from './lyrics'
import { MAX_VERSES, rollOut, versesOf, type Stretch } from './passes'
import { iterVoice } from './score'
import { heardOn, newStanza } from './song-row'
import type { Loc, Score } from './types'

/** The voice that has the words */
export function voiceWithWords(s: Score): Loc | undefined {
  for (let part = 0; part < s.parts.length; part++)
    for (let staff = 0; staff < s.parts[part].clefs.length; staff++)
      for (let voice = 0; voice < 2; voice++) {
        const l = { part, staff, voice }
        for (const { ev } of iterVoice(s, l)) if (ev.lyrics?.some(Boolean)) return l
      }
}

/* ---- from note to note ---- */

/** The lines of words with which a note is sung */
export const linesAt = (s: Score, l: Loc, ev: string, verses = versesOf(s, l)): number[] =>
  rollOut(s, l, verses).flatMap((p) => p.notes.flatMap((n) => (n.ev.id === ev ? [n.line] : []))).sort((a, b) => a - b)
/** The line of words that a note is sung with: the given one if there is such a time through, otherwise the first one */
export function sungLine(s: Score, l: Loc, ev: string, line: number): number {
  const own = linesAt(s, l, ev, MAX_VERSES)
  const heard = heardOn(s, l, ev, line)
  return own.includes(heard) ? heard : (own[0] ?? line)
}
/** The next or previous line of words with which a note is sung */
export function otherLine(s: Score, l: Loc, ev: string, line: number, dir: 1 | -1): number {
  const own = linesAt(s, l, ev, MAX_VERSES)
  return (dir > 0 ? own.find((x) => x > line) : own.findLast((x) => x < line)) ?? line
}
/** How many verses there are if a note is sung with this line of words */
export function versesWith(s: Score, l: Loc, ev: string, line: number): number {
  const p = rollOut(s, l, MAX_VERSES).find((x) => x.notes.some((n) => n.ev.id === ev && n.line === line))
  return Math.max(versesOf(s, l), (p?.round ?? 0) + 1)
}
/** The next note to sing after one with its line of words, as the melody is rolled out, or the one before */
export function nextSung(s: Score, l: Loc, ev: string, line: number, dir: 1 | -1, skip: (id: string) => boolean = () => false): { ev: string; line: number } | undefined {
  const path = rollOut(s, l, versesWith(s, l, ev, line)).flatMap((p) => p.notes.map((n) => ({ ev: n.ev.id, line: n.line })))
  let i = path.findIndex((x) => x.ev === ev && x.line === line)
  if (i < 0) {
    // a tied note without a word: its neighbour in the bar
    const all = [...iterVoice(s, l)].map((x) => x.ev.id)
    const sung = new Set(path.map((x) => x.ev))
    let k = all.indexOf(ev)
    if (k < 0) return
    do k += dir
    while (all[k] && (!sung.has(all[k]) || skip(all[k])))
    return all[k] ? { ev: all[k], line: sungLine(s, l, all[k], line) } : undefined
  }
  do i += dir
  while (path[i] && skip(path[i].ev))
  return path[i]
}
/** The line of words that belongs to a note: that of its ending, otherwise the first */
export const lineAt = (s: Score, m: number): number => (s.measures[m].volta?.[0] ?? 1) - 1

/* ---- as printed ---- */

/** The rows on which lines of words are printed, by event: a second ending that has only words of the second time needs no empty line. */
export function printedLines(s: Score, l: Loc): Map<string, number[]> {
  const list = rollOut(s, l, versesOf(s, l))
  const lines = new Map<string, Set<number>>()
  for (const p of list) {
    if (!p.notes.some((n) => said(n.ev.lyrics?.[n.line]))) continue
    for (const n of p.notes) lines.set(n.ev.id, (lines.get(n.ev.id) ?? new Set()).add(n.line))
  }
  const out = new Map<string, number[]>()
  for (const { ev } of list.flatMap((p) => p.notes)) {
    if (!ev.lyrics || ev.lyrics.length < 2 || out.has(ev.id)) continue
    let free = 0
    out.set(ev.id, ev.lyrics.map((x, v) => (said(x) || lines.get(ev.id)?.has(v) ? v - free : v - free++)))
  }
  return out
}
/** Where the lines of words begin that stand below each other, for each part of the song, and of which verse they are */
function beginnings(s: Score, l: Loc, verses = versesOf(s, l)): { id: string; no: number }[][] {
  const list = rollOut(s, l, verses)
  const firstWord = (p: Stretch) => p.notes.find((n) => !s.measures[n.pos.m].volta && said(n.ev.lyrics?.[n.line]))
  return [...new Set(list.map((p) => p.start))].map((start) => {
    const same = list.filter((p) => p.start === start)
    const once = same.filter((p) => !p.round).length
    // a repeat with the same words is no verse of its own, and neither is one that goes on in the next line of the text
    const own = same.slice(0, once).map((_, i) => {
      const words = same.filter((_p, k) => k % once === i).map(firstWord).find(Boolean)
      const before = words?.ev.lyrics![words.line]!.before
      return !i || (!!words && !(before?.includes('\n') && !newStanza(before) && !/\d/.test(before)))
    })
    const verse = (i: number) => own.slice(0, i + 1).filter(Boolean).length
    return same.flatMap((p, k) => {
      const n = firstWord(p)
      return n && own[k % once] ? [{ id: `${n.ev.id}.${n.line}`, no: p.round * verse(once) + verse(k % once) }] : []
    })
  })
}
/** The number of the last verse under the notes, or of the last one in the first times through the melody */
export const lastVerse = (s: Score, l: Loc, verses?: number): number => Math.max(1, ...beginnings(s, l, verses).flatMap((x) => x.map((y) => y.no)))
/** The numbers of the verses that need one, by event and line: where at least two verses begin together */
export function numbered(s: Score, l: Loc): Map<string, number> {
  const all = beginnings(s, l)
  // some files have the number in the text
  const texts = new Map([...iterVoice(s, l)].flatMap(({ ev }) => (ev.lyrics ?? []).map((x, v): [string, string] => [`${ev.id}.${v}`, x?.text ?? ''])))
  if (all.flat().some(({ id }) => /^\W*\d/.test(texts.get(id)!))) return new Map()
  return new Map(all.flatMap((x) => (x.length > 1 ? x.map(({ id, no }): [string, number] => [id, no]) : [])))
}
/** The text after the music in its verses, with the numbers they were given */
export function versesAfter(s: Score): { no?: number; lines: string[] }[] {
  return stanzasOf(s.after ?? '').map((v) => {
    const [lead, no] = NUMBER.exec(v) ?? ['']
    return { ...(no && { no: Number(no) }), lines: v.slice(lead.length).split('\n').map((x) => x.trim()) }
  })
}
const NUMBER = /^\(?(\d{1,2})\s*[.):]\s*(?=\S)/
export const stanzasOf = (text: string): string[] => text.split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean)
/** A verse for the text after the music. Without a number it gets one, but a part with a name has none. */
export const withNumber = (verse: string, no: number): string => (NUMBER.test(verse) || /^[[(]/.test(verse) ? verse : `${no}. ${verse}`)
