/** Renders a score to PCM without an audio device; used for audio export and in tests. */
import { SoundBankLoader, SpessaSynthProcessor } from 'spessasynth_core'
import { buildTimeline, WHEEL, wheelValue, type Timeline } from '../model/timeline'
import type { Score } from '../model/types'

export const CHORD_CHANNEL = 15
/** MIDI channel of a part: drums on 9, chords on 15, the rest in between. */
export function channelOf(s: Score, part: number): number {
  if (part < 0) return CHORD_CHANNEL
  if (s.parts[part].percussion) return 9
  const k = s.parts.slice(0, part).filter((p) => !p.percussion).length % 14
  return k >= 9 ? k + 1 : k
}
/** The channel on which a note is played */
export const channelFor = (s: Score, n: { part: number; spoken?: true }) => (n.spoken ? 9 : channelOf(s, n.part))
export const audible = (s: Score, part: number) => {
  if (part < 0) return true
  const solo = s.parts.some((p) => p.solo)
  return solo ? !!s.parts[part].solo : !s.parts[part].mute
}

export async function renderAudio(s: Score, bank: ArrayBuffer, rate = 44100, progress: (x: number) => void = () => {}, tl: Timeline = buildTimeline(s)): Promise<[Float32Array, Float32Array]> {
  const synth = new SpessaSynthProcessor(rate, { eventsEnabled: false })
  await synth.ready
  synth.soundBankManager.addSoundBank(SoundBankLoader.fromArrayBuffer(bank), 'main')
  s.parts.forEach((p, i) => {
    const ch = channelOf(s, i)
    synth.programChange(ch, p.percussion ? 0 : p.program)
    synth.controllerChange(ch, 7, Math.round(p.volume * 127))
    synth.controllerChange(ch, 10, Math.round(64 + p.pan * 63))
  })
  synth.programChange(CHORD_CHANNEL, s.settings.chordProgram)
  synth.controllerChange(CHORD_CHANNEL, 7, 80)
  for (const part of new Set(tl.wheel.map((w) => w.part))) for (const [c, v] of [[101, 0], [100, 0], [6, WHEEL], [38, 0]]) synth.controllerChange(channelOf(s, part), c as 6, v)
  type E = { t: number; on: boolean; ch: number; midi: number; vel: number; wheel?: number }
  const ev: E[] = []
  for (const n of tl.notes) {
    if (!audible(s, n.part)) continue
    const ch = channelFor(s, n)
    ev.push({ t: n.t, on: true, ch, midi: n.midi, vel: Math.max(1, Math.round(n.vel * 110)) }, { t: n.t + n.dur, on: false, ch, midi: n.midi, vel: 0 })
  }
  for (const w of tl.wheel) ev.push({ t: w.t, on: false, ch: channelOf(s, w.part), midi: 0, vel: 0, wheel: wheelValue(w.by) })
  ev.sort((a, b) => a.t - b.t || Number(a.on) - Number(b.on))
  const total = Math.ceil((tl.duration + 2) * rate)
  const L = new Float32Array(total)
  const R = new Float32Array(total)
  const BLOCK = 128
  let k = 0
  for (let i = 0; i < total; i += BLOCK) {
    const t = i / rate
    while (k < ev.length && ev[k].t <= t) {
      const e = ev[k++]
      if (e.wheel !== undefined) synth.pitchWheel(e.ch, e.wheel)
      else if (e.on) synth.noteOn(e.ch, e.midi, e.vel)
      else synth.noteOff(e.ch, e.midi)
    }
    synth.process(L, R, i, Math.min(BLOCK, total - i))
    if (i % (BLOCK * 2048) === 0) {
      progress(i / total)
      await new Promise((r) => setTimeout(r))
    }
  }
  synth.destroy()
  return [L, R]
}
