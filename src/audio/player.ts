import { WorkletSynthesizer } from 'spessasynth_lib'
import { chordMidi, transposeChord, type ChordName } from '../model/chords'
import { drumOf, midiOf } from '../model/pitch'
import { buildTimeline, WHEEL, wheelValue, type Timeline } from '../model/timeline'
import { tabKind } from '../model/tab'
import type { Note, Score } from '../model/types'
import type { Recording } from '../transcribe/client'
import { audible, channelOf, CHORD_CHANNEL } from './offline'
import { Tape } from './tape'

export const BASE = import.meta.env.BASE_URL
let bank: Promise<ArrayBuffer> | undefined
/** The sound library, shared by playback and audio export. */
export function soundBank(progress?: (x: number) => void): Promise<ArrayBuffer> {
  return (bank ??= (async () => {
    const r = await fetch(BASE + 'sounds/notalizer.sf3')
    if (!r.ok || !r.body) throw new Error('The sound library could not be loaded.')
    const total = Number(r.headers.get('content-length')) || 10_200_000
    const parts: Uint8Array[] = []
    let n = 0
    for (const rd = r.body.getReader(); ; ) {
      const { done, value } = await rd.read()
      if (done) break
      parts.push(value)
      n += value.length
      progress?.(Math.min(1, n / total))
    }
    const out = new Uint8Array(n)
    let p = 0
    for (const x of parts) {
      out.set(x, p)
      p += x.length
    }
    return out.buffer
  })().catch((e) => {
    bank = undefined
    throw e
  }))
}

export interface PlayOptions {
  /** Playback rate; the pitch stays */
  speed: number
  metronome: boolean
  /** Bars of clicks before the music starts */
  countIn: number
  /** Loop range in score seconds */
  loop?: [number, number]
  /** Raises the speed by this much after every loop round, up to 1.0 (or `speed` if higher) */
  trainer: number
}
/** What is heard: the instruments, the recording, or both. Bars that are not in the recording are always played by the instruments. */
export type Sound = 'score' | 'both' | 'recording'
const AHEAD = 0.18

export class Player {
  ctx?: AudioContext
  private synth?: WorkletSynthesizer
  private loading?: Promise<void>
  private timer = 0
  private score?: Score
  private tl?: Timeline
  private programs = ''
  private limit?: AudioNode
  private recording?: Recording
  private tape?: Tape
  sound: Sound = 'score'
  playing = false
  /** Score time (s) at context time `t0` */
  private origin = 0
  private t0 = 0
  private cursor = 0
  private beatCursor = 0
  private wheelCursor = 0
  private stopAt = Infinity
  opts: PlayOptions = { speed: 1, metronome: false, countIn: 0, trainer: 0 }
  onEnd: () => void = () => {}
  onSpeed: (s: number) => void = () => {}

