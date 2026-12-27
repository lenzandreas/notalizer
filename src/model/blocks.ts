/** Whole bars of one or several staves, with all their voices: copy, clear and paste them. */
import { evTicks } from './duration'
import { appendMeasures, cleanTies, cloneEvents, copyEvents, pasteAt, putChord, reads, replaceSpan, restsFor, rewritten, rewrittenChord, type Clip } from './edit'
import { fullRest, measureLen, measureOffset, meterAt, staffList, uid, voiceOf } from './score'
import { putSlash } from './slash'
import type { ChordSym, Ev, Score, Slash, Span } from './types'

/** Bars `from`..`to` of the staves `top`..`bottom`, counted from the top of the score; all inclusive */
export interface Bars {
  from: number
  to: number
  top: number
  bottom: number
}
export interface Block {
  /** Length of each bar */
  lens: number[]
  staves: {
    /** [bar][voice] */
    bars: Ev[][][]
    /** Chord names stand above the first staff of a part */
    chords: ChordSym[][]
    spans: Span[]
    slash: (Slash | undefined)[]
    from: Clip['from']
  }[]
  /** The same as a run of notes, which can also begin within a bar */
  line?: Clip
}
const copy = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T

const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i)
const stavesOf = (s: Score, b: Bars) => staffList(s).slice(b.top, b.bottom + 1)

/** Events staff by staff and voice by voice, each voice in the order of time. */
export function barVoices(s: Score, b: Bars): Ev[][] {
  return stavesOf(s, b).flatMap(({ part, staff }) => {
    const voices = Math.max(1, ...range(b.from, b.to).map((m) => s.parts[part].measures[m]?.staves[staff].length ?? 0))
    return range(0, voices - 1).map((voice) => range(b.from, b.to).flatMap((m) => voiceOf(s, { part, staff, voice }, m)))
  }).filter((v) => v.length)
}
export function copyBars(s: Score, b: Bars): Block {
  const all = new Set(barVoices(s, b).flat().map((e) => e.id))
  const staves = stavesOf(s, b).map(({ part, staff }) => {
    const p = s.parts[part]
    const bars = range(b.from, b.to).map((m) => p.measures[m].staves[staff])
    const own = new Set(bars.flat(2).map((e) => e.id))
    return {
      bars: copy(bars),
      chords: staff ? [] : copy(range(b.from, b.to).map((m) => p.measures[m].chords)),
      spans: copy(p.spans.filter((x) => own.has(x.start) && all.has(x.end))),
      slash: range(b.from, b.to).map((m) => p.measures[m].slash?.[staff] ?? undefined),
      from: reads(p),
    }
  })
  const plain = staves.length === 1 && staves[0].bars.every((v) => v.length === 1)
  return {
    lens: range(b.from, b.to).map((m) => measureLen(s, m)),
    staves,
    ...(plain && { line: copyEvents(s, staves[0].bars.flat(2).map((e) => e.id)) }),
  }
}
/** Shows slashes instead of the notes, or the notes again. */
export function slashBars(s: Score, b: Bars, style: Slash | undefined) {
  for (const { part, staff } of stavesOf(s, b)) for (const m of range(b.from, b.to)) putSlash(s.parts[part].measures[m], staff, style)
}
/** Empties the bars; the chord names only go when they are wanted elsewhere. */
export function clearBars(s: Score, b: Bars, chords = false) {
  for (const { part, staff } of stavesOf(s, b)) {
    const p = s.parts[part]
    const gone = new Set<string>()
    for (const m of range(b.from, b.to)) {
      p.measures[m].staves[staff].flat().forEach((e) => gone.add(e.id))
      p.measures[m].staves[staff] = [[fullRest()]]
      putSlash(p.measures[m], staff, undefined)
      if (chords && !staff) p.measures[m].chords = []
    }
    p.spans = p.spans.filter((x) => !gone.has(x.start) && !gone.has(x.end))
    mendTies(s, part, staff, b.from)
  }
}
/** Notes before a bar may have been tied into it. */
function mendTies(s: Score, part: number, staff: number, m: number) {
  const before = s.parts[part].measures[m - 1]?.staves[staff].length ?? 1
  for (let voice = 0; voice < before; voice++) cleanTies(s, { part, staff, voice }, m)
}

