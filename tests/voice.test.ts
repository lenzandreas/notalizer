// @vitest-environment node
import fs from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { expect, it } from 'vitest'
import { fft, realFft, realIfft, resample } from '../src/transcribe/dsp'
import { findPulse, pitchCurve, separate } from '../src/transcribe/nets'
import type { Runtime } from '../src/nets/runtime'
import { pulseBars, pulseBeats } from '../src/transcribe/rhythm'
import { syllables, VOICE_RATE } from '../src/transcribe/syllables'
import net from '../src/transcribe/syllables.json'
import { transcribeHum } from '../src/transcribe/transcribe'
import { tuned, voiceNotes } from '../src/transcribe/voice'
import { fOf, match } from './audio/real'
import { runtime } from './nets/runtime'

it('transforms real numbers there and back', () => {
  const x = Float64Array.from({ length: 64 }, (_, i) => Math.sin(i * i))
  const re = x.slice()
  const im = new Float64Array(64)
  fft(re, im)
  const y = realFft(x)
  for (let k = 0; k <= 32; k++) {
    expect(y.re[k]).toBeCloseTo(re[k], 9)
    expect(y.im[k]).toBeCloseTo(im[k], 9)
  }
  realIfft(y.re, y.im).forEach((v, i) => expect(v).toBeCloseTo(x[i], 9))
})
it('puts the pieces of a separated voice together without seams', async () => {
  const x = Float32Array.from({ length: 1_100_000 }, (_, i) => Math.sin(i / 30) * Math.sin(i / 50_000))
  // a network that takes everything for the voice
  const echo: Runtime = {
    open: async () =>
      ({
        run: async ({ mix_spec }: { mix_spec: Float32Array }) => {
          const all = new Float32Array(mix_spec.length * 4)
          all.set(mix_spec, mix_spec.length * 3)
          return { stems_spec: { data: all } }
        },
      }) as never,
    tensor: (d) => d as never,
  }
  const [y] = await separate(echo, x, ['voice'])
  let worst = 0
  for (let i = 0; i < x.length; i++) worst = Math.max(worst, Math.abs(y[i] - x[i]))
  expect(worst).toBeLessThan(1e-3)
})
// "vocadito" no. 14 (Bittner et al., CC BY 4.0), 16 kHz, with the notes a musician wrote down
// the network for syllables has learnt from this recording too, so this guards against breakage and measures nothing
it('writes down real singing', async () => {
  const raw = gunzipSync(fs.readFileSync(new URL('./audio/fixtures/singing.pcm.gz', import.meta.url)))
  const audio = Float32Array.from(new Int16Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)), (v) => v / 32768)
  const truth = JSON.parse(fs.readFileSync(new URL('./audio/fixtures/singing.json', import.meta.url), 'utf8')) as [number, number, number][]
  const curve = await pitchCurve(runtime, audio)
  const attack = syllables(audio, curve, net)
  const notes = tuned(voiceNotes(curve, attack))
  const ref = truth.map(([t, , midi]) => ({ t, midi }))
  expect(fOf(match(ref, notes, 0.1, 0.7).length, ref.length, notes.length)).toBeGreaterThan(0.65)
  const written = transcribeHum(curve, attack, { bpm: 100, start: 0, fifths: 0 })
  expect(written.length).toBeGreaterThan(ref.length * 0.7)
  expect(written.every((n, i) => !i || n.start > written[i - 1].start)).toBe(true)
  expect(audio.length / VOICE_RATE).toBeGreaterThan(5)
})
it('hears the beat of a click track in three', async () => {
  const [rate, bpm] = [22050, 100]
  const x = new Float32Array(rate * 30)
  for (let b = 0; b * (60 / bpm) < 29.9; b++) {
    const at = Math.round((0.5 + (b * 60) / bpm) * rate)
    const [f, a] = b % 3 ? [400, 0.3] : [70, 0.9]
    for (let i = 0; i < rate * 0.15 && at + i < x.length; i++) x[at + i] += a * Math.exp(-i / (rate * 0.04)) * Math.sin((2 * Math.PI * f * i) / rate)
  }
  const pulse = await findPulse(runtime, x)
  const beats = pulseBeats(pulse)!
  expect(Math.abs(beats.bpm - bpm)).toBeLessThan(2)
  const near = beats.times.filter((t) => t > 0.4 && t < 29).map((t) => (t - 0.5) / 0.6)
  expect(near.filter((v) => Math.abs(v - Math.round(v)) < 0.12).length / near.length).toBeGreaterThan(0.9)
  expect(pulseBars(pulse, beats.times, [4, 3]).beats).toBe(3)
})
it('resamples without changing what is heard', () => {
  const tone = (rate: number, hz: number) => Float32Array.from({ length: rate / 5 }, (_, i) => Math.sin((2 * Math.PI * hz * i) / rate))
  for (const [from, to] of [[44100, 22050], [48000, 22050], [48000, 44100], [16000, 44100]]) {
    const [got, want] = [resample(tone(from, 1000), from, to), tone(to, 1000)]
    expect(got.length).toBe(want.length)
    // the ends lack neighbours
    expect(Math.max(...got.slice(100, -100).map((x, i) => Math.abs(x - want[i + 100])))).toBeLessThan(0.01)
  }
  // too high for the new rate
  expect(Math.max(...resample(tone(48000, 15000), 48000, 22050).slice(100, -100).map(Math.abs))).toBeLessThan(0.01)
})
