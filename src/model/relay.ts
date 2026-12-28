/** Changes words that are under the notes already: what stays the same in the text stays where it is. */
import type { Slot, Sung } from './lyrics'
import { wordsAt } from './lyrics'
import { notesOf, type Pass } from './passes'
import type { Score, Syllable } from './types'

/** A word under the notes: its syllables and the notes they stand on, as places in the row of notes */
export interface Word {
  parts: string[]
  at: number[]
}
export interface Heard {
  notes: Slot[]
  syls: (Syllable | undefined)[]
  words: Word[]
}
const said = (text: string) => /[\p{L}\p{N}]/u.test(text)
/** The words of a line of text as they are typed, with their hyphens and underscores */
export function tokens(line: string): string[] {
  const out: string[] = []
  for (const w of line.replace(/(^|\s)([«„“‹¿¡([])\s+/g, '$1$2').split(/\s+/).filter(Boolean)) {
    const last = out.length - 1
    // marks belong to the word before, “A- ma- zing” is one word
    if (last >= 0 && (!said(w) || /\p{L}[-‐‑]$/u.test(out[last]))) out[last] += ` ${w}`
    else if (said(w)) out.push(w)
  }
  return out
}
/** A word without the marks that only say how it is sung */
export const bare = (token: string) => token.replace(/[-‐‑_\s]/g, '')
const holds = (token: string) => token.replace(/[^_]/g, '').length

/** Which notes stand under the same endings */
export function spansOf(s: Score, notes: Slot[]): number[][] {
  const spans = new Map<string, number[]>()
  notes.forEach((n, i) => {
    const key = s.measures[n.pos.m].volta?.join() ?? ''
    spans.set(key, [...(spans.get(key) ?? []), i])
  })
  return [...spans.values()]
}
/** What is sung with a line of words. Words that are the same as in an earlier line are written there only. */
export function heard(s: Score, list: Pass[], start: number, line: number): Heard {
  const notes = notesOf(list, start, line)
  const syls = notes.map((n) => n.ev.lyrics?.[line] ?? undefined)
  if (syls.some((x) => x?.text))
    for (const span of spansOf(s, notes)) {
      if (span.some((i) => syls[i])) continue
      for (let v = line - 1; v >= 0; v--) {
        if (!span.some((i) => notes[i].ev.lyrics?.[v]?.text)) continue
        for (const i of span) syls[i] = notes[i].ev.lyrics?.[v] ?? undefined
        break
      }
    }
  const words: Word[] = []
  let open = false
  syls.forEach((x, i) => {
    if (!x?.text) return
    x.text.split(/\s+/).filter(Boolean).forEach((part, k) => {
      const last = words[words.length - 1]
      if (last && !said(part)) last.parts[last.parts.length - 1] += ` ${part}`
      else if (last && open && !k && (x.syl === 'middle' || x.syl === 'end')) {
        last.parts.push(part)
        last.at.push(i)
      } else words.push({ parts: [part], at: [i] })
    })
    open = x.syl === 'begin' || x.syl === 'middle'
  })
  return { notes, syls, words }
}
/** For each entry of b its partner in a, or -1: as many as possible, in the same order */
export function common<A, B>(a: A[], b: B[], same: (x: A, y: B) => boolean): number[] {
  const eq = a.map((x) => b.map((y) => same(x, y)))
  const n = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1))
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) n[i][j] = eq[i][j] ? n[i + 1][j + 1] + 1 : Math.max(n[i + 1][j], n[i][j + 1])
  const out = b.map(() => -1)
  for (let i = 0, j = 0; i < a.length && j < b.length; ) {
    if (eq[i][j]) out[j++] = i++
    else if (n[i + 1][j] >= n[i][j + 1]) i++
    else j++
  }
  return out
}
/** Syllables by words */
export function byWord(list: Sung[]): Sung[][] {
  const out: Sung[][] = [[]]
  for (const x of list) {
    out[out.length - 1].push(x)
    if (x.syl === 'end' || x.syl === 'single') out.push([])
  }
  return out.filter((w) => w.length)
}
/** Whether a word is split as before. Without hyphens it does not say how. */
const alike = (before: string, now: string, sung: Sung[], old: Word) => !/[-‐‑]/.test(now) || before.replace(/[‐‑]/g, '-') === now.replace(/[‐‑]/g, '-') || sung.map((x) => bare(x.text)).join('-') === old.parts.map(bare).join('-')
/**
 * Lays changed words. A word with as many syllables as before takes the notes of the old one; more syllables push the words
 * after them on to the next free note. Returns the syllable for each note and how many had no room, or nothing if the old
 * text is not what stands under the notes.
 */
export function relay(old: Heard, before: string[], notes: Slot[], now: string[], sung: Sung[], fit: (notes: Slot[], words: Sung[]) => number[]): { got: (Syllable | undefined)[]; left: number } | undefined {
  const words = byWord(sung)
  // words at the end that had no note are laid like new ones
  if (before.length < old.words.length || now.length !== words.length) return
  before = before.slice(0, old.words.length)
  // the same notes, also if the words come from another line
  const place = new Map(notes.map((n, i) => [n.ev.id, i]))
  const at = old.words.map((w) => w.at.map((i) => place.get(old.notes[i].ev.id) ?? -1))
  const index = now.map((_, j) => j)
  const keep = common(
    before.map((_, i) => i),
    index,
    (i, j) => !at[i].includes(-1) && bare(before[i]) === bare(now[j]) && holds(before[i]) === holds(now[j]) && alike(before[i], now[j], words[j], old.words[i]),
  )
  // words that share a note go together
  for (let again = true; again; ) {
    again = false
    for (let i = 1; i < at.length; i++) {
      if (at[i][0] < 0 || at[i][0] !== at[i - 1][at[i - 1].length - 1]) continue
      const [a, b] = [keep.indexOf(i - 1), keep.indexOf(i)]
      if (a < 0 && b < 0) continue
      if (a >= 0 && b === a + 1) continue
      for (const j of [a, b]) if (j >= 0) keep[j] = -1
      again = true
    }
  }
  const got: (Syllable | undefined)[] = notes.map(() => undefined)
  let left = 0
  let end = -1
  let was = -1
  for (let j = 0; j < now.length; ) {
    if (keep[j] >= 0) {
      was = keep[j]
      old.words[was].at.forEach((o, k) => (got[at[was][k]] = old.syls[o]))
      end = at[was][at[was].length - 1]
      j++
      continue
    }
    let e = j
    while (e < now.length && keep[e] < 0) e++
    const gone = [...new Set(at.slice(was + 1, e < now.length ? keep[e] : at.length).flat())].filter((i) => i > end)
    let row = words.slice(j, e).flat()
    let to: number[]
    if (gone.length === row.length) to = gone
    else
      for (;;) {
        const until = e < now.length ? at[keep[e]][0] : notes.length
        const need = row.reduce((n, x) => n + 1 + x.held, 0)
        const from = gone.length && until - gone[0] >= need ? gone[0] : end + 1
        if (until - from >= need || e === now.length) {
          to = fit(notes.slice(from, until), row).map((i) => (i < 0 ? i : i + from))
          break
        }
        // no room: the next words move as well
        do e++
        while (e < now.length && keep[e] < 0)
        row = words.slice(j, e).flat()
      }
    const r = wordsAt(row, to)
    left += r.left
    for (const [i, x] of r.by) got[i] = x
    end = Math.max(end, ...to)
    if (e < now.length) was = keep[e] - 1
    j = e
  }
  return { got, left }
}