  get timeline() {
    return this.tl
  }
  /** Must be called from a user gesture the first time. */
  async ready(progress?: (x: number) => void): Promise<void> {
    this.ctx ??= new AudioContext({ latencyHint: 'interactive' })
    void this.ctx.resume()
    return (this.loading ??= (async () => {
      const [data] = await Promise.all([soundBank(progress), this.ctx!.audioWorklet.addModule(BASE + 'sounds/spessasynth_processor.min.js')])
      const s = new WorkletSynthesizer(this.ctx!)
      // the synthesiser is quiet by default; the limiter only catches rare peaks
      const c = this.ctx!
      const gain = new GainNode(c, { gain: 2.6 })
      const limit = new DynamicsCompressorNode(c, { threshold: -3, ratio: 20, attack: 0.002, release: 0.1, knee: 0 })
      s.connect(gain)
      gain.connect(limit).connect(c.destination)
      await s.soundBankManager.addSoundBank(data.slice(0), 'main')
      await s.isReady
      this.limit = limit
      this.synth = s
    })().catch((e) => {
      this.loading = undefined
      throw e
    }))
  }
  setScore(s: Score) {
    if (this.score === s) return
    const pos = this.position()
    this.score = s
    this.tl = this.timed(s)
    if (this.playing) {
      this.silence()
      this.anchor(Math.min(pos, this.tl.duration))
    }
    this.mix()
  }
  private timed(s: Score) {
    return buildTimeline(s, this.sound !== 'score' && !!this.recording)
  }
  /** Changes what is heard, and goes on at the same place. */
  setSound(sound: Sound, recording: Recording | undefined) {
    if (recording !== this.recording) this.tape = undefined
    this.recording = recording
    this.sound = recording ? sound : 'score'
    const { score, tl } = this
    if (!score || !tl) return
    const pos = this.position()
    const i = tl.slots.findLastIndex((s) => s.t <= pos)
    const now = (this.tl = this.timed(score))
    const at = i < 0 ? 0 : Math.min(now.duration, now.slots[i].t + ((pos - tl.slots[i].t) / tl.slots[i].dur) * now.slots[i].dur)
    // the store sets the loop anew, as its times have changed
    this.opts.loop = undefined
    this.seek(at)
  }
  private silence() {
    this.synth?.stopAll()
    // changes of pitch may be on their way already, so the wheels go back once more after them
    this.score?.parts.forEach((p, i) => {
      if (!tabKind(p)) return
      for (const wait of [0, AHEAD + 0.02]) this.synth?.pitchWheel(channelOf(this.score!, i), wheelValue(0), { time: this.now() + wait })
    })
    this.tape?.silence()
  }
  private mix() {
    const { synth: y, score: s } = this
    if (!y || !s) return
    const key = JSON.stringify(s.parts.map((p) => [p.program, p.volume, p.pan, p.percussion])) + s.settings.chordProgram
    if (key === this.programs) return
    this.programs = key
    s.parts.forEach((p, i) => {
      const ch = channelOf(s, i)
      y.programChange(ch, p.percussion ? 0 : p.program)
      y.controllerChange(ch, 7, Math.round(p.volume * 127))
      y.controllerChange(ch, 10, Math.round(64 + p.pan * 63))
      if (!p.percussion) y.pitchWheelRange(ch, WHEEL)
    })
    y.programChange(CHORD_CHANNEL, s.settings.chordProgram)
    y.controllerChange(CHORD_CHANNEL, 7, 80)
  }
  private now() {
    return this.ctx?.currentTime ?? 0
  }
  /** Current position in score seconds (as heard, not as scheduled). */
  position(): number {
    if (!this.playing) return this.origin
    return this.origin + Math.max(0, this.now() - this.t0) * this.opts.speed
  }
  private anchor(pos: number, at = this.now()) {
    this.origin = pos
    this.t0 = at
    const tl = this.tl!
    this.cursor = tl.notes.findIndex((n) => n.t >= pos - 1e-4)
    if (this.cursor < 0) this.cursor = tl.notes.length
    this.wheelCursor = tl.wheel.findIndex((w) => w.t >= pos - 1e-4)
    if (this.wheelCursor < 0) this.wheelCursor = tl.wheel.length
    this.tape?.reset()
    this.beatCursor = tl.beats.findIndex((n) => n.t >= pos - 1e-4)
    if (this.beatCursor < 0) this.beatCursor = tl.beats.length
  }
  async play(from: number) {
    if (!this.score || !this.tl) return
    await this.ready()
    this.programs = ''
    this.mix()
    this.pause()
    const { loop, countIn, speed } = this.opts
    let pos = from >= this.tl.duration - 0.02 ? 0 : from
    if (loop && (pos < loop[0] - 0.01 || pos >= loop[1] - 0.02)) pos = loop[0]
    let start = this.now() + 0.08
    if (countIn) {
      const i = Math.max(0, this.tl.beats.findIndex((b) => b.t >= pos - 0.01))
      const b = this.tl.beats
      const beat = ((b[i + 1]?.t ?? b[i]?.t + 0.5) - (b[i]?.t ?? 0) || 0.5) / speed
      const bar = b.findIndex((x, k) => k > i && x.strong) - b.findLastIndex((x, k) => k <= i && x.strong) || 4
      const n = countIn * Math.max(2, Math.min(12, bar > 0 ? bar : 4))
      for (let k = 0; k < n; k++) this.click(start + k * beat, k % (n / countIn) === 0)
      start += n * beat
    }
    this.playing = true
    this.anchor(pos, start)
    this.stopAt = Infinity
    this.timer = window.setInterval(() => this.tick(), 40)
    this.tick()
  }
  private click(t: number, strong: boolean) {
    this.synth?.noteOn(9, strong ? 76 : 77, strong ? 120 : 85, { time: t })
    this.synth?.noteOff(9, strong ? 76 : 77, { time: t + 0.1 })
  }
  private tick() {
    const { tl, score, synth, opts, sound } = this
    if (!tl || !score || !synth || !this.playing) return
    const end = opts.loop?.[1] ?? tl.duration
    const horizon = this.now() + AHEAD
    const ctxOf = (t: number) => this.t0 + (t - this.origin) / opts.speed
    for (; this.wheelCursor < tl.wheel.length; this.wheelCursor++) {
      const w = tl.wheel[this.wheelCursor]
      if (ctxOf(w.t) > horizon || w.t >= end - 1e-4) break
      synth.pitchWheel(channelOf(score, w.part), wheelValue(w.by), { time: ctxOf(w.t) })
    }
    for (; this.cursor < tl.notes.length; this.cursor++) {
      const n = tl.notes[this.cursor]
      const at = ctxOf(n.t)
      if (at > horizon || n.t >= end - 1e-4) break
      if (!audible(score, n.part) || (sound === 'recording' && tl.runs.some((r) => n.t > r.t - 1e-3 && n.t < r.end - 1e-3))) continue
      const ch = channelOf(score, n.part)
      synth.noteOn(ch, n.midi, Math.max(1, Math.round(n.vel * 110)), { time: at })
      synth.noteOff(ch, n.midi, { time: ctxOf(Math.min(n.t + n.dur, end)) })
    }
    if (sound !== 'score' && this.recording) {
      this.tape ??= new Tape(this.ctx!, this.limit!, this.recording.audio, this.recording.rate)
      this.tape.schedule(tl.runs, this.origin, end, opts.speed, ctxOf, horizon)
    }
    if (opts.metronome)
      for (; this.beatCursor < tl.beats.length; this.beatCursor++) {
        const b = tl.beats[this.beatCursor]
        if (ctxOf(b.t) > horizon || b.t >= end - 1e-4) break
        this.click(ctxOf(b.t), b.strong)
      }
    else while (this.beatCursor < tl.beats.length && ctxOf(tl.beats[this.beatCursor].t) < horizon) this.beatCursor++
    if (ctxOf(end) <= horizon) {
      if (opts.loop) {
        const at = ctxOf(end)
        if (opts.trainer && opts.speed < 1) {
          opts.speed = Math.min(1, +(opts.speed + opts.trainer).toFixed(2))
          this.onSpeed(opts.speed)
        }
        for (const part of new Set(tl.wheel.map((w) => w.part))) synth.pitchWheel(channelOf(score, part), wheelValue(0), { time: at })
        this.anchor(opts.loop[0], at)
      } else if (this.stopAt === Infinity) this.stopAt = ctxOf(end) + 0.3
    }
    if (this.now() >= this.stopAt) {
      this.pause()
      this.origin = 0
      this.onEnd()
    }
  }
  pause() {
    if (this.playing) this.origin = Math.min(this.position(), this.tl?.duration ?? 0)
    this.playing = false
    clearInterval(this.timer)
    this.silence()
  }
  seek(t: number) {
    if (this.playing) {
      this.silence()
      this.stopAt = Infinity
      this.anchor(t, this.now() + 0.03)
    } else this.origin = t
  }
  setOptions(o: Partial<PlayOptions>) {
    if (this.playing && (o.speed !== undefined || 'loop' in o)) {
      const pos = this.position()
      Object.assign(this.opts, o)
      this.seek(this.opts.loop && (pos < this.opts.loop[0] || pos > this.opts.loop[1]) ? this.opts.loop[0] : pos)
    } else Object.assign(this.opts, o)
  }
  /** Sounds notes while editing. Does nothing until audio has been unlocked. */
  preview(s: Score, part: number, notes: Note[]) {
    if (!this.synth || this.playing || !notes.length) return
    this.setScore(s)
    this.mix()
    const p = s.parts[part]
    const ch = channelOf(s, part)
    const t = this.now()
    for (const n of notes) {
      const midi = p.percussion ? drumOf(n).midi : midiOf(n) + p.transpose.chrom
      this.synth.noteOn(ch, midi, 85, { time: t })
      this.synth.noteOff(ch, midi, { time: t + 0.35 })
    }
  }
  previewChord(s: Score, part: number, c: ChordName, midi?: number[]) {
    if (!this.synth || this.playing) return
    this.setScore(s)
    this.mix()
    const tr = s.parts[part]?.transpose ?? { dia: 0, chrom: 0 }
    const t = this.now()
    ;(midi ?? chordMidi(transposeChord(c, tr.dia, tr.chrom))).forEach((m, i) => {
      this.synth!.noteOn(CHORD_CHANNEL, m, 80, { time: t + i * 0.03 })
      this.synth!.noteOff(CHORD_CHANNEL, m, { time: t + 1.4 })
    })
  }
}
export const player = new Player()
