import { mod, nameOf, pcOf, spellPc, transposeName } from './pitch'
import type { ChordSym, Step, Voicing } from './types'

export type ChordName = Pick<ChordSym, 'root' | 'kind' | 'bass'>

interface Quality {
  /** Canonical suffix */
  kind: string
  /** Semitones above the root, most important first is not implied */
  tones: number[]
  /** Tones that may be left out on guitar */
  optional?: number[]
  /** MusicXML kind value + degrees */
  xml: string
  alt?: string[]
}
export const QUALITIES: Quality[] = [
  { kind: '', tones: [0, 4, 7], xml: 'major', alt: ['maj', 'M', 'dur', 'major'] },
  { kind: 'm', tones: [0, 3, 7], xml: 'minor', alt: ['min', '-', 'mi', 'minor', 'moll'] },
  { kind: '7', tones: [0, 4, 7, 10], optional: [7], xml: 'dominant', alt: ['dom7', 'dom'] },
  { kind: 'maj7', tones: [0, 4, 7, 11], optional: [7], xml: 'major-seventh', alt: ['M7', 'Δ', 'Δ7', '△', '△7', 'ma7', 'j7', 'major7'] },
  { kind: 'm7', tones: [0, 3, 7, 10], optional: [7], xml: 'minor-seventh', alt: ['min7', '-7', 'mi7'] },
  { kind: 'dim', tones: [0, 3, 6], xml: 'diminished', alt: ['°', 'o', 'mb5', 'm(b5)'] },
  { kind: 'dim7', tones: [0, 3, 6, 9], xml: 'diminished-seventh', alt: ['°7', 'o7'] },
  { kind: 'm7♭5', tones: [0, 3, 6, 10], xml: 'half-diminished', alt: ['ø', 'ø7', 'm7(b5)', '-7b5', 'min7b5', 'Ø', 'Ø7'] },
  { kind: 'aug', tones: [0, 4, 8], xml: 'augmented', alt: ['+', '(#5)', '#5'] },
  { kind: '7♯5', tones: [0, 4, 8, 10], xml: 'augmented-seventh', alt: ['+7', '7+', 'aug7', '7(#5)'] },
  { kind: 'sus4', tones: [0, 5, 7], xml: 'suspended-fourth', alt: ['sus', '4'] },
  { kind: 'sus2', tones: [0, 2, 7], xml: 'suspended-second', alt: ['2'] },
  { kind: '7sus4', tones: [0, 5, 7, 10], optional: [7], xml: 'dominant', alt: ['7sus', 'sus7', '7(sus4)'] },
  { kind: '5', tones: [0, 7], xml: 'power', alt: ['no3', '(no3)'] },
  { kind: '6', tones: [0, 4, 7, 9], optional: [7], xml: 'major-sixth', alt: ['maj6', 'M6'] },
  { kind: 'm6', tones: [0, 3, 7, 9], optional: [7], xml: 'minor-sixth', alt: ['min6', '-6'] },
  { kind: '6/9', tones: [0, 4, 7, 9, 2], optional: [7], xml: 'major-sixth', alt: ['69', '6(9)'] },
  { kind: 'add9', tones: [0, 4, 7, 2], optional: [7], xml: 'major', alt: ['add2', '(add9)', 'maj(add9)'] },
  { kind: 'm(add9)', tones: [0, 3, 7, 2], optional: [7], xml: 'minor', alt: ['madd9', 'madd2'] },
  { kind: '9', tones: [0, 4, 7, 10, 2], optional: [7, 0], xml: 'dominant-ninth', alt: [] },
  { kind: 'maj9', tones: [0, 4, 7, 11, 2], optional: [7, 0], xml: 'major-ninth', alt: ['M9', 'ma9', 'Δ9'] },
  { kind: 'm9', tones: [0, 3, 7, 10, 2], optional: [7, 0], xml: 'minor-ninth', alt: ['min9', '-9'] },
  { kind: '7♭9', tones: [0, 4, 7, 10, 1], optional: [7, 0], xml: 'dominant', alt: ['7(b9)', '7-9'] },
  { kind: '7♯9', tones: [0, 4, 7, 10, 3], optional: [7], xml: 'dominant', alt: ['7(#9)', '7+9'] },
  { kind: '7♭5', tones: [0, 4, 6, 10], xml: 'dominant', alt: ['7(b5)', '7-5'] },
  { kind: '7♯11', tones: [0, 4, 7, 10, 6], optional: [7], xml: 'dominant', alt: ['7(#11)'] },
  { kind: '11', tones: [0, 7, 10, 2, 5], optional: [7, 0, 2], xml: 'dominant-11th', alt: ['9sus4', '9sus'] },
  { kind: 'm11', tones: [0, 3, 7, 10, 2, 5], optional: [7, 0, 2], xml: 'minor-11th', alt: ['min11', '-11'] },
  { kind: '13', tones: [0, 4, 7, 10, 2, 9], optional: [7, 0, 2], xml: 'dominant-13th', alt: [] },
  { kind: 'maj13', tones: [0, 4, 7, 11, 2, 9], optional: [7, 0, 2], xml: 'major-13th', alt: ['M13'] },
  { kind: 'm(maj7)', tones: [0, 3, 7, 11], optional: [7], xml: 'major-minor', alt: ['mM7', 'mMaj7', 'm(M7)', 'mmaj7', 'min(maj7)', '-Δ7', '-Δ'] },
]
const plain = (k: string) => k.replaceAll('♭', 'b').replaceAll('♯', '#').replace(/\s/g, '')
const LOOKUP = new Map<string, Quality>()
for (const q of QUALITIES) for (const a of [q.kind, ...(q.alt ?? [])]) if (!LOOKUP.has(plain(a))) LOOKUP.set(plain(a), q)

