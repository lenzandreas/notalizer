import { AudioLines, ChevronDown, CircleHelp, Download, Menu as MenuIcon, Mic, Moon, PanelRight, Pencil, PianoIcon, Redo2, Sun, TypeOutline, Undo2 } from 'lucide-react'
import * as E from '../model/edit'
import type { Artic, Base, Dynamic } from '../model/types'
import { Btn, Menu } from './bits'
import { AccidentalIcon, DotIcon, HairpinIcon, NoteIcon, RestIcon, SlurIcon, TieIcon, TripletIcon } from './icons'
import * as S from './store'
import { useStore } from './store'

export function TopBar() {
  const s = useStore((x) => x)
  return (
    <header className="topbar">
      <Btn tip="Scores: new, open, import" className="labelled" onClick={() => S.set({ dialog: 'start' })}>
        <MenuIcon />
        <span className="wide-only">Scores</span>
      </Btn>
      <input className="title" aria-label="Title" placeholder="Untitled" value={s.score.title} onChange={(e) => S.edit((d) => void (d.title = e.target.value), { key: 'title' })} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
      <Btn tip="Undo (Ctrl+Z)" disabled={!s.canUndo} onClick={S.undo}>
        <Undo2 />
      </Btn>
      <Btn tip="Redo (Ctrl+Y)" disabled={!s.canRedo} onClick={S.redo}>
        <Redo2 />
      </Btn>
      <span className="grow" />
      <Btn tip="Get the melody from a song" className="labelled" onClick={() => S.set({ dialog: 'song' })}>
        <AudioLines />
        <span className="wide-only">From a song</span>
      </Btn>
      <Btn tip="Sing or hum a melody" className="labelled" onClick={() => S.set({ dialog: 'hum' })}>
        <Mic />
        <span className="wide-only">Sing</span>
      </Btn>
      <Btn tip="Export or print" className="labelled" onClick={() => S.set({ dialog: 'export' })}>
        <Download />
        <span className="wide-only">Export</span>
      </Btn>
      <Btn tip="Keyboard shortcuts (?)" className="roomy" onClick={() => S.set({ dialog: 'help' })}>
        <CircleHelp />
      </Btn>
      <Btn tip={s.dark ? 'Light surroundings' : 'Dark surroundings'} className="roomy" onClick={() => S.setDark(!s.dark)}>
        {s.dark ? <Sun /> : <Moon />}
      </Btn>
      <Btn tip="Side panel" on={!!s.panel} onClick={() => S.set({ panel: s.panel ? null : 'edit' })}>
        <PanelRight />
      </Btn>
    </header>
  )
}

const DURS: [Base, string][] = [
  [1, 'Whole note (1)'],
  [2, 'Half note (2)'],
  [4, 'Quarter note (3)'],
  [8, 'Eighth note (4)'],
  [16, 'Sixteenth note (5)'],
  [32, 'Thirty-second note (6)'],
]
const ARTICS: [Artic, string][] = [
  ['stacc', 'Staccato'],
  ['ten', 'Tenuto'],
  ['acc', 'Accent'],
  ['marc', 'Marcato'],
  ['fermata', 'Fermata'],
]
const DYNS: Dynamic[] = ['ppp', 'pp', 'p', 'mp', 'mf', 'f', 'ff', 'fff']

