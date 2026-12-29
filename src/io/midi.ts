/** MIDI files, both ways. */
import { tempoUnit } from '../model/duration'
import { buildScore, type RawNote } from '../model/quantize'
import { meterAt } from '../model/score'
import { buildTimeline, WHEEL, wheelValue } from '../model/timeline'
import { PPQ, type Meter, type Score } from '../model/types'

const DIV = 480

/** Standard MIDI file with repeats played out. */
export function toMidi(s: Score): Uint8Array {
  const tl = buildTimeline(s)
  // time → ticks through the tempo map
  const secToTick = (t: number) => {
    const sl = tl.slots.findLast((x) => x.t <= t + 1e-9) ?? tl.slots[0]
    return Math.round(((sl.tick + ((t - sl.t) / sl.dur) * sl.len) * DIV) / PPQ)
  }
  type E = { t: number; o: number; d: number[] }
  const meta = (type: number, bytes: number[]) => [0xff, type, ...vlq(bytes.length), ...bytes]
  const str = (x: string) => [...new TextEncoder().encode(x)]
  const conductor: E[] = [{ t: 0, o: 0, d: meta(3, str(s.title || 'Score')) }]
  let lastBpm = 0
  let lastMeter = ''
  for (const sl of tl.slots) {
    const t = Math.round((sl.tick * DIV) / PPQ)
    const usq = Math.round((sl.dur / (sl.len / PPQ)) * 1e6)
    const mt = meterAt(s, sl.m)
    if (usq !== lastBpm) conductor.push({ t, o: 1, d: meta(0x51, [(usq >> 16) & 255, (usq >> 8) & 255, usq & 255]) })
    if (`${mt.beats}/${mt.unit}` !== lastMeter) conductor.push({ t, o: 1, d: meta(0x58, [mt.beats, Math.log2(mt.unit), 24, 8]) })
    lastBpm = usq
    lastMeter = `${mt.beats}/${mt.unit}`
    const key = s.measures[sl.m].key
    if (key) conductor.push({ t, o: 1, d: meta(0x59, [key.fifths & 255, key.minor ? 1 : 0]) })
  }
  const tracks: E[][] = [conductor]
  const add = (name: string, [ch, port]: [number, number], program: number, vol: number, pan: number, notes: typeof tl.notes, wheel: typeof tl.wheel = []) => {
    const ev: E[] = [
      { t: 0, o: 0, d: meta(3, str(name)) },
      ...(port ? [{ t: 0, o: 0, d: meta(0x21, [port]) }] : []),
      { t: 0, o: 0, d: [0xc0 | ch, program] },
      { t: 0, o: 0, d: [0xb0 | ch, 7, Math.round(vol * 127)] },
      { t: 0, o: 0, d: [0xb0 | ch, 10, Math.round(64 + pan * 63)] },
    ]
    for (const n of notes) {
      const a = secToTick(n.t)
      const c = n.spoken ? 9 : ch
      ev.push({ t: a, o: 3, d: [0x90 | c, n.midi & 127, Math.max(1, Math.round(n.vel * 110))] }, { t: Math.max(a + 1, secToTick(n.t + n.dur)), o: 2, d: [0x80 | c, n.midi & 127, 0] })
    }
    if (wheel.length) for (const [c, v] of [[101, 0], [100, 0], [6, WHEEL], [38, 0]]) ev.push({ t: 0, o: 0, d: [0xb0 | ch, c, v] })
    for (const w of wheel) ev.push({ t: secToTick(w.t), o: 2.5, d: [0xe0 | ch, wheelValue(w.by) & 127, wheelValue(w.by) >> 7] })
    tracks.push(ev)
  }
  // 15 channels besides the drums, then the same again on another port
  let next = 0
  const place = (): [number, number] => {
    const k = next % 15
    return [k < 9 ? k : k + 1, Math.floor(next++ / 15)]
  }
  s.parts.forEach((p, i) => {
    add(p.name, p.percussion ? [9, 0] : place(), p.program, p.volume, p.pan, tl.notes.filter((n) => n.part === i), tl.wheel.filter((w) => w.part === i))
  })
  const ch = tl.notes.filter((n) => n.part === -1)
  if (ch.length) add('Chords', place(), s.settings.chordProgram, 0.6, 0, ch)

  const bytes: number[] = [...str('MThd'), 0, 0, 0, 6, 0, 1, 0, tracks.length, DIV >> 8, DIV & 255]
  for (const tr of tracks) {
    tr.sort((a, b) => a.t - b.t || a.o - b.o)
    const body: number[] = []
    let last = 0
    for (const e of tr) {
      for (const b of vlq(e.t - last)) body.push(b)
      for (const b of e.d) body.push(b)
      last = e.t
    }
    body.push(0, 0xff, 0x2f, 0)
    bytes.push(...str('MTrk'), (body.length >>> 24) & 255, (body.length >> 16) & 255, (body.length >> 8) & 255, body.length & 255)
    for (const b of body) bytes.push(b)
  }
  return Uint8Array.from(bytes)
}
function vlq(n: number): number[] {
  const out = [n & 127]
  while ((n >>= 7)) out.unshift((n & 127) | 128)
  return out
}