/**
 * Replaces the bars from `m` on, beginning with the staff `top`. Returns the bars that were written and how many
 * staves did not fit because the score has no more below.
 */
export function pasteBars(s: Score, m: number, top: number, block: Block): { bars: Bars; left: number } {
  const total = block.lens.reduce((a, b) => a + b, 0)
  let to = m
  for (let t = 0; ; to++) {
    if (to >= s.measures.length) appendMeasures(s, 1)
    t += measureLen(s, to)
    if (t >= total) break
  }
  const fits = to - m + 1 === block.lens.length && block.lens.every((len, k) => len === measureLen(s, m + k))
  const targets = staffList(s).slice(top, top + block.staves.length)
  const ids = new Map<string, string>()
  targets.forEach(({ part, staff }, k) => {
    const src = block.staves[k]
    const p = s.parts[part]
    if (fits)
      src.bars.forEach((voices, i) => {
        p.measures[m + i].staves[staff] = voices.map((v) => {
          const evs = cloneEvents(copy(rewritten(v, src.from, p)))
          v.forEach((e, j) => ids.set(e.id, evs[j].id))
          return evs
        })
        putSlash(p.measures[m + i], staff, src.slash[i])
      })
    else {
      wipe(s, part, staff, m, total)
      const voices = Math.max(...src.bars.map((b) => b.length))
      for (let voice = 0; voice < voices; voice++) {
        const evs = src.bars.flatMap((b, i) => (b[voice]?.length ? b[voice].map((ev) => ({ ev, ticks: evTicks(ev, block.lens[i]) })) : [{ ev: fullRest(), ticks: block.lens[i] }]))
        if (voice && evs.every((x) => !x.ev.notes.length)) continue
        pasteAt(s, { part, staff, voice }, m, 0, { evs: copy(evs), chords: [], from: src.from }, ids)
      }
      if (src.slash.every((x) => x === src.slash[0])) for (const i of range(m, to)) putSlash(p.measures[i], staff, src.slash[0])
    }
    if (!staff && src.chords.some((c) => c.length)) {
      let base = 0
      for (let i = m, t = 0; i <= to; t += measureLen(s, i), i++) s.parts[part].measures[i].chords = s.parts[part].measures[i].chords.filter((c) => t + c.tick >= total)
      src.chords.forEach((list, i) => {
        for (const c of list) {
          let at = m
          let tick = base + c.tick
          while (tick >= measureLen(s, at)) tick -= measureLen(s, at++)
          const { root, kind, bass, voicing } = rewrittenChord(c, src.from, p)
          putChord(s, part, at, tick, { root, kind, ...(bass && { bass }), ...(voicing && { voicing }) })
        }
        base += block.lens[i]
      })
    }
    mendTies(s, part, staff, m)
    for (let voice = 0; voice < s.parts[part].measures[to].staves[staff].length; voice++) cleanTies(s, { part, staff, voice }, to)
  })
  // slurs and hairpins; the old ones of these bars have lost their notes
  targets.forEach(({ part }, k) => {
    const p = s.parts[part]
    const here = new Set(p.measures.flatMap((pm) => pm.staves.flat(2).map((e) => e.id)))
    const fresh = block.staves[k].spans.map((x) => ({ id: uid('s'), kind: x.kind, start: ids.get(x.start) ?? '', end: ids.get(x.end) ?? '' }))
    p.spans = [...p.spans, ...fresh].filter((x) => here.has(x.start) && here.has(x.end))
  })
  return { bars: { from: m, to, top, bottom: top + targets.length - 1 }, left: block.staves.length - targets.length }
}
/** Rests in all voices of a staff for a length of time that need not end with a bar. */
function wipe(s: Score, part: number, staff: number, m: number, total: number) {
  for (let left = total; left > 0; m++) {
    const len = Math.min(left, measureLen(s, m))
    if (len === measureLen(s, m)) {
      s.parts[part].measures[m].staves[staff] = [[fullRest()]]
      putSlash(s.parts[part].measures[m], staff, undefined)
    } else
      for (let voice = s.parts[part].measures[m].staves[staff].length - 1; voice >= 0; voice--)
        if (voiceOf(s, { part, staff, voice }, m).length) replaceSpan(s, { part, staff, voice }, m, 0, len, restsFor(measureOffset(s, m), len, meterAt(s, m)))
    left -= len
  }
}
