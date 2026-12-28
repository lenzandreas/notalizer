/**
 * All the words of a song as one text, in the order they are sung. The text is kept as it was typed, but the notes have the
 * last say: words that were changed there are changed in the text when it is read again.
 */
import { produce } from 'immer'
import { alreadySplit, kindOf, readWords, sung, versesOf } from './lyrics'
import { passes, type Pass } from './passes'
import { bare, common, heard, tokens, type Word } from './relay'
import { languageOf, type Lang } from './syllables'
import type { Loc, Score } from './types'
import { deal, inLines, joined, keyOf, layWords, letters, voiceWithWords, type Chunk, type Goal } from './verses'

/** A stanza of the text and where it is */
export interface Block {
  title?: string
  raw: string[]
  to: Goal
  /** Where the same words are, if they are not written again */
  of?: Goal
}
export interface SongText {
  text: string
  blocks: Block[]
  /** The text shows the syllables */
  hyphens: boolean
  /** Words that have no note, by the stretch they belong to */
  over: Map<string, number>
  /** Some of them could have one */
  room: boolean
}
const NUMBER = /^\d+\.$/
const written = (blocks: Block[]) =>
  blocks
    .map(({ title, raw }) => (title && NUMBER.test(title) ? [`${title} ${raw[0]}`, ...raw.slice(1)] : [...(title ? [title] : []), ...raw]).join('\n'))
    .join('\n\n')
const wordOf = (w: Word) => bare(w.parts.join(''))
const same = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => bare(x) === bare(b[i]))
const likeness = (a: string[], b: string[]) => {
  const hits = common(a.map(bare), b.map(bare), (x, y) => x === y).filter((i) => i >= 0).length
  return a.length && b.length ? hits / a.length + hits / b.length : 0
}