export function fromMidi(data: Uint8Array): Score {
  let p = 0
  const u32 = () => ((data[p++] << 24) | (data[p++] << 16) | (data[p++] << 8) | data[p++]) >>> 0
  const u16 = () => (data[p++] << 8) | data[p++]
  const tag = () => String.fromCharCode(data[p++], data[p++], data[p++], data[p++])
  const v = () => {
    let x = 0
    for (;;) {
      const b = data[p++]
      if (b === undefined) return x
      x = (x << 7) | (b & 127)
      if (!(b & 128)) return x
    }
  }
  if (tag() !== 'MThd') throw new Error('This is not a MIDI file.')
  const hl = u32()
  u16()
  const n = u16()
  const div = u16()
  p += hl - 6
  if (div & 0x8000) throw new Error('MIDI files with SMPTE timing are not supported.')
  let meter: Meter | undefined
  let key: { fifths: number; minor?: boolean } | undefined
  let tempo: number | undefined
  let title = ''
  const names = new Map<number, string>()
  const groups = new Map<string, { tr: number; ch: number; program: number; notes: RawNote[] }>()
  const scale = PPQ / div
  for (let tr = 0; tr < n && p < data.length; tr++) {
    const id = tag()
    const end = u32() + p
    if (id !== 'MTrk') {
      p = end
      continue
    }
    let t = 0
    let status = 0
    const prog = Array<number>(16).fill(0)
    const open = new Map<number, { t: number; vel: number }>()
    while (p < end) {
      t += v()
      if (data[p] & 128) status = data[p++]
      if (status === 0xff) {
        const type = data[p++]
        const len = v()
        const d = data.subarray(p, p + len)
        p += len
        if (type === 3) names.set(tr, new TextDecoder().decode(d).replaceAll('\0', '').trim())
        if (type === 0x51 && tempo === undefined) tempo = 6e7 / ((d[0] << 16) | (d[1] << 8) | d[2])
        if (type === 0x58 && !meter) meter = { beats: d[0], unit: 2 ** d[1] }
        if (type === 0x59 && !key) key = { fifths: (d[0] << 24) >> 24, ...(d[1] && { minor: true }) }
        continue
      }
      if (status === 0xf0 || status === 0xf7) {
        p += v()
        continue
      }
      const ch = status & 15
      const kind = status >> 4
      const a = data[p++]
      const b = kind === 0xc || kind === 0xd ? 0 : data[p++]
      if (kind === 0xc) prog[ch] = a
      const k = ch * 128 + a
      if (kind === 9 && b > 0) {
        if (!open.has(k)) open.set(k, { t, vel: b / 127 })
      } else if (kind === 8 || kind === 9) {
        const o = open.get(k)
        open.delete(k)
        if (!o || t <= o.t) continue
        const gk = `${tr}.${ch}`
        if (!groups.has(gk)) groups.set(gk, { tr, ch, program: prog[ch], notes: [] })
        groups.get(gk)!.notes.push({ start: o.t * scale, len: (t - o.t) * scale, midi: a, vel: o.vel })
      }
    }
    p = end
  }
  if (names.has(0) && ![...groups.values()].some((g) => g.tr === 0)) title = names.get(0)!
  const list = [...groups.values()]
  if (!list.length) throw new Error('The MIDI file contains no notes.')
  const s = buildScore({
    title: title === 'Score' ? '' : title,
    meter,
    key,
    tempo: (tempo ?? 120) / (meter ? tempoUnit(meter) : 1),
    tracks: list.map((g) => ({ name: names.get(g.tr) || '', program: g.program, percussion: g.ch === 9, notes: g.notes })),
    quant: { legato: PPQ / 8 },
  })
  s.settings.chordPlayback = 'off'
  return s
}
