/** Names of pitches, their place in the staff, keys and transposition. */
import type { ClefName, Pitch, Step } from './types'

export const STEPS: Step[] = ['C', 'D', 'E', 'F', 'G', 'A', 'B']
const SEMI = [0, 2, 4, 5, 7, 9, 11]
/** Letters along the line of fifths, starting at F = -1. */
const LOF: Step[] = ['F', 'C', 'G', 'D', 'A', 'E', 'B']

export const mod = (a: number, b: number) => ((a % b) + b) % b
export const stepIndex = (s: Step) => STEPS.indexOf(s)
export const midiOf = (p: Pitch) => (p.octave + 1) * 12 + SEMI[stepIndex(p.step)] + p.alter
export const pcOf = (p: { step: Step; alter: number }) => mod(SEMI[stepIndex(p.step)] + p.alter, 12)
export const diaOf = (p: Pitch) => p.octave * 7 + stepIndex(p.step)

/** Position on the line of fifths, C = 0. */
export const lofOf = (p: { step: Step; alter: number }) => LOF.indexOf(p.step) - 1 + 7 * p.alter
export function fromLof(n: number): { step: Step; alter: number } {
  return { step: LOF[mod(n + 1, 7)], alter: Math.floor((n + 1) / 7) }
}

/** Alteration the key signature applies to a letter. */
export function keyAlter(fifths: number, step: Step): number {
  const i = LOF.indexOf(step)
  if (fifths > 0) return i < fifths ? 1 : 0
  return 6 - i < -fifths ? -1 : 0
}

/** Best spelling for a pitch class in a key: prefers scale tones, then #4 #1 #5 / b7 b3. */
export function spellPc(pc: number, fifths: number): { step: Step; alter: number } {
  for (const off of [0, 1, 2, 3, 4, 5, -1, 6, -2, 7, -3, 8]) {
    const n = fifths + off
    if (mod(n * 7, 12) === mod(pc, 12)) return fromLof(n)
  }
  return fromLof(0)
}
export function spellMidi(midi: number, fifths: number): Pitch {
  const s = spellPc(midi, fifths)
  const octave = Math.round((midi - pcOf(s)) / 12) - 1
  const p = { ...s, octave }
  // B# / Cb cross the octave boundary
  while (midiOf(p) < midi) p.octave++
  while (midiOf(p) > midi) p.octave--
  return p
}

export function transposePitch<T extends Pitch>(p: T, dia: number, chrom: number): T {
  const d = diaOf(p) + dia
  const q = { ...p, step: STEPS[mod(d, 7)], octave: Math.floor(d / 7), alter: 0 }
  q.alter = midiOf(p) + chrom - midiOf(q)
  if (Math.abs(q.alter) > 2) return { ...q, ...spellMidi(midiOf(p) + chrom, 0) }
  return q
}
export function transposeName(p: { step: Step; alter: number }, dia: number, chrom: number): { step: Step; alter: number } {
  const q = transposePitch({ ...p, octave: 4 }, dia, chrom)
  if (Math.abs(q.alter) > 1) return spellPc(pcOf(q), 0)
  return { step: q.step, alter: q.alter }
}

/** Interval and new key for transposing by semitones, choosing the simplest key signature. */
export function transposition(semis: number, fifths: number): { dia: number; chrom: number; fifths: number } {
  let best = 99
  for (let f = -6; f <= 6; f++) if (mod(f - fifths - semis * 7, 12) === 0 && (Math.abs(f) < Math.abs(best) || (Math.abs(f) === Math.abs(best) && Math.sign(f) === Math.sign(fifths)))) best = f
  const d = best - fifths
  const k = (semis - 7 * d) / 12
  return { dia: 4 * d + 7 * k, chrom: semis, fifths: best }
}
/** Fifths shift applied to the key signature of a part with this written→sounding transposition. */
export const writtenFifths = (fifths: number, t: { chrom: number; dia: number }) => {
  if (!mod(t.chrom, 12)) return fifths
  let f = fifths + mod(-t.chrom * 7, 12)
  while (f > 6) f -= 12
  return f
}

/** Diatonic position (diaOf) of the middle staff line. */
export const CLEF_MID: Record<ClefName, number> = {
  G: 4 * 7 + 6, // B4
  G8vb: 3 * 7 + 6, // B3: this clef states the sounding octave itself
  F: 3 * 7 + 1, // D3
  C: 4 * 7, // C4
  T: 3 * 7 + 5, // A3
  perc: 4 * 7 + 6,
}
export const pitchFromDia = (d: number): Pitch => ({ step: STEPS[mod(d, 7)], octave: Math.floor(d / 7), alter: 0 })

const ACC = { '-2': '𝄫', '-1': '♭', '0': '', '1': '♯', '2': '𝄪' } as Record<string, string>
export const nameOf = (p: { step: Step; alter: number }) => p.step + ACC[p.alter]
export const pitchLabel = (p: Pitch) => nameOf(p) + p.octave

export const MAJOR_KEYS = ['C♭', 'G♭', 'D♭', 'A♭', 'E♭', 'B♭', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F♯', 'C♯']
export const MINOR_KEYS = ['A♭', 'E♭', 'B♭', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F♯', 'C♯', 'G♯', 'D♯', 'A♯']
export const keyName = (fifths: number, minor?: boolean) => (minor ? MINOR_KEYS : MAJOR_KEYS)[fifths + 7] + (minor ? ' minor' : ' major')

/** Percussion staff position → General MIDI drum key and notehead. */
export const DRUMS: { step: Step; octave: number; midi: number; x?: boolean; name: string }[] = [
  { step: 'D', octave: 4, midi: 44, x: true, name: 'Pedal hi-hat' },
  { step: 'E', octave: 4, midi: 35, name: 'Bass drum 2' },
  { step: 'F', octave: 4, midi: 36, name: 'Bass drum' },
  { step: 'A', octave: 4, midi: 43, name: 'Floor tom' },
  { step: 'B', octave: 4, midi: 45, name: 'Low tom' },
  { step: 'C', octave: 5, midi: 38, name: 'Snare' },
  { step: 'D', octave: 5, midi: 47, name: 'Mid tom' },
  { step: 'E', octave: 5, midi: 50, name: 'High tom' },
  { step: 'F', octave: 5, midi: 51, x: true, name: 'Ride' },
  { step: 'G', octave: 5, midi: 42, x: true, name: 'Hi-hat' },
  { step: 'A', octave: 5, midi: 49, x: true, name: 'Crash' },
  { step: 'G', octave: 4, midi: 37, x: true, name: 'Side stick' },
]
/** The drum that marks the rhythm of spoken notes: a side stick */
export const SPOKEN = 37
export const drumOf = (p: { step: Step; octave: number }) => DRUMS.find((d) => d.step === p.step && d.octave === p.octave) ?? DRUMS[5]
