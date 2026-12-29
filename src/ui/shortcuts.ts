import * as E from '../model/edit'
import type { Base, Step } from '../model/types'
import { openLyrics, print } from './actions'
import * as S from './store'

/** Shown in the help dialog. */
export const HELP: [string, [string, string][]][] = [
  ['Writing notes', [
    ['N', 'Start or stop writing'],
    ['A – G', 'Write a note'],
    ['Shift + A – G', 'Add a note to the chord'],
    ['0 or R', 'Write a rest'],
    ['1 – 6', 'Whole, half, quarter, 8th, 16th, 32nd'],
    ['.', 'Dotted'],
    ['+  −  =', 'Sharp, flat, natural'],
    ['Alt + 3', 'Triplet (2–7 for others)'],
    ['Backspace', 'Take back the last note'],
    ['Shift + click', 'Add a note to the chord on the staff'],
    ['Hold, then slide', 'Choose the pitch with a finger, enlarged'],
    ['U or Insert', 'Push later notes back instead of replacing them'],
    ['Q', 'New pitches, same rhythm'],
  ]],
  ['Changing notes', [
    ['↑ ↓', 'By a semitone'],
    ['Alt + ↑ ↓', 'By a step in the key'],
    ['Ctrl + ↑ ↓', 'By an octave'],
    ['T', 'Tie'],
    ['S', 'Slur'],
    ['J', 'Other spelling (F♯ / G♭)'],
    ['Y', 'Spoken notes, with an x, or sung again'],
    ['/', 'Grace note; then name it with A – G'],
    ['< >', 'Crescendo, diminuendo'],
    ['Delete', 'Clear'],
  ]],
  ['Moving and selecting', [
    ['← →', 'Previous or next note'],
    ['Ctrl + ← →', 'Previous or next bar'],
    ['Shift + ← →', 'Extend the selection'],
    ['Page ↑ ↓', 'Staff above or below'],
    ['Click in a bar', 'Select the bar'],
    ['Drag, Shift + click', 'Select several bars and staves'],
    ['Shift + Page ↑ ↓', 'Extend to the staff above or below'],
    ['Ctrl + A', 'Select the whole staff, then everything'],
    ['V', 'Next marked bar'],
    ['Shift + V', 'Bar is right, on to the next'],
    ['O', 'Show the scan, or hear the recording it was read from'],
    ['Esc', 'Stop writing, clear the selection'],
  ]],
  ['Chords, words, playback', [
    ['K', 'Chord symbol at the selection'],
    ['H', 'Slashes instead of the notes, then with their rhythm, then the notes again'],
    ['I', 'Tablature below the staff, then alone, then none'],
    ['X', 'Tablature: play the note on another string'],
    ['W', 'Tablature: hammer-on or pull-off, slide, bends, none'],
    ['L', 'Lyrics from the selected note'],
    ['Insert', 'While typing lyrics: push later words back'],
    ['Shift + L', 'All the lyrics as a text'],
    ['Space', 'Play or pause'],
    ['Shift + Space', 'Play from the start'],
    ['P', 'Loop the selected bars'],
    ['M', 'Metronome'],
    ['Ctrl + Z / Y', 'Undo, redo'],
    ['Ctrl + C / X / V', 'Copy, cut, paste'],
    ['Ctrl + D', 'Repeat the selection'],
    ['Ctrl + P', 'Print'],
  ]],
]
const BASE_KEYS: Record<string, Base> = { 1: 1, 2: 2, 3: 4, 4: 8, 5: 16, 6: 32 }

