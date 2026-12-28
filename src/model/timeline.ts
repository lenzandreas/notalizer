/** Unrolls repeats and turns the score into timed events for playback, MIDI and audio export. */
import { chordMidi, transposeChord } from './chords'
import { beatTicks, evTicks, isCompound, tempoUnit } from './duration'
import { heardAt, isHeard } from './heard'
import { drumOf, midiOf, SPOKEN } from './pitch'
import { measureLen, measureOffset, meterAt } from './score'
import { landings, tabKind } from './tab'
import { PPQ, type Ev, type Note, type Part, type Score } from './types'

export interface PlayNote {
  t: number
  dur: number
  midi: number
  vel: number
  /** Part index; -1 = chord accompaniment */
  part: number
  id?: string
  /** A click on the drum channel that stands for a spoken note */
  spoken?: true
}
export interface Slot {
  /** Measure index */
  m: number
  t: number
  dur: number
  /** Playback tick at the start */
  tick: number
  len: number
  /** Times of the recording, if the bar follows it */
  heard?: number[]
}
export interface Beat {
  t: number
  strong: boolean
}
export interface Timeline {
  notes: PlayNote[]
  slots: Slot[]
  beats: Beat[]
  /** Event onsets for the cursor, sorted by time */
  duration: number
  /** Where the recording runs through: from `t` to `end` it plays from `rec` on */
  runs: { t: number; end: number; rec: number }[]
  /** Slides and bends: how many semitones a part sounds higher from a time on */
  wheel: { t: number; part: number; by: number }[]
}

/** Order in which measures are played. */
export function playOrder(s: Score): number[] {
  const M = s.measures
  const out: number[] = []
  let i = 0
  let start = 0
  let pass = 1
  let jumped: '' | 'fine' | 'coda' | 'plain' = ''
  const limit = M.length * 12 + 100
  while (i < M.length && out.length < limit) {
    const info = M[i]
    if (info.repeatStart && i !== start) {
      start = i
      pass = 1
    }
    if (info.volta && !info.volta.includes(jumped ? Math.max(pass, voltaMax(s, i)) : pass)) {
      // skip the whole ending
      const v = info.volta.join()
      const from = i
      while (i < M.length && M[i].volta?.join() === v && (i === from || !M[i - 1].repeatEnd)) i++
      continue
    }
    out.push(i)
    if (jumped === 'coda' && info.jump === 'toCoda') {
      const c = M.findIndex((x, k) => k > i && x.jump === 'coda')
      if (c >= 0) {
        i = c
        jumped = 'plain'
        start = i
        pass = 1
        continue
      }
    }
    if (jumped === 'fine' && info.jump === 'fine') break
    // a third ending is played although the repeat before it does not say how often
    if (info.repeatEnd && !jumped && (pass < info.repeatEnd || (info.volta && endings(s, i).includes(pass + 1)))) {
      pass++
      i = start
      continue
    }
    if (info.repeatEnd) {
      // later endings of the same section still need the pass count
      if (!M[i + 1]?.volta) {
        start = i + 1
        pass = 1
      }
    } else if (info.volta && !M[i + 1]?.volta) {
      start = i + 1
      pass = 1
    }
    if (info.jump && !jumped && /^(dc|ds)/.test(info.jump)) {
      const target = info.jump.startsWith('ds') ? M.findIndex((x) => x.jump === 'segno') : 0
      jumped = info.jump.endsWith('Fine') ? 'fine' : info.jump.endsWith('Coda') ? 'coda' : 'plain'
      i = Math.max(0, target)
      start = i
      pass = 1
      continue
    }
    i++
  }
  return out
}
/** The numbers of all endings that stand together */
const endings = (s: Score, i: number): number[] => {
  let k = i
  while (k > 0 && s.measures[k - 1].volta) k--
  const out: number[] = []
  while (s.measures[k]?.volta) out.push(...s.measures[k++].volta!)
  return out
}
const voltaMax = (s: Score, i: number) => Math.max(1, ...endings(s, i))

const DYN = { ppp: 0.25, pp: 0.35, p: 0.47, mp: 0.58, mf: 0.7, f: 0.82, ff: 0.92, fff: 1 }

const STEPS = Object.values(DYN)
/** An event when it is played */
interface Played {
  t: number
  end: number
  m: number
  ev: Ev
  silent: boolean
}
interface Voice {
  staff: number
  voice: number
  events: Played[]
}
/**
 * How loud a part is at a time. Dynamics count for the whole part, but staves and voices that have their own at the same
 * time follow those. Hairpins lead to the dynamic at their end, or one step up or down.
 */
