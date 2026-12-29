/** The panel at the side with its tabs. */
import { Guitar, Headphones, ListMusic, SlidersHorizontal, SquarePen, TypeOutline, X } from 'lucide-react'
import { Btn } from './bits'
import * as S from './store'
import { useStore, type Panel as PanelId } from './store'
import { EditPanel } from './panels/EditPanel'
import { LyricsPanel } from './panels/LyricsPanel'
import { ScorePanel } from './panels/ScorePanel'
import { PartsPanel } from './panels/PartsPanel'
import { ChordsPanel } from './panels/ChordsPanel'
import { PracticePanel } from './panels/PracticePanel'

const TABS: [PanelId, string, typeof SquarePen][] = [
  ['edit', 'Edit', SquarePen],
  ['lyrics', 'Lyrics', TypeOutline],
  ['score', 'Score', SlidersHorizontal],
  ['parts', 'Parts', ListMusic],
  ['chords', 'Chords', Guitar],
  ['practice', 'Practice', Headphones],
]
export function Panel() {
  const panel = useStore((s) => s.panel)
  if (!panel) return null
  return (
    <aside className="panel" aria-label="Details">
      <nav role="tablist">
        {TABS.map(([id, name, Icon]) => (
          <button key={id} type="button" role="tab" aria-selected={panel === id} onClick={() => S.set({ panel: id })}>
            <Icon />
            {name}
          </button>
        ))}
        <Btn tip="Close" className="narrow-only" onClick={() => S.set({ panel: null })}>
          <X />
        </Btn>
      </nav>
      <div className="content" role="tabpanel">
        {panel === 'edit' && <EditPanel />}
        {panel === 'lyrics' && <LyricsPanel />}
        {panel === 'score' && <ScorePanel />}
        {panel === 'parts' && <PartsPanel />}
        {panel === 'chords' && <ChordsPanel />}
        {panel === 'practice' && <PracticePanel />}
      </div>
    </aside>
  )
}