export function toggleLoop() {
  const s = S.get()
  if (s.loop) return S.practice({ loop: undefined })
  S.practice({ loop: S.hasSel(s) ? S.selMeasures() : [0, s.score.measures.length - 1] })
}
export function onKey(e: KeyboardEvent) {
  const s = S.get()
  const t = e.target as HTMLElement
  if (e.defaultPrevented || s.starting || s.dialog || s.busy || t.closest('input:not([type=checkbox]):not([type=radio]):not([type=range]), textarea, select, [contenteditable]')) return
  const mod = e.ctrlKey || e.metaKey
  const k = e.key
  const low = k.toLowerCase()
  const done = () => e.preventDefault()
  if (mod && !e.altKey) {
    if (low === 'z') return done(), e.shiftKey ? S.redo() : S.undo()
    if (low === 'y') return done(), S.redo()
    if (low === 'c' && !getSelection()?.toString()) return done(), S.copy()
    if (low === 'x') return done(), S.copy(true)
    if (low === 'v') return done(), S.paste()
    if (low === 'd') return done(), S.duplicate()
    if (low === 'a') return done(), S.selectAll()
    if (low === 'p') return done(), void print()
    if (low === 's') return done(), void S.flush().then(() => S.toast('Saved in this browser. Use Export for a file.'))
    if (k === 'ArrowUp' || k === 'ArrowDown') return done(), S.move(k === 'ArrowUp' ? 1 : -1, 'octave')
    if (k === 'ArrowLeft' || k === 'ArrowRight') return done(), S.step(k === 'ArrowRight' ? 1 : -1, e.shiftKey, true)
    if (k === '+' || k === '=') return done(), S.setZoom(s.zoom * 1.15)
    if (k === '-') return done(), S.setZoom(s.zoom / 1.15)
    if (k === '0') return done(), S.setZoom(1)
    return
  }
  // Alt+digit: tuplet; use the code because Alt changes the character on some layouts
  if (e.altKey && /^Digit[2-7]$/.test(e.code)) return done(), S.tuplet(Number(e.code[5]))
  if (k === 'ArrowUp' || k === 'ArrowDown') {
    if (!S.hasSel(s)) return
    return done(), S.move(k === 'ArrowUp' ? 1 : -1, e.altKey ? 'dia' : 'semi')
  }
  if (e.altKey) return
  const onButton = !!t.closest('button, input, summary, a')
  switch (k) {
    case ' ':
      if (onButton && t.closest('.modal, .panel')) return
      done()
      if (e.shiftKey) S.stop()
      return void S.togglePlay()
    case 'ArrowLeft':
    case 'ArrowRight':
      if (t.closest('input[type=range], input[type=radio]')) return
      return done(), S.step(k === 'ArrowRight' ? 1 : -1, e.shiftKey)
    case 'PageUp':
    case 'PageDown':
      return done(), S.stepStaff(k === 'PageDown' ? 1 : -1, e.shiftKey)
    case 'Home':
      return done(), S.setCaret({ part: 0, staff: 0, voice: s.voice, m: 0, tick: 0 })
    case 'Escape':
      if (s.write) return S.setWrite(false)
      return S.set({ sel: { kind: 'none' }, entry: undefined })
    case 'Backspace':
      return done(), S.backspace()
    case 'Insert':
      if (s.write) S.setInsert(!s.insert)
      return
    case 'Delete':
      return done(), S.remove()
    case '.':
      return done(), S.toggleDots(1)
    case '+':
    case '#':
      return S.alter(1)
    case '-':
      return S.alter(-1)
    case '=':
      return S.alter(0)
    case '<':
      return S.span('cresc')
    case '>':
      return S.span('dim')
    case '/':
      return done(), S.grace()
    case '?':
      return done(), S.set({ dialog: 'help' })
    case '0':
      return S.typeRest()
  }
  if (BASE_KEYS[k]) return S.setDur(BASE_KEYS[k])
  // physical Shift + letter arrives as upper case
  if (/^[a-g]$/.test(low) && k.length === 1) return done(), S.typeLetter(k.toUpperCase() as Step, e.shiftKey)
  switch (low) {
    case 'n':
      return S.setWrite(!s.write)
    case 'r':
      return S.typeRest()
    case 't':
      return S.command((d, ids) => E.toggleTie(d, ids))
    case 's':
      return S.span('slur')
    case 'q':
      return s.repitch ? S.setWrite(false) : S.setRepitch(true)
    case 'v':
      return e.shiftKey ? S.settle() : S.nextMarked()
    case 'o':
      return S.toggleOriginal()
    case 'h':
      return S.nextSlashes()
    case 'i':
      return S.toggleTab()
    case 'w':
      return S.nextPlay()
    case 'x':
      return S.nextString(e.shiftKey ? -1 : 1)
    case 'u':
      if (s.write) S.setInsert(!s.insert)
      return
    case 'j':
      return S.command((d, ids, n) => E.respell(d, ids, n))
    case 'y':
      return S.speak()
    case 'k':
      return done(), S.startChord()
    case 'l':
      return done(), e.shiftKey ? openLyrics() : S.startLyrics()
    case 'm':
      return S.practice({ metronome: !s.metronome })
    case 'p':
      return toggleLoop()
  }
}