export function NoteBar() {
  const s = useStore((x) => x)
  const ev = S.selEvent(s)?.ev
  const alt = s.write ? s.alter : ev?.notes.length === 1 || (s.sel.kind === 'ev' && s.sel.note) ? (ev?.notes.find((n) => n.id === (s.sel as { note?: string }).note) ?? ev?.notes[0])?.alter : undefined
  const none = s.sel.kind !== 'ev'
  return (
    <div className="notebar" role="toolbar" aria-label="Notes">
      <Btn tip="Write notes (N)" className="pen" on={s.write} onClick={() => S.setWrite(!s.write)}>
        <Pencil />
      </Btn>
      <Btn tip="Piano keys on screen" on={s.piano} onClick={() => S.set({ piano: !s.piano })}>
        <PianoIcon />
      </Btn>
      <i />
      {DURS.map(([b, tip]) => (
        <Btn key={b} tip={tip} on={s.dur === b} onClick={() => S.setDur(b)}>
          <NoteIcon base={b} />
        </Btn>
      ))}
      <Btn tip="Dotted (.)" on={s.dots === 1} onClick={() => S.toggleDots(1)}>
        <DotIcon n={1} />
      </Btn>
      <Btn tip="Rest (R)" on={s.write && s.rest} onClick={() => (s.write ? S.set({ rest: !s.rest }) : S.typeRest())}>
        <RestIcon />
      </Btn>
      <Btn tip="Triplet (Alt+3)" disabled={none && !s.write} on={!!ev?.tuplet} onClick={() => S.tuplet(3)}>
        <TripletIcon />
      </Btn>
      <i />
      {([[-1, 'Flat (−)'], [0, 'Natural (=)'], [1, 'Sharp (+)']] as const).map(([a, tip]) => (
        <Btn key={a} tip={tip} disabled={none && !s.write} on={alt === a && (a !== 0 || s.write)} onClick={() => S.alter(a)}>
          <AccidentalIcon alter={a} />
        </Btn>
      ))}
      <i />
      <Btn tip="Tie to the next note (T)" disabled={none} on={!!ev?.notes.some((n) => n.tie)} onClick={() => S.command((d, ids) => E.toggleTie(d, ids))}>
        <TieIcon />
      </Btn>
      <Btn tip="Slur over the selection (S)" disabled={none} onClick={() => S.command((d, ids) => E.toggleSpan(d, ids, 'slur'))}>
        <SlurIcon />
      </Btn>
      <Menu tip="Articulation and dynamics" disabled={none} face={<><em className="dyn">mf</em><ChevronDown className="tiny" /></>}>
        {ARTICS.map(([a, l]) => (
          <button key={a} type="button" aria-pressed={!!ev?.artics?.includes(a)} onClick={() => S.command((d, ids) => E.toggleArtic(d, ids, a))}>
            {l}
          </button>
        ))}
        <div className="dyns">
          {DYNS.map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={ev?.dyn === v}
              onClick={() =>
                S.command((d, ids) => {
                  const f = S.findEvent(d, ids[0])
                  if (f) f.ev.dyn = f.ev.dyn === v ? undefined : v
                })
              }
            >
              <em className="dyn">{v}</em>
            </button>
          ))}
        </div>
        <button type="button" onClick={() => S.command((d, ids) => E.toggleSpan(d, ids, 'cresc'))}>
          <HairpinIcon /> Crescendo
        </button>
        <button type="button" onClick={() => S.command((d, ids) => E.toggleSpan(d, ids, 'dim'))}>
          <HairpinIcon dim /> Diminuendo
        </button>
      </Menu>
      <Btn tip="Second voice on the same staff" className="labelled" on={s.voice === 1} onClick={() => switchVoice(s.voice ? 0 : 1)}>
        Voice {s.voice + 1}
      </Btn>
      <i />
      <Btn tip="Chord symbol (K)" className="labelled" onClick={S.startChord}>
        <b>Am7</b>
        <span>Chord</span>
      </Btn>
      <Menu
        labelled
        tip="Lyrics"
        face={
          <>
            <TypeOutline />
            <span>Lyrics</span>
            <ChevronDown className="small" />
          </>
        }
      >
        <button type="button" onClick={() => S.set({ dialog: 'lyrics' })}>
          Paste or type a text… <kbd>Shift L</kbd>
        </button>
        <button type="button" onClick={() => S.startLyrics()}>
          Type note by note <kbd>L</kbd>
        </button>
      </Menu>
    </div>
  )
}
function switchVoice(voice: number) {
  const s = S.get()
  const p = S.selEvent()?.pos ?? s.caret
  S.set({ voice })
  if (s.write && p) S.setCaret({ part: p.part, staff: p.staff, voice, m: p.m, tick: s.caret?.tick ?? p.tick })
  else if (p && s.score.parts[p.part].measures[p.m].staves[p.staff][voice]?.length) S.setCaret({ part: p.part, staff: p.staff, voice, m: p.m, tick: 0 })
}