function loudness(p: Part, voices: Voice[]): (t: number, staff: number, voice: number) => number {
  interface Turn {
    t: number
    staff: number
    voice: number
    level: number
    /** Goes on to change until then */
    until?: { t: number; level: number }
  }
  const same = (a: number, b: number) => Math.abs(a - b) < 1e-6
  const turns: Turn[] = voices.flatMap(({ staff, voice, events }) => events.flatMap((e) => (e.ev.dyn ? [{ t: e.t, staff, voice, level: DYN[e.ev.dyn] }] : [])))
  const at = (t: number, staff: number, voice: number) => {
    const last = turns.reduce((a, x) => (x.t < t + 1e-6 && x.t > a ? x.t : a), -Infinity)
    const now = turns.filter((x) => same(x.t, last))
    const turn = now.findLast((x) => x.staff === staff && x.voice === voice) ?? now.findLast((x) => x.staff === staff) ?? now[now.length - 1]
    if (!turn) return DYN.mf
    const { until, level } = turn
    return until ? level + (until.level - level) * Math.min(1, (t - turn.t) / (until.t - turn.t)) : level
  }
  const hairpins = p.spans
    .filter((x) => x.kind !== 'slur')
    .flatMap((x) =>
      voices.flatMap(({ staff, voice, events }) => {
        const ends = events.filter((e) => e.ev.id === x.end)
        return events.flatMap((e) => {
          const end = e.ev.id === x.start && ends.find((q) => q.t > e.t)
          return end ? [{ staff, voice, up: x.kind === 'cresc', t: e.t, end }] : []
        })
      }),
    )
    .sort((a, b) => a.t - b.t)
  for (const { staff, voice, up, t, end } of hairpins) {
    const level = at(t, staff, voice)
    const goal = turns.filter((x) => !x.until && (same(x.t, end.t) || same(x.t, end.end)) && (up ? x.level > level : x.level < level)).sort((a, b) => a.t - b.t)[0]
    const step = up ? STEPS.find((x) => x > level + 0.01) : STEPS.findLast((x) => x < level - 0.01)
    turns.push({ t, staff, voice, level, until: { t: end.t, level: goal?.level ?? step ?? level } })
  }
  return at
}

/** Swing: moves off-beat eighths. `x` is a position in ticks from the start of the bar. */
const swung = (x: number, ratio: number) => {
  if (ratio <= 0.5) return x
  const b = Math.floor(x / PPQ) * PPQ
  const f = (x - b) / PPQ
  return b + PPQ * (f < 0.5 ? f * 2 * ratio : ratio + (f - 0.5) * 2 * (1 - ratio))
}

/** Time at a tick of a slot */
const within = (sl: Slot, tick: number) => (sl.heard ? sl.t + heardAt(sl.heard, sl.len, tick) - sl.heard[0] : sl.t + (tick * sl.dur) / sl.len)

/** Bars with slashes that show a rhythm, and when the chords are struck in them */
function writtenRhythm(s: Score, slots: Slot[], first: number) {
  type Hit = { t: number; end: number; ev: Ev; chordAt: number }
  const parts = [s.parts[first], ...s.parts.filter((_, i) => i !== first)]
  const out: { t: number; end: number; hits: Hit[] }[] = []
  let held: Hit | undefined
  for (const sl of slots) {
    const pm = parts.map((p) => p.measures[sl.m]).find((x) => x.slash?.includes('rhythm'))
    if (!pm) {
      held = undefined
      continue
    }
    const w: (typeof out)[number] = { t: sl.t, end: sl.t + sl.dur, hits: [] }
    out.push(w)
    const off = measureOffset(s, sl.m)
    let x = 0
    for (const ev of pm.staves[pm.slash!.indexOf('rhythm')][0]) {
      const d = evTicks(ev, sl.len)
      const sw = ev.tuplet || isCompound(meterAt(s, sl.m)) ? 0.5 : s.settings.swing
      const [t, end] = [within(sl, swung(x + off, sw) - off), within(sl, swung(x + d + off, sw) - off)]
      x += d
      if (!ev.notes.length) held = undefined
      else {
        if (held && Math.abs(held.end - t) < 1e-6) {
          // a short note tied over a change brings the new chord early
          if (held.chordAt === held.t && evTicks(held.ev, sl.len) <= PPQ) held.chordAt = t
          held.end = end
        } else w.hits.push((held = { t, end, ev, chordAt: t }))
        if (!ev.notes.some((n) => n.tie)) held = undefined
      }
    }
  }
  return out
}

/** What is played for a note. Clicks are on the channel of the drums, which does not know how loud the part is. */
export function soundOf(p: Part, n: Note, vel: number): Pick<PlayNote, 'midi' | 'vel' | 'spoken'> {
  if (p.percussion) return { midi: drumOf(n).midi, vel }
  return n.spoken ? { midi: SPOKEN, vel: vel * p.volume, spoken: true } : { midi: midiOf(n) + p.transpose.chrom, vel }
}

