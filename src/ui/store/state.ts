/** The state of the app, and how components follow it. */
import { useSyncExternalStore } from 'react'
import type { Sound } from '../../audio/player'
import { newScore, uid } from '../../model/score'
import type { Base, Loc, Score } from '../../model/types'
import type { Original } from '../library'

export interface Corner {
  m: number
  row: number
}
export type Sel =
  | { kind: 'none' }
  /** A run of events in one voice; `note` narrows it to one note of a chord */
  | { kind: 'ev'; a: string; b: string; note?: string }
  /** Whole bars with all voices, from a corner to the opposite one; `row` counts the staves of the score */
  | { kind: 'bars'; a: Corner; b: Corner }
  | { kind: 'chord'; id: string }
export type Entry = { kind: 'lyric'; ev: string; verse: number } | { kind: 'chord'; part: number; m: number; tick: number } | { kind: 'after' }
export type Panel = 'edit' | 'lyrics' | 'score' | 'parts' | 'chords' | 'practice'
export type Dialog = null | 'start' | 'export' | 'song' | 'hum' | 'help' | 'new' | 'transpose'
export interface Toast {
  id: number
  text: string
  bad?: boolean
}
export interface State {
  id: string
  score: Score
  sel: Sel
  write: boolean
  dur: Base
  dots: number
  /** Accidental for the next note entered; undefined follows the key */
  alter?: number
  rest: boolean
  /** Writing changes the pitches of the notes that are there and leaves their rhythm */
  repitch: boolean
  /** What is written pushes the later notes or words back instead of replacing what is there */
  insert: boolean
  voice: number
  caret?: Loc & { m: number; tick: number }
  entry?: Entry
  panel: Panel | null
  dialog: Dialog
  toasts: Toast[]
  zoom: number
  dark: boolean
  playing: boolean
  loading?: number
  speed: number
  metronome: boolean
  countIn: number
  loop?: [number, number]
  trainer: number
  canUndo: boolean
  canRedo: boolean
  viewPart: number | null
  /** Long-running file work, shown over the score */
  busy?: { text: string; x: number; cancel?: () => void }
  /** The last score is being fetched as the app starts */
  starting: boolean
  /** The score as it was last saved or opened */
  stored?: { score: Score; updated: number }
  /** Audio file handed to the song dialog */
  songFile?: File
  /** YouTube link handed to the song dialog */
  songLink?: string
  /** Shows the browser's own question whether to install the app, where it offers that */
  install?: () => void
  piano: boolean
  /** Lines fitted to the window instead of paper pages */
  flow: boolean
  /** The scan, PDF or recording the score was read from */
  original?: Original
  sound: Sound
  /** Shows the original, above the score or beside it */
  compare: boolean
  beside: boolean
}

export const saved = (k: string) => {
  try {
    return localStorage.getItem('nz-' + k)
  } catch {
    return null
  }
}
export function keep(k: string, v: string | boolean) {
  try {
    localStorage.setItem('nz-' + k, typeof v === 'string' ? v : v ? '1' : '0')
  } catch {
    /* private mode */
  }
}

/** The score that was open last: in this window if it is loaded again, otherwise in any */
export function lastOpen() {
  try {
    return sessionStorage.getItem('nz-last') ?? saved('last')
  } catch {
    return saved('last')
  }
}
export function rememberOpen(id: string) {
  keep('last', id)
  try {
    sessionStorage.setItem('nz-last', id)
  } catch {
    /* private mode */
  }
}

export let state: State = {
  id: uid('s'),
  score: newScore({ title: '' }),
  sel: { kind: 'none' },
  write: false,
  dur: 4,
  dots: 0,
  rest: false,
  repitch: false,
  insert: false,
  voice: 0,
  panel: typeof innerWidth === 'number' && innerWidth < 900 ? null : 'edit',
  dialog: lastOpen() ? null : 'start',
  starting: !!lastOpen(),
  toasts: [],
  zoom: Number(saved('zoom')) || 1,
  dark: saved('dark') ? saved('dark') === '1' : typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches,
  playing: false,
  speed: 1,
  sound: 'score',
  metronome: false,
  countIn: 0,
  trainer: 0,
  canUndo: false,
  canRedo: false,
  viewPart: null,
  piano: false,
  // from the start only where a page of paper, 794 pixels wide, fits beside the panel, which is open from 900 on
  flow: saved('flow') ? saved('flow') === '1' : typeof innerWidth === 'number' && innerWidth < (innerWidth < 900 ? 834 : 1150),
  compare: saved('compare') ? saved('compare') === '1' : typeof innerWidth === 'number' && innerWidth >= 900,
  beside: saved('beside') ? saved('beside') === '1' : typeof innerWidth === 'number' && (innerWidth >= 1500 || (innerHeight < 500 && innerWidth > innerHeight)),
}
const subs = new Set<() => void>()
export const get = () => state
export function set(p: Partial<State>) {
  state = { ...state, ...p }
  subs.forEach((f) => f())
}
export const useStore = <T>(pick: (s: State) => T): T => useSyncExternalStore((f) => (subs.add(f), () => subs.delete(f)), () => pick(state))

let toastId = 0
export function toast(text: string, bad = false) {
  const id = ++toastId
  set({ toasts: [...state.toasts.slice(-2), { id, text, bad }] })
  setTimeout(() => set({ toasts: state.toasts.filter((t) => t.id !== id) }), bad ? 8000 : 3500)
}
