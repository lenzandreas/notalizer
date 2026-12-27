/** Bars that show slashes in place of their notes, to play along freely or in a given rhythm. The notes stay underneath. */
import { beatTicks, durTicks, evTicks, exactDur, isCompound, splitTicks } from './duration'
import { CLEF_MID, pitchFromDia } from './pitch'
import { clefAt, measureLen, measureOffset, meterAt } from './score'
import { PPQ, type Dur, type Ev, type Part, type PartMeasure, type Score, type Slash } from './types'

export const slashAt = (s: Score, part: number, staff: number, m: number): Slash | undefined => s.parts[part]?.measures[m]?.slash?.[staff] ?? undefined

export function putSlash(pm: PartMeasure, staff: number, style: Slash | undefined) {
  if ((pm.slash?.[staff] ?? undefined) === style) return
  const list = pm.staves.map((_, i) => (i === staff ? (style ?? null) : (pm.slash?.[i] ?? null)))
  if (list.some(Boolean)) pm.slash = list
  else delete pm.slash
}
/** One slash for each beat of a bar; half notes are counted in quarters */
export function slashBeats(s: Score, m: number): { tick: number; len: number; dur: Dur }[] {
  const meter = meterAt(s, m)
  const beat = isCompound(meter) ? beatTicks(meter) : Math.min(PPQ, beatTicks(meter))
  const off = measureOffset(s, m)
  const end = off + measureLen(s, m)
  const out: { tick: number; len: number; dur: Dur }[] = []
  for (let p = off; p < end; ) {
    const q = Math.min(end, (Math.floor(p / beat) + 1) * beat)
    const one = exactDur(q - p)
    let tick = p - off
    for (const dur of one ? [one] : splitTicks(p, q - p, meter)) {
      const len = durTicks(dur)
      out.push({ tick, len, dur })
      tick += len
    }
    p = q
  }
  return out
}
/** Id of a slash on the page */
export const slashId = (m: number, part: number, staff: number, i: number) => `sl-${m}-${part}-${staff}-${i}`

/** Whether an event cannot be seen: all under plain slashes, further voices under written rhythms */
const hides = (style: Slash | null | undefined, voice: number) => style === 'beats' || (style === 'rhythm' && voice > 0)
/** Ids of the events that cannot be seen, or whose pitch cannot be seen */
export function hiddenIds(s: Score, pitch = false): Set<string> {
  const out = new Set<string>()
  for (const p of s.parts)
    for (const pm of p.measures) pm.slash?.forEach((style, staff) => pm.staves[staff]?.forEach((v, voice) => (hides(style, voice) || (style && pitch)) && v.forEach((e) => out.add(e.id))))
  return out
}

/** The score as it is printed: slashes stand on the middle line, and nothing leads to notes that cannot be seen. */
export function drawn(s: Score): Score {
  if (!s.parts.some((p) => p.measures.some((pm) => pm.slash))) return s
  const hidden = hiddenIds(s)
  return { ...s, parts: s.parts.map((p, part) => (p.measures.some((pm) => pm.slash) ? { ...p, measures: p.measures.map((pm, m) => ({ ...pm, staves: pm.staves.map((_, staff) => voices(s, p, part, staff, m)) })), spans: p.spans.filter((x) => !hidden.has(x.start) && !hidden.has(x.end)) } : p)) }
}
function voices(s: Score, p: Part, part: number, staff: number, m: number): Ev[][] {
  const pm = p.measures[m]
  const style = pm.slash?.[staff]
  const mid = pitchFromDia(CLEF_MID[clefAt(p, m, staff)])
  if (style === 'beats') {
    const beats = slashBeats(s, m)
    const evs = beats.map((b, i): Ev => ({ id: slashId(m, part, staff, i), dur: b.dur, notes: [{ ...mid, id: slashId(m, part, staff, i) + 'n' }], beam: 'break' }))
    // signs for everyone stay
    let t = 0
    for (const e of pm.staves[staff][0]) {
      const to = evs[beats.findLastIndex((b) => b.tick <= t)]
      if (e.dyn) to.dyn = e.dyn
      if (e.text) to.text = to.text ? `${to.text} ${e.text}` : e.text
      if (e.artics?.includes('fermata')) to.artics = ['fermata']
      t += evTicks(e, measureLen(s, m))
    }
    return [evs]
  }
  const list = style
    ? [pm.staves[staff][0].map((e): Ev => ({ ...e, graces: undefined, notes: e.notes.slice(0, 1).map((n) => ({ ...mid, id: n.id, ...(e.notes.some((x) => x.tie) && { tie: true }) })) }))]
    : pm.staves[staff]
  const next = p.measures[m + 1]?.slash?.[staff]
  // a tie into a bar of another kind has nothing to lead to, and neither has a hyphen before hidden words
  if ((next ?? undefined) === (style ?? undefined)) return list
  return list.map((v) =>
    v.map((e, i) => ({
      ...e,
      ...(i === v.length - 1 && e.notes.some((n) => n.tie) && { notes: e.notes.map(({ tie: _, ...n }) => n) }),
      ...(next === 'beats' && e.lyrics && { lyrics: e.lyrics.map((l, k) => (l && !v.slice(i + 1).some((x) => x.lyrics?.[k]) ? { ...l, syl: l.syl === 'begin' ? 'single' : l.syl === 'middle' ? 'end' : l.syl } : l)) }),
    })),
  )
}

export type SlashMap = (part: number, staff: number, tick: number) => Slash | undefined
/** What is slashed in a range of bars, by ticks from its start; to be taken before the bars change */
export function slashMap(s: Score, from: number, to: number): SlashMap | undefined {
  const bars: { start: number; end: number; m: PartMeasure[] }[] = []
  let start = 0
  for (let m = from; m < to; m++) {
    const end = start + measureLen(s, m)
    bars.push({ start, end, m: s.parts.map((p) => ({ ...p.measures[m] })) })
    start = end
  }
  if (!bars.some((b) => b.m.some((pm) => pm.slash))) return
  return (part, staff, tick) => bars.find((b) => b.start <= tick && tick < b.end)?.m[part].slash?.[staff] ?? undefined
}
/** Slashes the bars again that hold the same music as before; what counts is the middle of a bar. */
export function setSlashMap(s: Score, from: number, to: number, map: SlashMap | undefined, old: (tick: number) => number = (t) => t) {
  if (!map) return
  let start = 0
  for (let m = from; m < to; m++) {
    const len = measureLen(s, m)
    s.parts.forEach((p, part) => p.clefs.forEach((_, staff) => putSlash(p.measures[m], staff, map(part, staff, old(start + len / 2)))))
    start += len
  }
}
