/**
 * All keys of the app in one table: what the help dialog says about them, and what they do. Buttons name their key with
 * `keys="Ctrl+Z"`, which must be one of the table. Keys while words are typed are in `score/EntryField` and `panels/LyricsPanel`.
 */
import { respell, toggleTie } from '../model/edit'
import type { Base, Step } from '../model/types'
import { openLyrics, print } from './actions'
import * as S from './store'

/** What a key does; `false` leaves it to the browser. `at` is where the keyboard is. */
type Run = (s: S.State, at: HTMLElement) => false | void | Promise<void>
/**
 * One line of the help and the keys it is about. Keys are named as in `KeyboardEvent.key`, letters in capitals; one that
 * is not listed with Shift does the same with Shift.
 */
const line = <K extends string>(shown: string, help: string, press: Record<K, Run>) => ({ shown, help, press })
/** Something in the help that is not a key */
const hint = (shown: string, help: string) => line(shown, help, {} as Record<never, Run>)

const letters = [...'ABCDEFG'] as Step[]
const each = <T, K extends string>(list: T[], key: (x: T) => K, run: (x: T) => Run) =>
  Object.fromEntries(list.map((x) => [key(x), run(x)])) as Record<K, Run>
const length = (base: Base): Run => () => S.setDur(base)
const step = (by: 1 | -1, more: boolean, bar = false): Run => (_, at) => (at.closest('input[type=range], input[type=radio]') && !bar ? false : S.step(by, more, bar))
const move = (dir: 1 | -1, how: 'semi' | 'dia'): Run => (s) => (S.hasSel(s) ? S.move(dir, how) : false)
const insert: Run = (s) => (s.write ? S.setInsert(!s.insert) : false)
const play = (fromStart: boolean): Run => (_, at) => {
  if (at.closest('button, input, summary, a') && at.closest('.modal, .panel')) return false
  if (fromStart) S.stop()
  void S.togglePlay()
}

export function toggleLoop() {
  const s = S.get()
  if (s.loop) return S.practice({ loop: undefined })
  S.practice({ loop: S.hasSel(s) ? S.selMeasures() : [0, s.score.measures.length - 1] })
}