/** `live`: bars last as long as in the recording they come from. */
export function buildTimeline(s: Score, live = false): Timeline {
  const order = playOrder(s)
  const out: Timeline = { notes: [], slots: [], beats: [], duration: 0, runs: [], wheel: [] }
  let t = 0
  let tick = 0
  let bpm = 100
  const tempoOf = s.measures.map((x) => (bpm = x.tempo ?? bpm))
  for (const m of order) {
    const meter = meterAt(s, m)
    const len = measureLen(s, m)
    const spt = 60 / tempoOf[m] / (PPQ * tempoUnit(meter))
    const info = s.measures[m]
    const heard = live && isHeard(info) ? info.heard : undefined
    const sl: Slot = { m, t, dur: heard ? heard[heard.length - 1] - heard[0] : len * spt, tick, len, ...(heard && { heard }) }
    out.slots.push(sl)
    if (heard) {
      const last = out.runs[out.runs.length - 1]
      if (last && Math.abs(last.end - t) < 1e-6 && Math.abs(last.rec + last.end - last.t - heard[0]) < 2e-3) last.end = t + sl.dur
      else out.runs.push({ t, end: t + sl.dur, rec: heard[0] })
    }
    const beat = beatTicks(meter)
    const off = measureOffset(s, m)
    for (let b = Math.ceil(off / beat) * beat; b < off + len; b += beat) out.beats.push({ t: within(sl, b - off), strong: b === 0 })
    t += sl.dur
    tick += len
  }
  out.duration = t

  const swing = (m: number) => (isCompound(meterAt(s, m)) ? 0.5 : s.settings.swing)
  s.parts.forEach((p, part) => {
    const lands = tabKind(p) ? landings(s, part) : new Map<string, Note>()
    const soft = new Set([...lands.values()].map((n) => n.id))
    const glides: { n: PlayNote; by: number; slide: boolean }[] = []
    const voices = p.clefs.flatMap((_, staff) => [0, 1, 2, 3].map((voice): Voice => ({ staff, voice, events: [] })))
    for (const { staff, voice, events } of voices)
      for (const sl of out.slots) {
        const v = p.measures[sl.m].staves[staff]?.[voice]
        if (!v?.length) continue
        const off = measureOffset(s, sl.m)
        let x = 0
        const silent = !!p.measures[sl.m].slash?.[staff]
        for (const ev of v) {
          const d = evTicks(ev, sl.len)
          const sw = ev.tuplet ? 0.5 : swing(sl.m)
          events.push({ ev, silent, m: sl.m, t: within(sl, swung(x + off, sw) - off), end: within(sl, swung(x + d + off, sw) - off) })
          x += d
        }
      }
    const loud = loudness(p, voices)
    const sound = (n: Note, vel: number) => soundOf(p, n, vel)
    for (const { staff, voice, events } of voices) {
      const ringing = new Map<number, PlayNote>()
      events.forEach(({ ev, silent, t, end, m }, i) => {
        if (!ev.notes.length || silent) return ringing.clear()
        const next = events[i + 1]
        let vel = loud(t, staff, voice)
        let dur = end - t
        if (ev.artics?.includes('acc')) vel = Math.min(1, vel + 0.15)
        if (ev.artics?.includes('marc')) vel = Math.min(1, vel + 0.22)
        const hold = ev.artics?.includes('fermata') ? dur * 0.6 : 0
        const played = ev.artics?.includes('stacc') ? dur * 0.5 : ev.artics?.includes('ten') ? dur : dur * 0.96
        ev.graces?.forEach((g, gi, all) => g.notes.forEach((n) => out.notes.push({ t: Math.max(0, t - 0.08 * (all.length - gi)), dur: 0.08, ...sound(n, vel * 0.85), part, id: ev.id })))
        const seen = new Set<number>()
        for (const n of ev.notes) {
          const { midi, ...rest } = sound(n, soft.has(n.id) ? vel * 0.75 : vel)
          // a click is no pitch
          const key = rest.spoken ? -1 : midi
          if (seen.has(key)) continue
          seen.add(key)
          const tiedOn = n.tie && next && next.ev.notes.some((x) => midiOf(x) === midiOf(n))
          const prev = ringing.get(key)
          const cont = prev && Math.abs(prev.t + prev.dur - t) < 1e-6
          if (cont) prev.dur = tiedOn ? end - prev.t : t + played + hold - prev.t
          const pn = cont ? prev : { t, dur: tiedOn ? dur : played + hold, midi, ...rest, part, id: ev.id }
          if (!cont) out.notes.push(pn)
          // the whole part changes its pitch, so only single notes can
          const by = typeof n.play === 'number' ? n.play : n.play === 'slide' && lands.has(n.id) ? midiOf(lands.get(n.id)!) - midiOf(n) : 0
          if (!cont && by && !n.spoken && tabKind(p) && ev.notes.length === 1 && !p.measures[m].staves[staff].some((v, i) => i !== voice && v.some((e) => e.notes.length))) glides.push({ n: pn, by, slide: n.play === 'slide' })
          if (tiedOn) ringing.set(key, pn)
          else ringing.delete(key)
        }
        for (const k of [...ringing.keys()]) if (!seen.has(k)) ringing.delete(k)
      })
    }
    const starts = glides.length ? out.notes.filter((n) => n.part === part).map((n) => n.t).sort((a, b) => a - b) : []
    for (const { n, by, slide } of glides) {
      const end = n.t + n.dur
      const next = starts.find((t) => t > n.t + 1e-6) ?? Infinity
      const from = slide ? end - Math.min(0.16, n.dur * 0.35) : n.t + Math.min(0.08, n.dur * 0.15)
      const to = slide ? end : from + Math.min(0.22, n.dur * 0.4)
      const steps = Math.max(2, Math.ceil((to - from) / 0.01))
      for (let i = 1; i <= steps; i++) out.wheel.push({ t: from + ((to - from) * i) / steps, part, by: (by * i) / steps })
      out.wheel.push({ t: Math.min(next, end + 0.4), part, by: 0 })
    }
  })
  out.wheel.sort((a, b) => a.t - b.t)

  // chord accompaniment from the first part that has symbols
  const cp = s.parts.findIndex((p) => p.measures.some((m) => m.chords.length))
  if (cp >= 0 && s.settings.chordPlayback !== 'off') {
    const tr = s.parts[cp].transpose
    const list: { t: number; notes: number[] }[] = []
    for (const sl of out.slots) {
      const off = measureOffset(s, sl.m)
      for (const c of s.parts[cp].measures[sl.m].chords) list.push({ t: within(sl, swung(c.tick + off, swing(sl.m)) - off), notes: chordMidi(transposeChord(c, tr.dia, tr.chrom)) })
    }
    const strum = (t: number, until: number, vel: number, notes: number[], id?: string) =>
      notes.forEach((midi, k) => t + k * 0.012 < until && out.notes.push({ t: t + k * 0.012, dur: until - t - k * 0.012, midi, vel, part: -1, ...(id && { id }) }))
    const written = writtenRhythm(s, out.slots, cp)
    list.forEach((c, i) => {
      const last = list[i + 1]?.t ?? out.duration
      // where a rhythm is written out, only that is played
      let pieces = [[c.t, last]]
      for (const w of written) if (w.t < last && w.end > c.t) pieces = pieces.flatMap(([a, b]) => [[a, Math.min(b, w.t)], [Math.max(a, w.end), b]].filter(([x, y]) => y > x + 1e-6))
      for (const [from, end] of pieces) {
        if (s.settings.chordPlayback === 'sustain') {
          strum(from, end - 0.02, 0.5, c.notes)
          continue
        }
        const hits = [{ t: from, strong: true }, ...out.beats.filter((b) => b.t > from + 0.05 && b.t < end - 0.05)]
        hits.forEach((h, k) => strum(h.t, (hits[k + 1]?.t ?? end) - 0.02, k === 0 || h.strong ? 0.52 : 0.38, k === 0 || h.strong ? c.notes : c.notes.slice(1)))
      }
    })
    for (const h of written.flatMap((w) => w.hits)) {
      const c = list.findLast((x) => x.t <= h.chordAt + 1e-3)
      const loud = h.ev.artics?.some((a) => a === 'acc' || a === 'marc')
      if (c) strum(h.t, h.ev.artics?.includes('stacc') ? (h.t + h.end) / 2 : h.end - 0.02, loud ? 0.65 : 0.5, c.notes, h.ev.id)
    }
  }
  out.notes.sort((a, b) => a.t - b.t)
  return out
}
/** The pitch wheel reaches an octave up and down */
export const WHEEL = 12
export const wheelValue = (by: number) => Math.min(16383, Math.round(8192 * (1 + by / WHEEL)))
/** Playback time of a written position (its first occurrence at or after `from`). */
export function timeOf(tl: Timeline, m: number, tick: number, from = 0): number | undefined {
  const sl = tl.slots.find((x) => x.m === m && x.t + x.dur > from) ?? tl.slots.find((x) => x.m === m)
  return sl && within(sl, tick)
}