interface Group {
  to: Goal
  words: Word[]
  /** The words divided into lines */
  lines: () => string[]
  title?: string
  /** There is a free note after the last word */
  room: boolean
  /** The last word is cut off */
  open: boolean
}
/** Everything that stands under the notes and after them, as it is sung */
function groupsOf(s: Score, l: Loc, list: Pass[], hyphens: boolean): Group[] {
  const out: Group[] = []
  const add = (start: number, line: number) => {
    const to = { start, line }
    if (out.some((g) => keyOf(g.to) === keyOf(to))) return
    const { notes, syls, words } = heard(s, list, start, line)
    if (!words.length || !notes.some((n) => n.ev.lyrics?.[line]?.text)) return
    const last = syls[syls.length - 1]
    const section = s.measures[start].section
    const lines = () => inLines(syls.map((x, i) => ({ x, rest: notes[i].rest }))).map((x) => (hyphens ? x.map((y) => y.text + (y.syl === 'begin' || y.syl === 'middle' ? '-' : ' ')).join('').trim() : joined(x)))
    out.push({ to, words, lines, room: !last?.text, open: last?.syl === 'begin' || last?.syl === 'middle', ...(kindOf(section) && { title: `[${section}]` }) })
  }
  for (const p of list) add(p.start, p.line)
  for (let line = 0; line < versesOf(s, l); line++) for (const p of list) add(p.start, line)
  for (const v of s.verses ?? []) {
    const lines = v.split('\n').filter((x) => x.trim())
    if (lines.length) out.push({ to: 'text', words: lines.flatMap(tokens).map((t) => ({ parts: [t], at: [] })), lines: () => lines, room: false, open: false })
  }
  return out
}
/** Changes the lines so that they have the words of the notes. Words at the end that have no note stay: there may be one later. */
function patch(blocks: Block[], g: Group, hyphens: boolean): { changed: boolean; over: number } {
  const places = blocks.flatMap((b, k) => b.raw.flatMap((x, line) => tokens(x).map((token) => ({ k, line, token, text: bare(token) }))))
  const said = g.words.map(wordOf)
  const cut = g.open && said.length > 0
  const partner = common(places, said.map((text, i) => ({ text, i })), (p, w) => p.text === w.text || (cut && w.i === said.length - 1 && p.text.startsWith(w.text)))
  const last = Math.max(-1, ...partner)
  const over = last < 0 ? 0 : Math.max(0, places.length - 1 - last - partner.slice(partner.lastIndexOf(last) + 1).length)
  if (places.length - over === said.length && partner.every((p, i) => p === i)) return { changed: false, over }
  const rows = blocks.map((b) => b.raw.map((): string[] => []))
  const put = (i: number) => rows[places[i].k][places[i].line].push(places[i].token)
  let next = 0
  for (let i = 0; i < g.words.length; ) {
    if (partner[i] >= 0) {
      put(partner[i])
      next = partner[i++] + 1
      continue
    }
    let e = i
    while (e < partner.length && partner[e] < 0) e++
    const end = e < partner.length ? partner[e] : places.length - over
    // in the place of what was there, otherwise after the word before
    for (let n = 0; i < e; i++, n++) {
      const here = places[end > next ? Math.min(next + n, end - 1) : Math.max(0, next - 1)]
      rows[here.k][here.line].push(hyphens ? g.words[i].parts.join('-') : g.words[i].parts.join(''))
    }
  }
  for (let i = places.length - over; i < places.length; i++) put(i)
  blocks.forEach((b, k) => (b.raw = rows[k].map((x) => x.join(' ')).filter(Boolean)))
  return { changed: true, over }
}
/** The text of a voice */
export function openText(s: Score, l: Loc): SongText {
  const owner = voiceWithWords(s)
  const mine = !owner || (owner.part === l.part && owner.staff === l.staff && owner.voice === l.voice)
  const list = passes(s, l)
  const kept = mine ? (s.words ?? '') : ''
  const read = readWords(kept)
  const long = groupsOf(s, l, list, false).flatMap((g) => g.words).filter((w) => w.parts.length > 1)
  const split = new Set(read.stanzas.flat().flatMap(tokens).filter((t) => /\p{L}-\p{L}/u.test(t)).map(bare))
  const hyphens = alreadySplit(kept) || (long.length > 0 && long.filter((w) => split.has(wordOf(w))).length > long.length / 2)
  const groups = groupsOf(mine ? s : { ...s, verses: undefined }, l, list, hyphens)
  let blocks: Block[] = read.stanzas.map((raw, i) => ({ raw: [...raw], to: 'none', ...(read.titles?.[i] && { title: read.titles[i] }) }))
  const over = new Map<string, number>()
  let room = false

  // the best pairs first; a stretch may have several stanzas, and a stanza that is sung again is written once
  const own = groups.map((): Block[] => [])
  const free = groups.map((g) => g.words.map(wordOf))
  const words = blocks.map((b) => b.raw.flatMap(tokens))
  const pairs = blocks.flatMap((_, b) => groups.map((g, k) => ({ b, k, x: likeness(words[b], g.words.map(wordOf)) }))).filter((p) => p.x >= 0.6)
  for (const { b, k, x } of pairs.sort((p, q) => q.x - p.x || p.b - q.b || p.k - q.k)) {
    if (blocks[b].to !== 'none') continue
    const partner = common(words[b].map(bare), free[k], (p, q) => p === q)
    const hits = partner.filter((i) => i >= 0).length
    if (hits / words[b].length + hits / (free[k].length || 1) >= 0.6) {
      blocks[b].to = groups[k].to
      own[k].push(blocks[b])
      free[k] = free[k].filter((_, i) => partner[i] < 0)
    } else if (x >= 1.6) Object.assign(blocks[b], { to: 'same', of: groups[k].to })
  }
  let changed = !kept
  // the text of another song
  if (groups.length && !own.some((x) => x.length)) {
    blocks = []
    changed = true
  }
  let at = 0
  groups.forEach((g, k) => {
    if (own[k].length) {
      own[k].sort((a, b) => blocks.indexOf(a) - blocks.indexOf(b))
      const r = patch(own[k], g, hyphens)
      changed ||= r.changed
      if (r.over) over.set(keyOf(g.to), r.over)
      room ||= r.over > 0 && g.room
      at = blocks.indexOf(own[k][own[k].length - 1]) + 1
    } else {
      const b = { raw: g.lines(), to: g.to, ...(g.title && { title: g.title }) }
      blocks.splice(at++, 0, b)
      own[k].push(b)
      changed = true
    }
  })
  for (const b of blocks) {
    const from = b.of && typeof b.of === 'object' ? own[groups.findIndex((g) => keyOf(g.to) === keyOf(b.of!))] : undefined
    if (from?.length !== 1 || same(b.raw.flatMap(tokens), from[0].raw.flatMap(tokens))) continue
    b.raw = [...from[0].raw]
    changed = true
  }
  blocks = blocks.filter((b) => b.raw.length)
  return { text: changed ? written(blocks) : kept, blocks, hyphens, over, room }
}

