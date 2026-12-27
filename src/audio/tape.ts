/** Plays a recording in time with the score, slower or faster without changing its pitch. */

/** A stretch of the timeline that the recording runs through without a jump */
export interface Run {
  t: number
  end: number
  /** Place in the recording at `t` */
  rec: number
}
/** From one piece to the next, how long they fade into each other, and how far they may move to fit, in samples */
export function pieces(speed: number, rate: number) {
  // at a higher speed something is left out between long pieces, which may be the beginning of a note
  const [hop, fade, seek] = speed === 1 ? [0.23, 0.02, 0] : speed > 1 ? [0.03, 0.014, 0.012] : [0.05, 0.016, 0.014]
  return { hop: Math.round(hop * rate), fade: Math.round(fade * rate), seek: Math.round(seek * rate) }
}

/** Where near `near` the sound goes on most like it does at `on`; all in samples */
export function fitting(x: Float32Array, on: number, near: number, seek: number, n: number): number {
  const likeness = (at: number, step: number) => {
    let xy = 0
    let yy = 1e-9
    for (let i = 0; i < n; i += step) {
      const [a, b] = [x[on + i] || 0, x[at + i] || 0]
      xy += a * b
      yy += b * b
    }
    return xy / Math.sqrt(yy)
  }
  const best = (from: number, to: number, by: number, step: number) => {
    let top = { at: near, v: -Infinity }
    for (let at = from; at <= to; at += by) {
      // where nothing sounds, it stays
      const v = likeness(at, step) - (Math.abs(at - near) / seek) * 0.01
      if (v > top.v) top = { at, v }
    }
    return top.at
  }
  const rough = best(near - seek, near + seek, 4, 4)
  return best(rough - 3, rough + 3, 1, 2)
}
export interface Piece {
  /** Output time from the start of the run, and first sample of the recording */
  at: number
  from: number
}
/** Cuts the recording into pieces, one after the other, beginning at `rec` seconds. */
export function* cut(x: Float32Array, rate: number, rec: number, speed: number): Generator<Piece, never> {
  const { hop, fade, seek } = pieces(speed, rate)
  let on: number | undefined
  for (let k = 0; ; k++) {
    // the middle of a piece is on time; its ends are a little early or late
    const near = Math.round(rec * rate + (k + 0.5) * hop * speed - hop / 2)
    const from = seek && on !== undefined ? fitting(x, on, near, seek, fade) : near
    on = from + hop
    yield { at: (k * hop) / rate, from }
  }
}
/** The samples of a piece, faded in and out; silent where there is no recording */
export function shaped(x: Float32Array, from: number, n: number, fade: number): Float32Array<ArrayBuffer> {
  const o = new Float32Array(n)
  for (let i = Math.max(0, -from); i < n && from + i < x.length; i++) o[i] = x[from + i] * Math.min(1, (i + 0.5) / fade, (n - i - 0.5) / fade)
  return o
}
/** Brings recordings to about the loudness of the instruments. */
export function level(x: Float32Array): number {
  let sum = 0
  let n = 0
  let peak = 0
  for (let i = 0; i < x.length; i += 7) {
    const v = Math.abs(x[i])
    peak = Math.max(peak, v)
    if (v > 0.005) {
      sum += v * v
      n++
    }
  }
  return n ? Math.min(0.16 / Math.sqrt(sum / n), 0.95 / peak) : 1
}

export class Tape {
  private gain: GainNode
  private volume: number
  private now?: { run: Run; list: Generator<Piece, never>; next: Piece; t0: number; speed: number }
  constructor(
    private ctx: BaseAudioContext,
    private out: AudioNode,
    readonly audio: Float32Array,
    readonly rate: number,
  ) {
    this.volume = level(audio)
    this.gain = this.fresh()
  }
  private fresh() {
    const g = new GainNode(this.ctx, { gain: this.volume })
    g.connect(this.out)
    return g
  }
  /** Forgets where it is; what has been handed over already still sounds. */
  reset() {
    this.now = undefined
  }
  silence() {
    this.reset()
    const g = this.gain
    const t = this.ctx.currentTime
    g.gain.setValueAtTime(this.volume, t)
    g.gain.linearRampToValueAtTime(0, t + 0.012)
    setTimeout(() => g.disconnect(), 100)
    this.gain = this.fresh()
  }
  /** Hands over all pieces that begin before `horizon`; `when` turns timeline seconds from `pos` on into context time. */
  schedule(runs: Run[], pos: number, end: number, speed: number, when: (t: number) => number, horizon: number) {
    const { hop, fade } = pieces(speed, this.rate)
    for (;;) {
      if (!this.now) {
        const run = runs.find((r) => r.end > pos + 1e-4 && r.t < end - 1e-4)
        if (!run) return
        this.begin(run, Math.max(pos, run.t), speed, when)
      }
      const n = this.now!
      const at = n.t0 + n.next.at
      if (at > horizon) return
      const stop = when(Math.min(n.run.end, end))
      if (at >= stop - 1e-3) {
        const next = runs[runs.indexOf(n.run) + 1]
        if (!next || next.t >= end - 1e-4) return
        this.begin(next, next.t, speed, when)
        continue
      }
      this.sound(at, n.next.from, Math.min(hop, Math.round((stop - at) * this.rate)) + fade, fade)
      n.next = n.list.next().value
    }
  }
  private begin(run: Run, t: number, speed: number, when: (t: number) => number) {
    const list = cut(this.audio, this.rate, run.rec + t - run.t, speed)
    this.now = { run, list, next: list.next().value, t0: when(t), speed }
  }
  private sound(at: number, from: number, n: number, fade: number) {
    const late = Math.max(0, this.ctx.currentTime - at)
    if (late >= n / this.rate || from >= this.audio.length || from + n <= 0) return
    const b = this.ctx.createBuffer(1, n, this.rate)
    b.copyToChannel(shaped(this.audio, from, n, fade), 0)
    const src = new AudioBufferSourceNode(this.ctx, { buffer: b })
    src.connect(this.gain)
    src.start(at + late, late)
  }
}
