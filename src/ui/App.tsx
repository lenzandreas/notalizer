/** The whole window: bars, panel, score, dialogs, messages, and files dropped on it. */
import { lazy, Suspense, useEffect, useState } from 'react'
import { openAny } from './actions'
import { Guard } from './bits'
import { ExportDialog, HelpDialog, NewDialog, StartDialog, TransposeDialog } from './dialogs/Basics'
import { HumDialog } from './dialogs/Hum'
import { SongDialog } from './dialogs/Song'
import { Original, useRoom } from './Original'
import { Panel } from './Panel'
import { ScoreView } from './score/ScoreView'
import { onKey } from './shortcuts'
import { takeShared } from './shared'
import * as S from './store'
import { useStore } from './store'
import { NoteBar, TopBar } from './Toolbar'
import { Transport } from './Transport'

const Piano = lazy(() => import('./Piano').then((m) => ({ default: m.Piano })))
const DIALOGS = { start: StartDialog, new: NewDialog, export: ExportDialog, help: HelpDialog, transpose: TransposeDialog, song: SongDialog, hum: HumDialog }

export function App() {
  const dialog = useStore((s) => s.dialog)
  const dark = useStore((s) => s.dark)
  const piano = useStore((s) => s.piano)
  const title = useStore((s) => s.score.title)
  const compare = useStore((s) => !!s.original?.places && s.compare)
  const roomy = useRoom()
  const beside = useStore((s) => s.beside) && roomy
  const [over, setOver] = useState(false)
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  }, [dark])
  useEffect(() => {
    document.title = title ? `${title} – Notalizer` : 'Notalizer'
  }, [title])
  useEffect(() => {
    const hide = () => document.visibilityState === 'hidden' && void S.flush()
    const leave = () => void S.flush()
    addEventListener('keydown', onKey)
    document.addEventListener('visibilitychange', hide)
    addEventListener('pagehide', leave)
    void S.openLast().then(takeShared)
    return () => {
      removeEventListener('keydown', onKey)
      document.removeEventListener('visibilitychange', hide)
      removeEventListener('pagehide', leave)
    }
  }, [])
  const D = dialog && DIALOGS[dialog]
  return (
    <div
      className="app"
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setOver(false)}
      onDrop={(e) => {
        e.preventDefault()
        setOver(false)
        const f = e.dataTransfer.files[0]
        if (f) void openAny(f)
      }}
    >
      <TopBar />
      <NoteBar />
      <main>
        <div className={beside ? 'compare beside' : 'compare'}>
          {compare && (
            <Guard>
              <Original />
            </Guard>
          )}
          <Guard>
            <ScoreView />
          </Guard>
        </div>
        <Guard>
          <Panel />
        </Guard>
      </main>
      {piano && (
        <Suspense>
          <Piano />
        </Suspense>
      )}
      <Transport />
      {D && (
        <Guard key={dialog}>
          <D />
        </Guard>
      )}
      <Busy />
      <Toasts />
      {over && !dialog && <div className="dropzone">Drop a score or a song to open it</div>}
    </div>
  )
}
function Busy() {
  const busy = useStore((s) => s.busy)
  if (!busy) return null
  return (
    <div className="busy" role="status" popover="manual" ref={(e) => void (e?.isConnected && !e.matches(':popover-open') && e.showPopover())}>
      <p>{busy.text}…</p>
      <progress value={busy.x || undefined} max={1} />
      {busy.cancel && (
        <button type="button" className="btn" onClick={busy.cancel}>
          Cancel
        </button>
      )}
    </div>
  )
}
function Toasts() {
  const toasts = useStore((s) => s.toasts)
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => (
        <p key={t.id} className={t.bad ? 'bad' : ''}>
          {t.text}
        </p>
      ))}
    </div>
  )
}
