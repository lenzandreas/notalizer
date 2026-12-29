/** The bar at the top, and the one below it for writing notes. */
import { AudioLines, ChevronDown, CircleHelp, Disc3, Download, FileImage, Menu as MenuIcon, Mic, Moon, PanelRight, Pencil, PianoIcon, Redo2, Sun, TypeOutline, Undo2 } from 'lucide-react'
import { useRef } from 'react'
import * as E from '../model/edit'
import { DYNAMICS, type Artic, type Base } from '../model/types'
import { openLyrics } from './actions'
import { Btn, Kbd, Menu, useMoreSides } from './bits'
import type { Keys } from './shortcuts'
import { AccidentalIcon, DotIcon, GraceIcon, HairpinIcon, NoteIcon, RestIcon, SlurIcon, SpokenIcon, TieIcon, TripletIcon, VoicesIcon } from './icons'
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
      <Btn tip="Undo" keys="Ctrl+Z" disabled={!s.canUndo} onClick={S.undo}>
        <Undo2 />
      </Btn>
      <Btn tip="Redo" keys="Ctrl+Y" disabled={!s.canRedo} onClick={S.redo}>
        <Redo2 />
      </Btn>
      {s.original && (
        <Btn tip={s.original.places ? 'Compare with the original' : 'Hear the original recording'} keys="O" className="labelled" on={s.original.places ? s.compare : s.sound !== 'score'} onClick={S.toggleOriginal}>
          {s.original.places ? <FileImage /> : <Disc3 />}
          <span className="wide-only">Original</span>
        </Btn>
      )}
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
      <Btn tip="Keyboard shortcuts" keys="?" className="roomy" onClick={() => S.set({ dialog: 'help' })}>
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

const DURS: [Base, string, Keys][] = [
  [1, 'Whole note', '1'],
  [2, 'Half note', '2'],
  [4, 'Quarter note', '3'],
  [8, 'Eighth note', '4'],
  [16, 'Sixteenth note', '5'],
  [32, 'Thirty-second note', '6'],
]
const ARTICS: [Artic, string][] = [
  ['stacc', 'Staccato'],
  ['ten', 'Tenuto'],
  ['acc', 'Accent'],
  ['marc', 'Marcato'],
  ['fermata', 'Fermata'],
]

export function NoteBar() {
  const s = useStore((x) => x)
  const ev = S.selEvent(s)?.ev
  const one = ev && s.sel.kind === 'ev' ? S.sounding(ev, s.sel.note) : []
  const alt = s.write ? s.alter : one.length === 1 && !one[0].spoken ? one[0].alter : undefined
  const none = !S.hasSel(s)
  const bar = useRef<HTMLDivElement>(null)
  useMoreSides(bar)
  return (
    <div ref={bar} className="notebar" role="toolbar" aria-label="Notes">
      <Btn tip="Write notes" keys="N" className="pen labelled" on={s.write} onClick={() => S.setWrite(!s.write)}>
        <Pencil />
        <span>Write notes</span>
      </Btn>
      <Btn tip="Piano keys on screen" on={s.piano} onClick={() => S.set({ piano: !s.piano })}>
        <PianoIcon />
      </Btn>
      <i />
      {DURS.map(([b, tip, keys]) => (
        <Btn key={b} tip={tip} keys={keys} disabled={s.repitch} on={s.dur === b && !s.repitch} onClick={() => S.setDur(b)}>
          <NoteIcon base={b} />
        </Btn>
      ))}
      <Btn tip="Dotted" keys="." disabled={s.repitch} on={s.dots === 1 && !s.repitch} onClick={() => S.toggleDots(1)}>
        <DotIcon n={1} />
      </Btn>
      <Btn tip="Rest" keys="R" on={s.write && s.rest} onClick={() => (s.write && !s.repitch ? S.set({ rest: !s.rest }) : S.typeRest())}>
        <RestIcon />
      </Btn>
      <i />
      {([[-1, 'Flat', '-'], [0, 'Natural', '='], [1, 'Sharp', '+']] as const).map(([a, tip, keys]) => (
        <Btn key={a} tip={tip} keys={keys} disabled={none && !s.write} on={alt === a && (a !== 0 || s.write)} onClick={() => S.alter(a)}>
          <AccidentalIcon alter={a} />
        </Btn>
      ))}
      <i />
      <Btn tip="Tie to the next note" keys="T" disabled={none} on={!!ev?.notes.some((n) => n.tie)} onClick={() => S.command((d, ids) => E.toggleTie(d, ids))}>
        <TieIcon />
      </Btn>
      <i />
      <Menu
        labelled
        tip="More for notes"
        face={
          <>
            <span>More</span>
            <ChevronDown className="tiny" />
          </>
        }
      >
        <button type="button" disabled={s.repitch || (s.sel.kind !== 'ev' && !s.write)} aria-pressed={!!ev?.tuplet} onClick={() => S.tuplet(3)}>
          <TripletIcon /> Triplet <Kbd keys="Alt+3" />
        </button>
        <button type="button" disabled={none} onClick={() => S.span('slur')}>
          <SlurIcon /> Slur over the selection <Kbd keys="S" />
        </button>
        <button type="button" disabled={s.sel.kind !== 'ev' || !ev?.notes.length} aria-pressed={!!ev?.graces?.length && s.sel.kind === 'ev'} onClick={S.grace}>
          <GraceIcon /> Grace note before the note <Kbd keys="/" />
        </button>
        <button type="button" disabled={none} aria-pressed={!!ev?.notes.some((n) => n.spoken)} onClick={S.speak}>
          <SpokenIcon /> Spoken, not sung <Kbd keys="Y" />
        </button>
        <button type="button" aria-pressed={s.voice === 1} onClick={() => switchVoice(s.voice ? 0 : 1)}>
          <VoicesIcon /> Second voice on the same staff
        </button>
      </Menu>
      <Menu tip="Articulation and dynamics" disabled={none} face={<><em className="dyn">mf</em><ChevronDown className="tiny" /></>}>
        {ARTICS.map(([a, l]) => (
          <button key={a} type="button" aria-pressed={!!ev?.artics?.includes(a)} onClick={() => S.command((d, ids) => E.toggleArtic(d, ids, a))}>
            {l}
          </button>
        ))}
        <div className="dyns">
          {DYNAMICS.map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={ev?.dyn === v}
              onClick={() => S.dynamic(v)}
            >
              <em className="dyn">{v}</em>
            </button>
          ))}
        </div>
        <button type="button" onClick={() => S.span('cresc')}>
          <HairpinIcon /> Crescendo
        </button>
        <button type="button" onClick={() => S.span('dim')}>
          <HairpinIcon dim /> Diminuendo
        </button>
      </Menu>
      {s.voice === 1 && (
        <Btn tip="Back to the first voice" className="labelled" on onClick={() => switchVoice(0)}>
          Voice 2
        </Btn>
      )}
      <i />
      <Btn tip="Chord symbol" keys="K" className="labelled" onClick={S.startChord}>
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
            <ChevronDown className="tiny" />
          </>
        }
      >
        <button type="button" onClick={() => openLyrics()}>
          All the words as a text <Kbd keys="Shift+L" />
        </button>
        <button type="button" onClick={() => S.startLyrics()}>
          Type note by note <Kbd keys="L" />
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