export interface Way {
  /** Splits words only where the text has hyphens */
  byHand: boolean
  lang?: Lang
  count: boolean
  under: number
}
/** The language and the splitting that suit a text */
export function wayOf(text: string, was: SongText, o: { split: 'auto' | 'hyphens' | Lang; follow: 'auto' | 'phrases' | 'notes'; under: number; other: Lang }): Way {
  const byHand = o.split === 'hyphens' || (o.split === 'auto' && (alreadySplit(text) || was.hyphens))
  const lang = o.split === 'auto' || o.split === 'hyphens' ? (languageOf(readWords(text).stanzas.flat().join(' ').replace(/-/g, '')) ?? o.other) : o.split
  // whoever writes underscores has counted the notes
  return { byHand, lang, count: o.follow === 'notes' || (o.follow === 'auto' && /(^|\s)_|_(\s|$)/.test(text)), under: o.under }
}
/** Divides a text and decides where its stanzas go. Those that were there already stay where they were. */
export function chunksOf(s: Score, l: Loc, text: string, was: SongText, way: Way): Chunk[] {
  const words = readWords(text)
  const rules = way.byHand ? undefined : way.lang
  const stanzas = words.stanzas.map((x) =>
    x.map((raw) => {
      const list = sung([raw], rules)
      return { text: way.byHand || /_/.test(raw) ? joined(list) : raw, raw, words: list }
    }),
  )
  const dealt = deal(s, passes(s, l), stanzas, { ...words, under: way.under })
  const old = was.blocks
  if (!old.some((b) => b.to !== 'none')) return dealt

  const [now, before] = [words.stanzas.map((x) => x.flatMap(tokens)), old.map((b) => b.raw.flatMap(tokens))]
  let partner = now.map((_, i) => i)
  if (now.length !== before.length) {
    partner = common(before, now, (a, b) => likeness(a, b) >= 1.1)
    // changed stanzas between two that are the same
    for (let i = 0; i < partner.length; i++) {
      if (partner[i] >= 0) continue
      let e = i
      while (e < partner.length && partner[e] < 0) e++
      const [a, b] = [i ? partner[i - 1] + 1 : 0, e < partner.length ? partner[e] : before.length]
      if (b - a === e - i) for (let k = i; k < e; k++) partner[k] = a + k - i
      i = e
    }
  }
  const out: Chunk[] = []
  stanzas.forEach((x, i) => {
    const b = old[partner[i]]
    if (!b) return
    const moved = same(now[i], before[partner[i]]) ? undefined : old.find((o, k) => typeof o.to === 'object' && same(now[i], before[k]))
    out.push({ stanza: i, text: x.map((y) => y.text), raw: x.map((y) => y.raw), words: x.flatMap((y) => y.words), to: b.to, ...(b.to !== 'same' && { from: (moved ?? b).to }) })
  })
  const at = (g: Goal) => out.find((c) => keyOf(c.to) === keyOf(g))
  // a chorus that comes again: it may have been changed the second time, or have lost the first
  for (const c of out) {
    const b = old[partner[c.stanza]]
    if (c.to !== 'same' || typeof b.of !== 'object') continue
    const first = at(b.of)
    if (first && letters(first.raw) === letters(c.raw)) continue
    const mine = !same(now[c.stanza], before[partner[c.stanza]])
    if (!first) Object.assign(c, { to: b.of, from: b.of })
    else if (mine && same(now[first.stanza], before[partner[first.stanza]])) {
      Object.assign(c, { to: b.of, from: b.of })
      Object.assign(first, { to: 'same', from: undefined })
    } else if (mine) c.to = { ...b.of, line: b.of.line + 1 }
  }
  // later verses move up when one is gone
  const lost = old.filter((b): b is Block & { to: { start: number; line: number } } => typeof b.to === 'object' && !at(b.to)).map((b) => b.to)
  for (const g of lost.sort((a, b) => b.line - a.line)) for (const c of out) if (typeof c.to === 'object' && c.to.start === g.start && c.to.line > g.line) c.to = { ...c.to, line: c.to.line - 1 }
  // new ones go where they are dealt to, on a line that is free
  const taken = new Set(out.map((c) => keyOf(c.to)))
  const mineNow = new Set<string>()
  for (const c of dealt) {
    if (partner[c.stanza] >= 0) continue
    let { to } = c
    while (typeof to === 'object' && taken.has(keyOf(to)) && !mineNow.has(keyOf(to))) to = { ...to, line: to.line + 1 }
    if (typeof to === 'object' && to.line >= way.under) to = 'text'
    if (typeof to === 'object') {
      taken.add(keyOf(to))
      mineNow.add(keyOf(to))
    }
    out.push({ ...c, to })
  }
  return out.sort((a, b) => a.stanza - b.stanza)
}
/** Where a stanza can be moved to: a part of the song, into the verse before it there, or out of the notes */
export type Move = { start: number } | { join: number } | 'text' | 'none'
/** The chunks after one of them was moved. The verses of a part keep the order of the text, and those after a gap move up. */
export function moved(chunks: Chunk[], c: Chunk, move: Move): Chunk[] {
  const out = chunks.map((x) => ({ ...x }))
  const at = chunks.indexOf(c)
  const old = c.to
  const inPart = (start: number) => out.flatMap((x, i) => (i !== at && typeof x.to === 'object' && x.to.start === start ? [{ x, i, line: x.to.line }] : []))
  const shift = (start: number, from: number, by: number) => {
    for (const { x, line } of inPart(start)) if (line >= from) x.to = { start, line: line + by }
  }
  if (typeof old === 'object' && !inPart(old.start).some((x) => x.line === old.line)) shift(old.start, old.line, -1)
  if (typeof move === 'string') out[at].to = move
  else if ('join' in move) out[at].to = { start: (old as { start: number }).start, line: move.join }
  else {
    const line = 1 + Math.max(-1, ...inPart(move.start).filter((x) => x.i < at).map((x) => x.line))
    if (inPart(move.start).some((x) => x.line === line)) shift(move.start, line, 1)
    out[at].to = { start: move.start, line }
  }
  return out
}
/** The score with another text. `was` is the text as the score had it; without `keep` all words find their notes anew. */
export function withText(score: Score, l: Loc, text: string, was: SongText, chunks: Chunk[], way: Way, keep = true): Score {
  return produce(score, (d: Score) => {
    layWords(d, passes(d, l), keep ? chunks : chunks.map((c) => ({ ...c, from: undefined })), { ...way, was: was.blocks })
    const { titles } = readWords(text)
    const whole = new Set(chunks.map((c) => c.stanza)).size === chunks.length
    // stanzas that were divided are written that way
    const parts = chunks.map((c, i): Block => ({ raw: c.raw, to: c.to, ...(chunks[i - 1]?.stanza !== c.stanza && titles?.[c.stanza] && { title: titles[c.stanza] }) }))
    d.words = (whole ? text : written(parts)) || undefined
  })
}
/** The text with the syllables as they are under the notes, or without them. Hyphens that belong to a word are longer inside. */
export function withHyphens(s: Score, l: Loc, was: SongText, on: boolean, way: Way): string {
  const list = passes(s, l)
  const blocks = was.blocks.map((b) => ({ ...b, raw: [...b.raw] }))
  const show = (raw: string[], words: Word[]) => {
    let i = 0
    return raw.map((line) =>
      tokens(line).map((t) => {
        const w = words[i++]
        if (!on) return t.replace(/(\p{L})-\s*(?=\p{L})/gu, '$1').replace(/‐/g, '-')
        const own = t.replace(/(\p{L})-(?=\p{L})/gu, '$1‐')
        const parts = w && wordOf(w) === bare(t) ? w.parts : sung([t], way.lang).map((x) => x.text)
        const hold = /_+$/.exec(t)?.[0] ?? ''
        // where the word had a hyphen of its own
        const text = parts.join('-')
        return own.includes('‐') ? own : text + hold
      }).join(' '),
    )
  }
  const used = new Map<string, number>()
  for (const b of blocks) {
    const to = b.to === 'same' ? b.of : b.to
    const all = typeof to === 'object' ? heard(s, list, to.start, to.line).words : []
    const from = b.to === 'same' ? 0 : (used.get(keyOf(b.to)) ?? 0)
    const n = b.raw.flatMap(tokens).length
    if (b.to !== 'same') used.set(keyOf(b.to), from + n)
    b.raw = show(b.raw, all.slice(from, from + n))
  }
  return written(blocks)
}
