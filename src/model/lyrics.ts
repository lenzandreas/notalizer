/** Words of a song: what of a text is sung, how it is split into syllables, and which notes they suit by the melody. */
import { parseChord } from './chords'
import { beatTicks } from './duration'
import { midiOf } from './pitch'
import { iterVoice, meterAt, type Pos } from './score'
import { languageOf, syllables, type Lang } from './syllables'
import { PPQ, type Ev, type Loc, type Score, type Syllable } from './types'

const HEADING = /^\W*(\d+\s*(st|nd|rd|th|\.)?\s*)?(intro|verse|verso|vers|strophe|estrofa|strofa|couplet|chorus|pre-?chorus|post-?chorus|refrain|refr|kehrvers|ref|estribillo|coro|ritornello|bridge|brücke|pont|puente|interlude|zwischenspiel|solo|instrumental|outro|coda|hook|tag|ending)\b\.?\s*([\divx]+|[a-d])?\s*(\(?x\s*\d+\)?|\(?\d+\s*x\)?)?\s*[:.)\]]*\s*$/i
const isChord = (w: string) => /^[A-H]/.test(w) && !!parseChord(w.replace(/[()|,*]/g, ''))
const isLink = (t: string) => /^https?:\/\/\S+$|^www\.\S+$/i.test(t)
/** Lines between the words that are not sung: headings, notes in brackets, rules */
export function isDecoration(line: string): boolean {
  const t = line.trim()
  return !t || HEADING.test(t) || /^[[{<].*[\]}>]:?$/.test(t) || (/^\(.*\):?$/.test(t) && HEADING.test(t.slice(1).replace(/\):?$/, ''))) || /^[-=*~#\s]{3,}$/.test(t) || isLink(t) || isChords(t)
}
/** Rows of chord names or tablature */
function isChords(t: string): boolean {
  if (/^[A-Ge]?\|?-{3,}/.test(t)) return true
  const words = t.split(/[\s|/]+/).filter((w) => w && !/^([-–.%*]+|N\.?C\.?|x?\d+x?)$/i.test(w))
  // “A” or “Am” alone could be a word, “Am7” could not
  return words.length > 0 && words.every(isChord) && (words.length > 1 || /\d|\/|[#♯♭]|^[A-H](m|b)$/.test(t) || /\|/.test(t))
}
/** Takes out what web pages have besides the words: chords, links, how often a line comes */
export const cleanWords = (text: string): string =>
  text
    .normalize('NFC')
    .replace(/[\u200b\u200e\u200f\ufeff\u00ad\u2063]/g, '')
    .replace(/\u00a0/g, ' ')
    .split(/\r\n|[\r\n\u2028\u2029]/)
    .flatMap((raw) => {
      const line = raw.replace(/\[([^\]\s]{1,9})\]/g, (all, c: string) => (isChord(c) ? '' : all)).replace(/\s*[([]?\b(x\s?\d{1,2}|\d{1,2}\s?x)\b[)\]]?\s*$/i, '')
      return isLink(line.trim()) || isChords(line.trim()) || (raw.trim() && !line.trim()) ? [] : [line]
    })
    .join('\n')

/** True when most longer words already come with hyphens. */
export function alreadySplit(text: string): boolean {
  const words = text.split(/\s+/)
  const hyphens = words.filter((w) => /\p{L}-\p{L}/u.test(w) || /^_+$/.test(w)).length
  return hyphens >= 2 && hyphens > words.length * 0.12
}
/** The words of a line; an opening mark belongs to the next word: « bonjour » */
export const split = (line: string): string[] => line.replace(/(^|\s)([«„“‹¿¡([])\s+/g, '$1$2').split(/\s+/).filter(Boolean)
/**
 * One entry per note: a syllable, or `null` for the sign _, a note without a syllable of its own. Without a language, words are
 * split only at their hyphens. A sign may stand within a word (A-_-men), and ‿ joins two words on one note.
 */
export function toSyllables(line: string, langOf?: Lang | ((i: number) => Lang | undefined)): (Syllable | null)[] {
  const out: (Syllable | null)[] = []
  const words = split(line)
  // “A- ma- zing”: the word goes on
  let open = false
  words.forEach((w, i) => {
    if (/^_+$/.test(w)) return void out.push(...Array<null>(w.length).fill(null))
    // a dash or quotation mark by itself is not sung
    if (!/[\p{L}\p{N}&]/u.test(w)) {
      const last = out.findLast(Boolean)
      if (last && /^[-–—!?…,.;:»”"]+$/.test(w)) last.text += /^[-–—]/.test(w) ? ` ${w}` : w
      return
    }
    const lang = w.includes('‿') ? undefined : typeof langOf === 'function' ? langOf(i) : langOf
    let parts: (string | null)[] = w.split(/[-‐‑]/).flatMap((p) => {
      const [, a, text, b] = /^(_*)(.*?)(_*)$/.exec(p)!
      const own = !text ? [] : lang ? syllables(text, lang) : [text.replaceAll('‿', ' ')]
      return [...Array<null>(a.length).fill(null), ...own, ...Array<null>(b.length).fill(null)]
    })
    // belle âme: the weak e is not sung before a vowel
    const [a, b] = [parts[parts.length - 1], words[i + 1] ?? '']
    if (a && lang === 'fr' && parts.length > 1 && parts[parts.length - 2] && /[^aeiouyé]e$/i.test(a) && /^(h?[aeiouyàâéèêëîïôœæ])/i.test(b) && !/^(haut|hér(os|on)|haine|honte|hiss|huit|onz|hors)/i.test(b)) parts = [...parts.slice(0, -2), parts[parts.length - 2] + a]
    const goes = /[-‐‑]_*$/.test(w)
    const last = parts.findLastIndex(Boolean)
    const first = parts.findIndex(Boolean)
    parts.forEach((text, k) => {
      if (!text) return void out.push(null)
      const [begins, ends] = [k === first && !open, k === last && !goes]
      out.push({ text, syl: begins ? (ends ? 'single' : 'begin') : ends ? 'end' : 'middle' })
    })
    open = goes
  })
  return out
}

/** How strongly the words part after a syllable */
const enum Pause {
  none,
  word,
  comma,
  line,
  /** The end of a part of the song */
  part,
}
export interface Sung extends Syllable {
  pause: Pause
  /** Notes that the text itself holds with underscores */
  held: number
}
/** Lines of words to a row of syllables that remembers where one breathes. */
export const sung = (lines: string[], lang?: Lang): Sung[] => breaths(lines.map((x) => toSyllables(x, lang)))
export function breaths(lines: (Syllable | null)[][], parts = new Set<number>()): Sung[] {
  const out: Sung[] = []
  for (const line of lines) {
    for (const x of line) {
      if (!x) {
        if (out.length) out[out.length - 1].held++
        continue
      }
      const inner = x.syl === 'begin' || x.syl === 'middle'
      out.push({ ...x, held: 0, pause: inner ? Pause.none : /[.!?;:…][^\p{L}]*$/u.test(x.text) ? Pause.line : /[,–—)][^\p{L}]*$/u.test(x.text) ? Pause.comma : Pause.word })
    }
    if (out.length) out[out.length - 1].pause = parts.has(out.length - 1) ? Pause.part : Pause.line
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
  /** … if two vowels meet, as in dia-mond */
  joinOpen: -1.25,
  tail: -1.2,
  tailMax: -10,
}
/** The same for a melody of several parts: how what is before suits the beginning of a part, by the pause there */
const PART = { begin: [-7, -3.5, -2, 1, 7], inside: -3, leave: [-20, -12, -9, -6, 0], tail: -2.5 }
/** Where a part of the melody begins, and what it costs to leave it without words, between others or at the end */
export interface PartOf {
  at: number
  cost: number
  end: number
}
/**
 * Decides which note every syllable begins on. Words follow the phrases of the tune: lines end at rests or on long notes,
 * no word crosses a rest, notes under a slur share a syllable. Finds the best placement of all by dynamic programming.
 * With `parts`, words may leave the rest of a part free, or all of it.
 * Returns the index of the note for each syllable, or -1 for those that have no room. Two syllables on the same note are sung as one.
 */
export function fitWords(notes: Slot[], text: Sung[], lang?: Lang, w = FIT, parts?: PartOf[]): number[] {
  // notes held on purpose count like syllables without letters
  const words: (Sung & { mute?: boolean })[] = text.flatMap((x) => [x, ...Array.from({ length: x.held }, () => ({ ...x, text: '', mute: true }))])
  const at = fit(notes, words, lang, w, parts)
  return at.filter((_, i) => !words[i].mute)
}
function fit(notes: Slot[], words: (Sung & { mute?: boolean })[], lang: Lang | undefined, w: typeof FIT, parts?: PartOf[]): number[] {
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
    if (p.pause === Pause.none) return open ? w.joinOpen : w.joinInner
    return p.pause === Pause.word && open && !parts && (lang === 'it' || lang === 'es') ? w.joinWords : -Infinity
  })
  const W = N + 1
  const begins = new Map((parts ?? [{ at: 0, cost: 0, end: 0 }]).map((p) => [p.at, p]))
  // best[i]: i syllables are placed on the notes so far
  let best = new Float64Array(W).fill(-Infinity)
  best[0] = 0
  const back = new Uint8Array(W * M)
  // the best place to leave the part, for each number of syllables, and where a part was left before the note
  const left = new Float64Array(W)
  const leftAt = new Int32Array(W)
  const jumps = new Map<number, Int32Array>()
  const starts = [...begins.keys(), M]
  for (let j = 0; j <= M; j++) {
    const cost = begins.get(j)
    if (cost !== undefined || j === M) {
      if (j) {
        const jump = new Int32Array(W).fill(-1)
        for (let i = 0; i <= N; i++) if (left[i] > best[i]) [best[i], jump[i]] = [left[i], leftAt[i]]
        jumps.set(j, jump)
      }
      if (j === M) break
      // the whole part has no words; behind the last word that matters little
      for (let i = 0; i <= N; i++) [left[i], leftAt[i]] = [best[i] - (!parts ? Infinity : i === N ? cost!.end : cost!.cost - (i ? PART.leave[words[i - 1].pause] : 0)), j]
    } else {
      const free = starts.find((x) => x > j)! - j
      const rest = notes[j].rest ? w.restLine : 0
      for (let i = 1; i <= N; i++) {
        const v = best[i] + rest + (i < N ? PART.tail * free + PART.leave[words[i - 1].pause] : Math.max(w.tailMax, w.tail * free))
        if (v > left[i] && (parts || i === N)) [left[i], leftAt[i]] = [v, j]
      }
    }
    const n = notes[j]
    const now = new Float64Array(W).fill(-Infinity)
    const some = Math.min(1, n.rest * 2)
    const part = !!parts && j > 0 && cost !== undefined
    const hold =
      j === 0
        ? -Infinity
        : (n.slur ? w.holdSlur * n.slur : 0) + w.hold + (part ? w.restIn : n.rest ? w.restIn * some : 0) + (n.step === 0 ? w.holdSame : w.holdLeap * Math.max(0, Math.abs(n.step) - 2)) + w.holdLong * long[j] + (n.weak < 2 ? w.holdBeat : 0)
    const fresh = (i: number): number => {
      // syllable i begins on note j
      if (i === 0) return j && !part ? -Infinity : 0
      if (words[i].mute) return 0
      const { pause } = words[i - 1]
      const line = Math.min(pause, Pause.line)
      let v = w.slurNew * n.slur
      const l = long[j - 1] ?? 0
      if (part) v += PART.begin[pause]
      else if (n.rest) v += some * [w.restIn, w.restWord, w.restComma, w.restLine][line]
      else if (line === Pause.line) v += w.lineOn
      if (!part && pause === Pause.part) v += PART.inside
      if (pause >= Pause.comma) v += w.lineLong * l * (line === Pause.line ? 1 : 0.5)
      else if (pause === Pause.none) v += w.innerLong * Math.max(0, l)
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
  }
  const out = words.map(() => -1)
  // more words than notes: as many as there is room for
  let i = N
  while (i > 0 && best[i] === -Infinity) i--
  for (let j = M; j > 0 && i > 0; ) {
    // several parts one after the other can be without words
    for (let k; (k = jumps.get(j)?.[i] ?? -1) >= 0; ) j = k
    if (!j) break
    const b = back[--j * W + i]
    if (b === 1) out[--i] = j
    else if (b === 2) {
      out[--i] = j
      out[--i] = j
    }
  }
  return out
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
export { languageOf }