const writing = [
  line('N', 'Start or stop writing', { N: (s) => S.setWrite(!s.write) }),
  line('A – G', 'Write a note', each(letters, (x) => x, (x) => () => S.typeLetter(x, false))),
  line('Shift + A – G', 'Add a note to the chord', each(letters, (x) => `Shift+${x}` as const, (x) => () => S.typeLetter(x, true))),
  line('0 or R', 'Write a rest', { R: () => S.typeRest(), 0: () => S.typeRest() }),
  line('1 – 6', 'Whole, half, quarter, 8th, 16th, 32nd', { 1: length(1), 2: length(2), 3: length(4), 4: length(8), 5: length(16), 6: length(32) }),
  line('.', 'Dotted', { '.': () => S.toggleDots(1) }),
  line('+  −  =', 'Sharp, flat, natural', { '+': () => S.alter(1), '#': () => S.alter(1), '-': () => S.alter(-1), '=': () => S.alter(0) }),
  line('Alt + 3', 'Triplet (2–7 for others)', each([2, 3, 4, 5, 6, 7] as const, (n) => `Alt+${n}` as const, (n) => () => S.tuplet(n))),
  line('Backspace', 'Take back the last note', { Backspace: () => S.backspace() }),
  hint('Shift + click', 'Add a note to the chord on the staff'),
  hint('Hold, then slide', 'Choose the pitch with a finger, enlarged'),
  line('U or Insert', 'Push later notes back instead of replacing them', { U: insert, Insert: insert }),
  line('Q', 'New pitches, same rhythm', { Q: (s) => (s.repitch ? S.setWrite(false) : S.setRepitch(true)) }),
] as const
const changing = [
  line('↑ ↓', 'By a semitone', { ArrowUp: move(1, 'semi'), ArrowDown: move(-1, 'semi') }),
  line('Alt + ↑ ↓', 'By a step in the key', { 'Alt+ArrowUp': move(1, 'dia'), 'Alt+ArrowDown': move(-1, 'dia') }),
  line('Ctrl + ↑ ↓', 'By an octave', { 'Ctrl+ArrowUp': () => S.move(1, 'octave'), 'Ctrl+ArrowDown': () => S.move(-1, 'octave') }),
  line('T', 'Tie', { T: () => S.command((d, ids) => toggleTie(d, ids)) }),
  line('S', 'Slur', { S: () => S.span('slur') }),
  line('J', 'Other spelling (F♯ / G♭)', { J: () => S.command((d, ids, n) => respell(d, ids, n)) }),
  line('Y', 'Spoken notes, with an x, or sung again', { Y: () => S.speak() }),
  line('/', 'Grace note; then name it with A – G', { '/': () => S.grace() }),
  line('< >', 'Crescendo, diminuendo', { '<': () => S.span('cresc'), '>': () => S.span('dim') }),
  line('Delete', 'Clear', { Delete: () => S.remove() }),
] as const
const moving = [
  line('← →', 'Previous or next note', { ArrowLeft: step(-1, false), ArrowRight: step(1, false) }),
  line('Ctrl + ← →', 'Previous or next bar', { 'Ctrl+ArrowLeft': step(-1, false, true), 'Ctrl+ArrowRight': step(1, false, true) }),
  line('Shift + ← →', 'Extend the selection', {
    'Shift+ArrowLeft': step(-1, true),
    'Shift+ArrowRight': step(1, true),
    'Ctrl+Shift+ArrowLeft': step(-1, true, true),
    'Ctrl+Shift+ArrowRight': step(1, true, true),
  }),
  line('Page ↑ ↓', 'Staff above or below', { PageUp: () => S.stepStaff(-1, false), PageDown: () => S.stepStaff(1, false) }),
  hint('Click in a bar', 'Select the bar'),
  hint('Drag, Shift + click', 'Select several bars and staves'),
  line('Shift + Page ↑ ↓', 'Extend to the staff above or below', {
    'Shift+PageUp': () => S.stepStaff(-1, true),
    'Shift+PageDown': () => S.stepStaff(1, true),
  }),
  line('Ctrl + A', 'Select the whole staff, then everything', { 'Ctrl+A': () => S.selectAll() }),
  line('V', 'Next marked bar', { V: () => S.nextMarked() }),
  line('Shift + V', 'Bar is right, on to the next', { 'Shift+V': () => S.settle() }),
  line('O', 'Show the scan, or hear the recording it was read from', { O: () => S.toggleOriginal() }),
  line('Esc', 'Stop writing, clear the selection', {
    Escape: (s) => {
      if (s.write) S.setWrite(false)
      else S.set({ sel: { kind: 'none' }, entry: undefined })
      // the browser may leave the full screen with it
      return false
    },
  }),
] as const
const rest = [
  line('K', 'Chord symbol at the selection', { K: () => S.startChord() }),
  line('H', 'Slashes instead of the notes, then with their rhythm, then the notes again', { H: () => S.nextSlashes() }),
  line('I', 'Tablature below the staff, then alone, then none', { I: () => S.toggleTab() }),
  line('X', 'Tablature: play the note on another string', { X: () => S.nextString(1), 'Shift+X': () => S.nextString(-1) }),
  line('W', 'Tablature: hammer-on or pull-off, slide, bends, none', { W: () => S.nextPlay() }),
  line('L', 'Lyrics from the selected note', { L: () => S.startLyrics() }),
  hint('Insert', 'While typing lyrics: push later words back'),
  line('Shift + L', 'All the lyrics as a text', { 'Shift+L': () => openLyrics() }),
  line('Space', 'Play or pause', { Space: play(false) }),
  line('Shift + Space', 'Play from the start', { 'Shift+Space': play(true) }),
  line('P', 'Loop the selected bars', { P: () => toggleLoop() }),
  line('M', 'Metronome', { M: (s) => S.practice({ metronome: !s.metronome }) }),
  line('Ctrl + Z / Y', 'Undo, redo', { 'Ctrl+Z': () => S.undo(), 'Ctrl+Shift+Z': () => S.redo(), 'Ctrl+Y': () => S.redo() }),
  line('Ctrl + C / X / V', 'Copy, cut, paste', {
    'Ctrl+C': () => (getSelection()?.toString() ? false : S.copy()),
    'Ctrl+X': () => S.copy(true),
    'Ctrl+V': () => S.paste(),
  }),
  line('Ctrl + D', 'Repeat the selection', { 'Ctrl+D': () => S.duplicate() }),
  line('Ctrl + P', 'Print', { 'Ctrl+P': () => print() }),
] as const
/** Keys the help does not mention */
const quiet = line('', '', {
  '?': () => S.set({ dialog: 'help' }),
  Home: (s) => S.setCaret({ part: 0, staff: 0, voice: s.voice, m: 0, tick: 0 }),
  'Ctrl+S': () => S.flush().then(() => S.toast('Saved in this browser. Use Export for a file.')),
  'Ctrl++': (s) => S.setZoom(s.zoom * 1.15),
  'Ctrl+=': (s) => S.setZoom(s.zoom * 1.15),
  'Ctrl+-': (s) => S.setZoom(s.zoom / 1.15),
  'Ctrl+0': () => S.setZoom(1),
})

/** Shown in the help dialog. */
export const HELP = [
  { name: 'Writing notes', lines: writing },
  { name: 'Changing notes', lines: changing },
  { name: 'Moving and selecting', lines: moving },
  { name: 'Chords, words, playback', lines: rest },
] as const
type KeysOf<L> = L extends { press: infer P } ? keyof P & (string | number) : never
/** A key of the table, such as `T` or `Ctrl+Z` */
export type Keys = `${KeysOf<(typeof HELP)[number]['lines'][number] | typeof quiet>}`

const TABLE = new Map<string, Run>([...HELP.flatMap((x) => [...x.lines]), quiet].flatMap((l) => Object.entries<Run>(l.press)))

/** Where keys write text */
const TYPING = 'input:not([type=checkbox]):not([type=radio]):not([type=range]), textarea, select, [contenteditable]'

export function onKey(e: KeyboardEvent) {
  const s = S.get()
  const at = e.target as HTMLElement
  if (e.defaultPrevented || s.starting || s.dialog || s.busy || at.closest(TYPING)) return
  let key = e.key === ' ' ? 'Space' : e.key.length === 1 ? e.key.toUpperCase() : e.key
  // by its place, because Alt changes the character on some layouts; digits of the number pad write characters with Alt
  if (e.altKey) key = /^Digit(\d)$/.exec(e.code)?.[1] ?? (key.length === 1 ? '' : key)
  const mod = e.altKey ? 'Alt+' : e.ctrlKey || e.metaKey ? 'Ctrl+' : ''
  const run = (e.shiftKey && TABLE.get(`${mod}Shift+${key}`)) || TABLE.get(mod + key)
  if (run && run(s, at) !== false) e.preventDefault()
}
