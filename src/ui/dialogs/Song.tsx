import { CircleStop, Disc, FileAudio } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { AUDIO_TYPES } from '../../io/files'
import { canCaptureTab, decode, Recorder, tabAudio } from '../../audio/record'
import { keyName } from '../../model/pitch'
import type { Score } from '../../model/types'
import { Listener, type Recording } from '../../transcribe/client'
import type { TranscribeOptions } from '../../transcribe/transcribe'
import { Btn, Field, Modal, Num, Seg } from '../bits'
import * as S from '../store'
import { embedUrl, Video, videoId } from '../youtube'
import { close, pickFile } from './Basics'

type Stage = 'pick' | 'video' | 'work' | 'done'
const clock = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`

export function SongDialog() {
  const [stage, setStage] = useState<Stage>('pick')
  const [link, setLink] = useState('')
  const [id, setId] = useState('')
  const [error, setError] = useState('')
  const [work, setWork] = useState({ x: 0, text: '' })
  const [name, setName] = useState('')
  const [opt, setOpt] = useState<TranscribeOptions>({ beatsPerBar: 'auto', range: 'auto', chords: true, triplets: true })
  const [score, setScore] = useState<Score>()
  const [over, setOver] = useState(false)
  const listener = useRef<Listener>(undefined)
  const run = useRef(0)
  const video = videoId(link)
  useEffect(
    () => () => {
      run.current++
      listener.current?.close()
      listener.current = undefined
    },
    [],
  )

  const analyse = async (rec: Recording | undefined, o: TranscribeOptions, title: string) => {
    const mine = ++run.current
    setError('')
    if (rec) setStage('work')
    else setWork({ x: 0, text: 'Listening again' })
    try {
      listener.current ??= new Listener()
      const r = await listener.current.song(rec, { ...o, title }, (x, text) => mine === run.current && setWork({ x, text }))
      if (mine !== run.current) return
      setScore(r)
      setStage('done')
      setWork({ x: 1, text: '' })
    } catch (e) {
      if (mine !== run.current) return
      setError(e instanceof Error ? e.message : String(e))
      setStage((s) => (s === 'done' ? s : 'pick'))
      setWork({ x: 1, text: '' })
    }
  }
  const file = async (f: File) => {
    const title = f.name.replace(/\.[^.]+$/, '')
    setName(title)
    setError('')
    setStage('work')
    setWork({ x: 0.01, text: 'Reading the file' })
    const mine = ++run.current
    try {
      const rec = await decode(f)
      if (mine !== run.current) return
      if (rec.audio.length / rec.rate > 900) throw new Error('This recording is longer than 15 minutes. Use a shorter excerpt.')
      await analyse(rec, opt, title)
    } catch (e) {
      if (mine !== run.current) return
      setError(e instanceof Error ? e.message : String(e))
      setStage('pick')
    }
  }
  const given = useRef(S.get().songFile)
  useEffect(() => {
    if (given.current) void file(given.current)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const change = (o: Partial<TranscribeOptions>) => {
    const n = { ...opt, ...o }
    setOpt(n)
    if (stage === 'done') void analyse(undefined, n, name)
  }
  const again = stage === 'done' && work.x < 1
  const m = score?.measures[0]
  const notes = score?.parts[0].measures.reduce((a, x) => a + x.staves[0][0].filter((e) => e.notes.length).length, 0)

  return (
    <Modal
      title="From a song"
      close={close}
      foot={
        stage === 'done' && score ? (
          <>
            <Btn className="labelled" onClick={() => (setStage('pick'), setScore(undefined), setLink(''))}>
              Another song
            </Btn>
            <Btn className="primary" disabled={again} onClick={() => void S.openScore(score)}>
              Open the lead sheet
            </Btn>
          </>
        ) : undefined
      }
    >
      {error && <p className="error" role="alert">{error}</p>}
      {stage === 'pick' && (
        <>
          <form
            className="linkrow"
            onSubmit={(e) => {
              e.preventDefault()
              if (!video) return setError('This is not a YouTube link.')
              setError('')
              setId(video)
              setStage('video')
            }}
          >
            <Field label="YouTube link">
              <input autoFocus inputMode="url" value={link} placeholder="https://www.youtube.com/watch?v=…" onChange={(e) => setLink(e.target.value)} />
            </Field>
            <Btn type="submit" className="primary" disabled={!link.trim()}>
              Load
            </Btn>
          </form>
          <button
            type="button"
            className={`drop${over ? ' over' : ''}`}
            onClick={() => pickFile(AUDIO_TYPES, (f) => void file(f))}
            onDragOver={(e) => (e.preventDefault(), setOver(true))}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => {
              e.preventDefault()
              e.stopPropagation()
              setOver(false)
              const f = e.dataTransfer.files[0]
              if (f) void file(f)
            }}
          >
            <FileAudio />
            <b>Choose an audio file or drop it here</b>
            <span>MP3, M4A, WAV, OGG, FLAC, MP4</span>
          </button>
          <p className="tip">
            You get the melody with chord symbols as a draft to correct. A clear lead voice over a light accompaniment works best; dense mixes and choirs are harder. Only use recordings you are allowed to transcribe.
          </p>
        </>
      )}
      {stage === 'video' && <Capture id={id} back={() => setStage('pick')} done={(rec, title) => (setName(title), void analyse(rec, opt, title))} />}
      {stage === 'work' && (
        <div className="working" role="status">
          <progress value={work.x} max={1} />
          <p>{work.text}…</p>
        </div>
      )}
      {stage === 'done' && score && m && (
        <>
          <p className="found">
            <b>{name || 'Untitled'}</b>
            {notes} melody notes, {score.measures.length} bars, {keyName(m.key!.fifths, m.key!.minor)}, {m.meter!.beats}/{m.meter!.unit}, {m.tempo} beats per minute
          </p>
          <div className={again ? 'form dim' : 'form'}>
            <Field label="Beats per minute">
              <span className="line">
                <Num label="Beats per minute" min={30} max={260} value={opt.bpm ?? m.tempo ?? 100} set={(bpm) => change({ bpm })} />
                <Btn className="labelled" onClick={() => change({ bpm: Math.round((opt.bpm ?? m.tempo!) / 2) })}>
                  Half
                </Btn>
                <Btn className="labelled" onClick={() => change({ bpm: Math.round((opt.bpm ?? m.tempo!) * 2) })}>
                  Double
                </Btn>
              </span>
            </Field>
            <Field label="Beats per bar">
              <Seg label="Beats per bar" value={opt.beatsPerBar === 'auto' ? m.meter!.beats : opt.beatsPerBar!} items={[[3, '3'], [4, '4']]} set={(v) => change({ beatsPerBar: v as 3 | 4 })} />
            </Field>
            <Field label="Melody lies">
              <Seg label="Melody lies" value={opt.range!} items={[['auto', 'Anywhere'], ['high', 'High'], ['low', 'Low']]} set={(range) => change({ range })} />
            </Field>
            <Field label="Chords">
              <Seg label="Chords" value={opt.chords ? 'y' : 'n'} items={[['y', 'Yes'], ['n', 'Only melody']]} set={(v) => change({ chords: v === 'y' })} />
            </Field>
          </div>
          <p className="tip">{again ? `${work.text}…` : 'If tempo or bars look wrong, correct them here first; it saves work later. Everything can be edited afterwards.'}</p>
        </>
      )}
    </Modal>
  )
}

function Capture({ id, back, done }: { id: string; back: () => void; done: (r: Recording, title: string) => void }) {
  const frame = useRef<HTMLIFrameElement>(null)
  const vid = useRef<Video>(undefined)
  const rec = useRef<Recorder>(undefined)
  const startAt = useRef<number>(undefined)
  const [, redraw] = useState(0)
  const [on, setOn] = useState(false)
  const [slow, setSlow] = useState(false)
  const [error, setError] = useState('')
  const can = canCaptureTab()

  const finish = () => {
    const r = rec.current
    if (!r) return
    rec.current = undefined
    vid.current?.command('pauseVideo')
    setOn(false)
    if (startAt.current === undefined) {
      r.close()
      return setError('The video did not start. Press play in the video once, then try again.')
    }
    const silent = r.peak < 0.003
    const out = r.stop(startAt.current)
    if (silent) return setError('Only silence was recorded. Check that the video is not muted and that tab audio is shared.')
    if (out.audio.length / out.rate < 4) return setError('That was too short. Record at least a few bars.')
    done(out, vid.current?.info.title ?? '')
  }
  const finishRef = useRef(finish)
  finishRef.current = finish
  useEffect(() => {
    const v = new Video(frame.current!)
    vid.current = v
    v.onInfo = () => {
      redraw((n) => n + 1)
      const r = rec.current
      if (!r) return
      if (v.info.error) {
        rec.current = undefined
        r.close()
        return setOn(false)
      }
      // advertisements do not move the video's own clock
      if (startAt.current === undefined && v.info.state === 1 && v.info.time > 0.02) startAt.current = Math.max(0, r.now - v.info.time - 0.1)
      if (v.info.state === 0 && startAt.current !== undefined) finishRef.current()
    }
    return () => {
      v.close()
      rec.current?.close()
      rec.current = undefined
    }
  }, [id])
  useEffect(() => {
    setSlow(false)
    if (!on) return
    const t = setTimeout(() => setSlow(true), 10_000)
    return () => clearTimeout(t)
  }, [on])
  const start = async () => {
    setError('')
    try {
      const s = await tabAudio()
      const r = await Recorder.open(s)
      rec.current = r
      startAt.current = undefined
      s.getAudioTracks()[0].addEventListener('ended', () => finishRef.current())
      setOn(true)
      const v = vid.current!
      v.command('unMute')
      v.command('setVolume', [100])
      v.command('setPlaybackRate', [1])
      v.command('seekTo', [0, true])
      v.command('playVideo')
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  const info = vid.current?.info
  return (
    <div className="capture">
      <iframe ref={frame} src={embedUrl(id)} title="YouTube video" allow="autoplay; encrypted-media; picture-in-picture" referrerPolicy="strict-origin-when-cross-origin" allowFullScreen />
      {info?.error && <p className="error" role="alert">{info.error === 101 || info.error === 150 ? 'This video is missing, or its owner does not allow it to be played on other sites.' : 'This video cannot be played here.'} You can still use an audio file.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {!can ? (
        <p className="error">This browser cannot record the sound of a tab. Use Chrome or Edge on a computer, or choose an audio file instead.</p>
      ) : on ? (
        <div className="line">
          <Btn className="primary" onClick={finish}>
            <CircleStop /> Stop and transcribe
          </Btn>
          <span role="status">
            {startAt.current === undefined ? (slow ? 'The video has not started. Press play in it, or wait for an advertisement to end.' : 'Waiting for the video to start…') : `Recording ${clock(info?.time ?? 0)} of ${clock(info?.duration ?? 0)}`}
          </span>
        </div>
      ) : info?.error ? (
        <div className="line">
          <Btn className="labelled" onClick={back}>
            Back
          </Btn>
        </div>
      ) : (
        <>
          <ol className="steps">
            <li>Press Record. The browser asks to share this tab: keep “Also share tab audio” on.</li>
            <li>The song plays once from the start. Leave this tab open; it stops by itself at the end.</li>
          </ol>
          <div className="line">
            <Btn className="primary" onClick={() => void start()}>
              <Disc /> Record the song
            </Btn>
            <Btn className="labelled" onClick={back}>
              Back
            </Btn>
          </div>
        </>
      )}
      <p className="tip">The sound stays in your browser. Transcribe only for your own private use, or with permission.</p>
    </div>
  )
}