export const qualityOf = (kind: string): Quality | undefined => LOOKUP.get(plain(kind))
export const qualityByXml = (xml: string) => QUALITIES.find((q) => q.xml === xml)

const accOf = (s: string | undefined) => (!s ? 0 : /[#♯]/.test(s) ? 1 : -1)
/** Parses "Am7", "F#m7b5/E", "B♭maj7", "Csus4" … Returns undefined when it does not look like a chord. */
export function parseChord(text: string): ChordName | undefined {
  const t = text.trim().replaceAll('♮', '')
  const m = /^([A-Ga-gH])([#♯b♭]?)(.*?)(?:\/([A-GH])([#♯b♭]?))?$/.exec(t)
  if (!m) return
  let [, r, acc, kind, b, bacc] = m
  const step = (r.toUpperCase() === 'H' ? 'B' : r.toUpperCase()) as Step
  const q = qualityOf(kind)
  if (!q) return
  const out: ChordName = { root: { step, alter: accOf(acc) }, kind: q.kind }
  if (b) out.bass = { step: (b === 'H' ? 'B' : b) as Step, alter: accOf(bacc) }
  return out
}
export const chordLabel = (c: ChordName) => nameOf(c.root) + c.kind + (c.bass ? '/' + nameOf(c.bass) : '')
export const sameChord = (a: ChordName, b: ChordName) => chordLabel(a) === chordLabel(b)

export function chordPcs(c: ChordName): number[] {
  const root = pcOf(c.root)
  return (qualityOf(c.kind)?.tones ?? [0, 4, 7]).map((t) => mod(root + t, 12))
}
/** Chord as fingered with a capo: sounding A with capo 2 is played as G. */
export function capoChord<T extends ChordName>(c: T, capo: number): T {
  if (!capo) return c
  const root = spellPc(pcOf(c.root) - capo, capo > 0 ? 1 : 0)
  if (!c.bass) return { ...c, root }
  const iv = mod(pcOf(c.bass) - pcOf(c.root), 12)
  return { ...c, root, bass: spellPc(pcOf(root) + iv, 1) }
}
export const transposeChord = (c: ChordName, dia: number, chrom: number): ChordName => ({
  root: transposeName(c.root, dia, chrom),
  kind: c.kind,
  ...(c.bass && { bass: transposeName(c.bass, dia, chrom) }),
})

// ---------- playback ----------
/** Close voicing around middle C with the bass note below. */
export function chordMidi(c: ChordName): number[] {
  const pcs = chordPcs(c)
  const bassPc = c.bass ? pcOf(c.bass) : pcs[0]
  const bass = 40 + mod(bassPc - 40, 12)
  const upper = pcs.filter((_, i) => i || pcs.length < 4).map((p) => 55 + mod(p - 55, 12))
  return [bass, ...new Set(upper)].sort((a, b) => a - b)
}

// ---------- fretboard ----------
export const TUNINGS = { guitar: [40, 45, 50, 55, 59, 64], ukulele: [67, 60, 64, 69] }
/** Familiar open shapes; everything else is generated. */
const OPEN: Record<string, string> = {
  C: 'x32010', D: 'xx0232', E: '022100', G: '320003', A: 'x02220', F: '133211', Am: 'x02210', Dm: 'xx0231', Em: '022000',
  C7: 'x32310', D7: 'xx0212', E7: '020100', G7: '320001', A7: 'x02020', B7: 'x21202', Am7: 'x02010', Dm7: 'xx0211', Em7: '020000',
  Cmaj7: 'x32000', Dmaj7: 'xx0222', Emaj7: '021100', Fmaj7: 'xx3210', Gmaj7: '320002', Amaj7: 'x02120', Cadd9: 'x32030', Gadd9: '320203',
  Asus4: 'x02230', Asus2: 'x02200', Dsus4: 'xx0233', Dsus2: 'xx0230', Esus4: '022200', Csus4: 'x33011', Gsus4: '330013', C6: 'x32210', D6: 'xx0202', G6: '320000', A6: 'x02222', E6: '022120',
  'D/F♯': '200232', 'G/B': 'x20003', 'C/G': '332010', 'C/E': '032010', 'Am/G': '302210', 'C/B': 'x22010', 'D/A': 'x00232', 'Em/D': 'xx0000',
}
/** Movable shapes with the root on the open E, A or D string, as most players know them. */
const MOVABLE: Record<string, string[]> = {
  '': ['022100', 'x02220'], m: ['022000', 'x02210'], '7': ['020100', 'x02020'], m7: ['020000', 'x02010'], maj7: ['0x110x', 'x02120'],
  sus4: ['022200', 'x02230'], sus2: ['x02200'], '7sus4': ['020200', 'x02030'], '6': ['0x212x', 'x02222'], m6: ['0x202x', 'x02212'], '5': ['022xxx', 'x022xx'],
  'm7♭5': ['x0101x'], dim7: ['xx0101'], '9': ['x32333'], m9: ['x31333'], '7♯9': ['x3234x'], '13': ['0x0122'], 'm(maj7)': ['021000', 'x02110'],
}
const toFrets = (s: string) => [...s].map((c) => (c === 'x' ? -1 : +c))

/** Playable voicings, best first. */
export function voicings(c: ChordName, strings: number[] = TUNINGS.guitar, max = 8): Voicing[] {
  const pcs = chordPcs(c)
  const q = qualityOf(c.kind)
  const root = pcs[0]
  const bass = c.bass ? pcOf(c.bass) : root
  const allowed = new Set([...pcs, bass])
  const must = pcs.filter((_, i) => !q?.optional?.includes(q.tones[i]))
  const uke = strings.length === 4
  // the usual shapes, moved along with strings that are all tuned down alike; a low string more is not played
  const extra = strings.length - TUNINGS.guitar.length
  const by = strings.at(-1)! - TUNINGS.guitar.at(-1)!
  const usual = (frets: number[]) => [...Array<number>(Math.max(0, extra)).fill(-1), ...frets]
  const alike = extra >= 0 && TUNINGS.guitar.every((o, i) => strings[i + extra] === o + by)
  const open = OPEN[chordLabel(capoChord(c, by))]
  const known = open && extra >= 0 ? usual(toFrets(open)) : undefined
  const found = new Map<string, { frets: number[]; cost: number }>()
  for (let base = 1; base <= (uke ? 9 : 11); base++) {
    const opts = strings.map((open) => {
      const o: number[] = uke && pcs.length > 2 ? [] : [-1]
      if (allowed.has(open % 12)) o.push(0)
      for (let f = base; f < base + 4; f++) if (allowed.has((open + f) % 12)) o.push(f)
      return o
    })
    const cur: number[] = []
    const walk = (i: number) => {
      if (i === strings.length) {
        const cost = rate(cur)
        if (cost < 100) found.set(cur.join(), { frets: [...cur], cost })
        return
      }
      for (const f of opts[i]) {
        // muted strings only at the edges
        if (f === -1 && i > 0 && cur[i - 1] !== -1 && i < strings.length - 2) continue
        if (f !== -1 && i > 0 && cur[i - 1] === -1 && cur.some((x) => x >= 0)) continue
        cur.push(f)
        walk(i + 1)
        cur.pop()
      }
    }
    walk(0)
  }
  function rate(fr: number[]): number {
    const on = fr.map((f, i) => (f < 0 ? -1 : strings[i] + f)).filter((x) => x >= 0)
    if (on.length < (pcs.length < 3 ? 3 : 4)) return 999
    const have = new Set(on.map((x) => x % 12))
    let cost = must.filter((p) => !have.has(p)).length * 100
    cost += (pcs.length - pcs.filter((p) => have.has(p)).length) * 3
    if (!uke && on[0] % 12 !== bass) return 999
    const pressed = fr.filter((f) => f > 0)
    if (pressed.length) {
      const lo = Math.min(...pressed)
      const hi = Math.max(...pressed)
      const first = fr.findIndex((f) => f === lo)
      const barre = pressed.filter((f) => f === lo).length > 1 && !fr.slice(first).includes(0)
      const fingers = barre ? 1 + pressed.filter((f) => f > lo).length : pressed.length
      if (fingers > 4) return 999
      cost += (hi - lo) * 2 + fingers + lo * 0.9 + (barre ? 0.5 : 0)
      // open strings between fretted ones are awkward away from the nut and hard to memorise
      const last = fr.findLastIndex((f) => f > 0)
      const inner = fr.filter((f, i) => f === 0 && i > fr.findIndex((x) => x > 0) && i < last).length
      cost += inner * (uke ? 1 : 3)
      if (fr.includes(0) && lo > 3) cost += 9
      if (hi - lo === 3) cost += 2
    }
    cost += (strings.length - on.length) * 1.6
    // on strings tuned as usual the usual shape comes easier
    if (known?.every((f, i) => f === fr[i] && (f < 0 || strings[i] === TUNINGS.guitar[i - extra] + by))) cost -= 2
    // a doubled third sounds muddy
    if (q && q.tones.length === 3 && on.filter((x) => x % 12 === pcs[1]).length > 1) cost += 2
    return cost
  }
  const list = [...found.values()].sort((a, b) => a.cost - b.cost).map((x) => x.frets)
  if (alike && known) list.unshift(known)
  else if (alike && !c.bass) {
    const shapes = (MOVABLE[c.kind] ?? []).map((sh) => {
      const f = toFrets(sh)
      const i = f.findIndex((x) => x >= 0)
      const lowest = Math.min(...f.filter((x) => x >= 0))
      const shift = mod(root - strings[i + extra] - f[i] + lowest, 12) - lowest
      return usual(f.map((x) => (x < 0 ? x : x + shift)))
    })
    list.unshift(...shapes.sort((a, b) => Math.max(...a) - Math.max(...b)))
  }
  const out: Voicing[] = []
  for (const f of list) {
    // skip near duplicates that only differ in a muted outer string
    if (out.some((o) => o.frets.every((x, i) => x === f[i] || x < 0 || f[i] < 0))) continue
    out.push({ frets: f })
    if (out.length >= max) break
  }
  return out
}
export const voicingFor = (c: ChordSym, strings: number[], capo = 0): Voicing | undefined => {
  if (c.voicing && c.voicing.frets.length === strings.length) return c.voicing
  const key = `${strings}|${chordLabel(capoChord(c, capo))}`
  if (!cache.has(key)) cache.set(key, voicings(capoChord(c, capo), strings, 1)[0])
  return cache.get(key)
}
const cache = new Map<string, Voicing | undefined>()

/** Barre as [fret, fromString, toString] when several strings share the lowest fret. */
export function barreOf(v: Voicing): [number, number, number] | undefined {
  const pressed = v.frets.filter((f) => f > 0)
  if (pressed.length < 3) return
  const lo = Math.min(...pressed)
  const a = v.frets.indexOf(lo)
  const b = v.frets.lastIndexOf(lo)
  if (b - a < 2 || v.frets.slice(a, b + 1).some((f) => f <= 0)) return
  if (pressed.length <= 4 && (pressed.filter((f) => f === lo).length < 3 || v.frets.includes(0))) return
  return [lo, a, b]
}
/** Names the chord formed by a set of MIDI notes (lowest first), if recognisable. */
export function nameNotes(midi: number[], fifths = 0): ChordName | undefined {
  if (!midi.length) return
  const pcs = [...new Set(midi.map((m) => mod(m, 12)))]
  const bass = mod(Math.min(...midi), 12)
  let best: { c: ChordName; cost: number } | undefined
  for (const root of pcs)
    for (const q of QUALITIES) {
      const t = q.tones.map((x) => mod(root + x, 12))
      if (pcs.some((p) => !t.includes(p))) continue
      const missing = t.filter((p) => !pcs.includes(p))
      if (missing.some((p) => !q.optional?.includes(mod(p - root, 12)))) continue
      const cost = missing.length * 2 + (root === bass ? 0 : 3) + q.tones.length * 0.1
      if (!best || cost < best.cost) best = { c: { root: spellPc(root, fifths), kind: q.kind, ...(root !== bass && { bass: spellPc(bass, fifths) }) }, cost }
    }
  return best?.c
}
