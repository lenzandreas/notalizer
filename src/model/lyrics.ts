/** Lyrics as text: reads pasted words and puts them under the notes. */
import { parseChord } from './chords'
import { setLyric } from './edit'
import { beatTicks } from './duration'
import { midiOf } from './pitch'
import { iterVoice, meterAt, type Pos } from './score'
import { languageOf, syllables, type Lang } from './syllables'
import { PPQ, type Ev, type Loc, type Score, type SylType, type Syllable } from './types'

/** Lines of words under the notes; any number of verses can follow as text */
export const MAX_VERSES = 20

const HEADING = /^\W*(\d+\s*(st|nd|rd|th|\.)?\s*)?(intro|verse|verso|vers|strophe|estrofa|strofa|couplet|chorus|pre-?chorus|post-?chorus|refrain|refr|kehrvers|ref|estribillo|coro|ritornello|bridge|brücke|pont|puente|interlude|zwischenspiel|solo|instrumental|outro|coda|hook|tag|ending)\b\.?\s*([\divx]+|[a-d])?\s*(\(?x\s*\d+\)?|\(?\d+\s*x\)?)?\s*[:.)\]]*\s*$/i
const isChord = (w: string) => /^[A-H]/.test(w) && !!parseChord(w.replace(/[()|,*]/g, ''))
/** Lines that are no words to sing: headings, rows of chord names, tablature, links */
function silent(line: string): boolean {
  const t = line.trim()
  if (/^[[{(<].*[\]})>]:?$/.test(t) && (HEADING.test(t.slice(1).replace(/[\]})>]:?$/, '')) || /^[[{<]/.test(t))) return true
  if (HEADING.test(t) || /^https?:\/\/\S+$|^www\.\S+$/i.test(t) || /^[A-Ge]?\|?-{3,}|^[-=*_~#\s]{3,}$/.test(t)) return true
  const words = t.split(/[\s|/]+/).filter((w) => w && !/^([-–.%*]+|N\.?C\.?|x?\d+x?)$/i.test(w))
  // “A” or “Am” alone could be a word, “Am7” could not
  return words.length > 0 && words.every(isChord) && (words.length > 1 || /\d|\/|[#♯♭]|^[A-H](m|b)$/.test(t) || /\|/.test(t))
}
export interface Words {
  /** Stanzas of lines, ready to be split */
  stanzas: string[][]
  /** Stanzas had numbers */
  numbered: boolean
  /** What the headings call the stanzas, if there are any */
  heads?: (Kind | undefined)[]
}
export type Kind = 'verse' | 'chorus' | 'pre' | 'post' | 'bridge' | 'end'
const KINDS: [Kind, RegExp][] = [
  ['pre', /^pre/],
  ['post', /^post/],
  ['verse', /^(vers|stro|estro|coupl)/],
  ['chorus', /^(chor|refr|ref$|kehr|estri|coro|rit|hook)/],
  ['bridge', /^(bridge|brück|pont|puente)/],
  ['end', /^(outro|coda|tag|ending)/],
]
/** What a heading stands for, like “Verse 2” or “[Chorus]” */
export function kindOf(heading = ''): Kind | undefined {
  const word = /\p{L}+/u.exec(heading.replace(/\d+\s*(st|nd|rd|th)\b/i, ''))?.[0].toLowerCase()
  return word ? KINDS.find(([, re]) => re.test(word))?.[0] : undefined
}
/** Removes what is not sung from a text as web pages show it. */
export function readWords(text: string): Words {
  const stanzas: string[][] = [[]]
  const heads: (Kind | undefined)[] = []
  let numbered = 0
  const next = () => stanzas[stanzas.length - 1].length && stanzas.push([])
  /** A heading without words under it stands for the words it had before. */
  const again = () => {
    const kind = heads[stanzas.length - 1]
    const old = kind && kind !== 'verse' && !stanzas[stanzas.length - 1].length ? stanzas.findLast((x, i) => x.length && heads[i] === kind) : undefined
    if (old) stanzas[stanzas.length - 1] = [...old]
    next()
  }
  for (const raw of text.normalize('NFC').replace(/[\u200b\u200e\u200f\ufeff\u00ad]/g, '').split(/\r\n|[\r\n\u2028\u2029]/)) {
    let line = raw.replace(/[\s\u00a0]+/g, ' ').trim()
    if (!line) {
      next()
      continue
    }
    // chords within the words: [Am]Hello [G7]world
    const bare = line.replace(/\[([^\]\s]{1,9})\]/g, (all, c: string) => (isChord(c) ? '' : all)).trim()
    if (!bare) continue
    line = bare
    if (silent(line)) {
      if (isChord(line.split(/[\s|]+/).filter(Boolean)[0] ?? '')) continue
      again()
      if (HEADING.test(line.replace(/^[[{(<]|[\]})>]:?$/g, ''))) heads[stanzas.length - 1] = kindOf(line)
      continue
    }
    const no = /^\(?(\d{1,2})\s*[.):]\s*(?=\S)/.exec(line)
    if (no) {
      next()
      numbered++
      line = line.slice(no[0].length)
    }
    line = line.replace(/\s*[([]?\b(x\s?\d{1,2}|\d{1,2}\s?x)\b[)\]]?\s*$/i, '').trim()
    if (line) stanzas[stanzas.length - 1].push(line)
  }
  again()
  if (!stanzas[stanzas.length - 1].length) stanzas.pop()
  return { stanzas, numbered: numbered > 1, ...(heads.some(Boolean) && { heads: stanzas.map((_, i) => heads[i]) }) }
}

/** True when most longer words already come with hyphens. */
export function alreadySplit(text: string): boolean {
  const words = text.split(/\s+/)
  const hyphens = words.filter((w) => /\p{L}-\p{L}/u.test(w) || /^_+$/.test(w)).length
  return hyphens >= 2 && hyphens > words.length * 0.12
}
const types = (parts: string[]): Syllable[] => parts.map((text, i) => ({ text, syl: (parts.length === 1 ? 'single' : i === 0 ? 'begin' : i === parts.length - 1 ? 'end' : 'middle') as SylType }))
/** One entry per note. `null` holds the syllable before it. Without a language, words are split only at their hyphens. */
export function toSyllables(line: string, lang?: Lang): (Syllable | null)[] {
  const out: (Syllable | null)[] = []
  // « bonjour »: an opening mark belongs to the next word
  const words = line.replace(/(^|\s)([«„“‹¿¡([])\s+/g, '$1$2').split(/\s+/).filter(Boolean)
  // “A- ma- zing”: the word goes on
  let open = false
  words.forEach((w, i) => {
    if (/^_+$/.test(w)) return void out.push(...Array<null>(w.length).fill(null))
    const held = /_+$/.exec(w)?.[0].length ?? 0
    w = w.replace(/_+$/, '').replace(/^_+/, '')
    // a dash or quotation mark by itself is not sung
    if (!/[\p{L}\p{N}]/u.test(w)) {
      const last = out[out.length - 1]
      if (last && /^[-–—!?…,.;:»”"]+$/.test(w)) last.text += /^[-–—]/.test(w) ? ` ${w}` : w
      return
    }
    let parts = w.split(/[-‐‑]/).filter(Boolean)
    if (lang) {
      parts = parts.flatMap((p) => syllables(p, lang))
      // belle âme: the weak e is not sung before a vowel
      const [a, b] = [parts[parts.length - 1], words[i + 1] ?? '']
      if (lang === 'fr' && parts.length > 1 && /[^aeiouyé]e$/i.test(a) && /^(h?[aeiouyàâéèêëîïôœæ])/i.test(b) && !/^(haut|hér(os|on)|haine|honte|hiss|huit|onz|hors)/i.test(b)) parts.splice(-2, 2, parts[parts.length - 2] + a)
    }
    const list = types(parts)
    if (open) list[0].syl = list.length > 1 ? 'middle' : 'end'
    open = /\p{L}[-‐‑]$/u.test(w) && words.slice(i + 1).some((x) => /\p{L}/u.test(x))
    const last = list[list.length - 1]
    if (open) last.syl = last.syl === 'single' ? 'begin' : 'middle'
    out.push(...list, ...Array<null>(held).fill(null))
  })
  return out
}
/** The words with visible hyphens, to correct them by hand; reads back the same. */
export function hyphenated(stanzas: string[][], lang: Lang): string {
  const show = (line: string) => {
    let out = ''
    const list = toSyllables(line, lang)
    list.forEach((x, i) => {
      if (!x) return void (out += list[i + 1] === null ? '_' : '_ ')
      const inner = x.syl === 'begin' || x.syl === 'middle'
      out += x.text + (inner ? '-' : '') + (list[i + 1] === null || inner ? '' : ' ')
    })
    return out.trim()
  }
  return stanzas.map((s) => s.map(show).join('\n')).join('\n\n')
}

/** How strongly the words part after a syllable */
const enum Pause {
  none,
  word,
  comma,
  line,
}
export interface Sung extends Syllable {
  pause: Pause
  /** Notes that the text itself holds with underscores */
  held: number
}
/** Lines of words to a row of syllables that remembers where one breathes. */
export function sung(lines: string[], lang?: Lang): Sung[] {
  const out: Sung[] = []
  for (const line of lines) {
    for (const x of toSyllables(line, lang)) {
      if (!x) {
        if (out.length) out[out.length - 1].held++
        continue
      }
      const inner = x.syl === 'begin' || x.syl === 'middle'
      out.push({ ...x, held: 0, pause: inner ? Pause.none : /[.!?;:…][^\p{L}]*$/u.test(x.text) ? Pause.line : /[,–—)][^\p{L}]*$/u.test(x.text) ? Pause.comma : Pause.word })
    }
    if (out.length) out[out.length - 1].pause = Pause.line
  }
  return out
}

/** A note that can take a syllable */
export interface Slot {
  ev: Ev
  pos: Pos
  /** Length in quarters, with ties */
  len: number
  /** Rest before it, in quarters */
  rest: number
  /** Semitones from the note before */
  step: number
  /** 1 under a short slur that began earlier, less under a long one */
  slur: number
  /** 0 on the first beat, 1 on another beat, 2 between beats */
  weak: number
}
/** Notes that take a syllable: no rests and no tied continuations. */
export function singable(s: Score, l: Loc, from?: string): Slot[] {
  const out: Slot[] = []
  const all = [...iterVoice(s, l)]
  const index = new Map(all.map((x, i) => [x.ev.id, i]))
  const slurred = new Float32Array(all.length)
  for (const x of s.parts[l.part].spans) {
    const [a, b] = [index.get(x.start), index.get(x.end)]
    // long slurs mark phrases, short ones a syllable on several notes
    if (x.kind === 'slur' && a !== undefined && b !== undefined) for (let i = a + 1; i <= b; i++) slurred[i] = Math.max(slurred[i], b - a < 6 ? 1 : 0.15)
  }
  let started = !from
  let tied: number[] = []
  let rest = 0
  let last: number | undefined
  all.forEach(({ ev, pos, len }, i) => {
    if (ev.id === from) started = true
    const cont = ev.notes.length > 0 && ev.notes.every((n) => tied.includes(midiOf(n)))
    tied = ev.notes.filter((n) => n.tie).map(midiOf)
    if (!ev.notes.length) rest += len / PPQ
    else if (cont) {
      if (out.length) out[out.length - 1].len += len / PPQ
    } else {
      const top = Math.max(...ev.notes.map(midiOf))
      const beat = beatTicks(meterAt(s, pos.m))
      if (started) out.push({ ev, pos, len: len / PPQ, rest: out.length ? rest : 0, step: last === undefined ? 0 : top - last, slur: slurred[i], weak: pos.tick === 0 ? 0 : pos.tick % beat === 0 ? 1 : 2 })
      last = top
      rest = 0
    }
  })
  return out
}

/** Tuned on half of about 290 real songs, see tests/lyrics-fit.ts. */
export const FIT = {
  /** A word goes on after a rest, words part there without punctuation, with a comma, at the end of a line */
  restIn: -4.5,
  restWord: -0.9,
  restComma: 1.3,
  restLine: 2.5,
  /** The end of a line without a rest */
  lineOn: -0.4,
  /** The note at the end of a line is long, or a long note is within a word */
  lineLong: 1,
  innerLong: -0.25,
  hold: -1.2,
  holdSlur: 1.6,
  slurNew: -2,
  holdSame: -1.8,
  holdLeap: -0.06,
  holdLong: -0.6,
  holdBeat: -0.4,
  /** The accented beginning of a word off the beat */
  beginWeak: -0.2,
  joinWords: -1.3,
  joinInner: -2.5,
  tail: -1.2,
  tailMax: -10,
}
/**
 * Decides which note every syllable begins on. Words follow the phrases of the tune: lines end at rests or on long notes,
 * no word crosses a rest, notes under a slur share a syllable. Finds the best placement of all by dynamic programming.
 * Returns the index of the note for each syllable, or -1 for those that have no room. Two syllables on the same note are sung as one.
 */
export function fitWords(notes: Slot[], text: Sung[], lang?: Lang, w = FIT): number[] {
  // notes held on purpose count like syllables without letters
  const words: (Sung & { mute?: boolean })[] = text.flatMap((x) => [x, ...Array.from({ length: x.held }, () => ({ ...x, text: '', mute: true }))])
  const at = fit(notes, words, lang, w)
  return at.filter((_, i) => !words[i].mute)
}
function fit(notes: Slot[], words: (Sung & { mute?: boolean })[], lang: Lang | undefined, w: typeof FIT): number[] {
  const N = words.length
  const M = notes.length
  if (!N || !M) return words.map(() => -1)
  const median = [...notes.map((n) => n.len)].sort((a, b) => a - b)[M >> 1] || 1
  const long = notes.map((n) => Math.max(-1.5, Math.min(2, Math.log2(n.len / median))))
  // may syllable i share the note of syllable i - 1?
  const join = words.map((x, i) => {
    const p = words[i - 1]
    if (!p || p.mute || x.mute) return -Infinity
    const open = /[aeiouyàèéìíòóùúáâêîôû]$/i.test(p.text) && /^h?[aeiouyàèéìíòóùúáâêîôû]/i.test(x.text)
    if (p.pause === Pause.none) return open ? w.joinInner * 0.5 : w.joinInner
    return p.pause === Pause.word && open && (lang === 'it' || lang === 'es') ? w.joinWords : -Infinity
  })
  const W = N + 1
  // best[i]: i syllables are placed on the notes so far
  let best = new Float64Array(W).fill(-Infinity)
  best[0] = 0
  const back = new Uint8Array(W * M)
  const ends = new Float64Array(M + 1).fill(-Infinity)
  for (let j = 0; j < M; j++) {
    const n = notes[j]
    const now = new Float64Array(W).fill(-Infinity)
    const some = Math.min(1, n.rest * 2)
    const hold =
      j === 0
        ? -Infinity
        : (n.slur ? w.holdSlur * n.slur : 0) + w.hold + (n.rest ? w.restIn * some : 0) + (n.step === 0 ? w.holdSame : w.holdLeap * Math.max(0, Math.abs(n.step) - 2)) + w.holdLong * long[j] + (n.weak < 2 ? w.holdBeat : 0)
    const fresh = (i: number): number => {
      // syllable i begins on note j
      if (i === 0) return j ? -Infinity : 0
      if (words[i].mute) return 0
      const p = words[i - 1]
      let v = w.slurNew * n.slur
      const l = long[j - 1] ?? 0
      if (n.rest) v += some * [w.restIn, w.restWord, w.restComma, w.restLine][p.pause]
      else if (p.pause === Pause.line) v += w.lineOn
      if (p.pause >= Pause.comma) v += w.lineLong * l * (p.pause === Pause.line ? 1 : 0.5)
      else if (p.pause === Pause.none) v += w.innerLong * Math.max(0, l)
      if (words[i].syl === 'begin' && n.weak === 2) v += w.beginWeak
      return v
    }
    for (let i = 1; i <= N; i++) {
      const a = best[i] + hold
      const b = best[i - 1] + fresh(i - 1)
      const c = i > 1 ? best[i - 2] + fresh(i - 2) + join[i - 1] : -Infinity
      const v = Math.max(a, b, c)
      now[i] = v
      back[j * W + i] = v === b ? 1 : v === a ? 0 : 2
    }
    best = now
    ends[j + 1] = best[N]
  }
  // the words may end before the notes do
  let end = -1
  let top = -Infinity
  for (let j = 1; j <= M; j++) {
    const left = M - j
    const v = ends[j] + Math.max(w.tailMax, w.tail * left) + (left && notes[j].rest ? w.restLine : 0)
    if (v > top) [top, end] = [v, j]
  }
  const out = words.map(() => -1)
  let i = N
  if (end < 0) {
    // more words than notes: as many as there is room for
    end = M
    for (i = N; i > 0 && best[i] === -Infinity; ) i--
  }
  for (let j = end - 1; j >= 0 && i > 0; j--) {
    const b = back[j * W + i]
    if (b === 1) out[--i] = j
    else if (b === 2) {
      out[--i] = j
      out[--i] = j
    }
  }
  return out
}
/** One syllable for each note, except where the text holds one with underscores. */
export function countWords(notes: Slot[], words: Sung[]): number[] {
  let j = 0
  return words.map((x) => {
    const at = j < notes.length ? j : -1
    j += 1 + x.held
    return at
  })
}
/** What each note gets, and how many syllables have no room */
export function wordsAt(words: Sung[], at: number[]): { by: Map<number, Syllable>; left: number } {
  let left = 0
  const by = new Map<number, Syllable>()
  words.forEach((x, i) => {
    if (at[i] < 0) return void left++
    const old = by.get(at[i])
    const end = x.syl === 'end' || x.syl === 'single'
    if (!old) by.set(at[i], { text: x.text, syl: x.syl })
    else {
      const start = old.syl === 'begin' || old.syl === 'single'
      by.set(at[i], { text: old.text + (words[i - 1].pause === Pause.none ? '' : ' ') + x.text, syl: start ? (end ? 'single' : 'begin') : end ? 'end' : 'middle' })
    }
  })
  return { by, left }
}
/** Writes the words under the notes; returns how many syllables had no room. */
export function placeWords(s: Score, notes: Slot[], words: Sung[], at: number[], verse: number): number {
  const { by, left } = wordsAt(words, at)
  const last = Math.max(-1, ...by.keys())
  for (let j = 0; j <= last; j++) setLyric(s, notes[j].ev.id, verse, by.get(j) ?? null)
  return left
}
/** Number of verses under a voice */
export const versesOf = (s: Score, l: Loc): number => Math.max(0, ...[...iterVoice(s, l)].map(({ ev }) => ev.lyrics?.length ?? 0))
export function clearVerse(s: Score, l: Loc, verse: number) {
  for (const { ev } of iterVoice(s, l)) if (ev.lyrics?.[verse]) setLyric(s, ev.id, verse, null)
}
export { languageOf }
