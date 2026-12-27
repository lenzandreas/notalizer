import { CircleStop, Mic, Play } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { microphone, Recorder } from '../../audio/record'
import { player } from '../../audio/player'
import { tempoUnit } from '../../model/duration'
import * as E from '../../model/edit'
import { barNumber, voiceOf, keyAt, meterAt, tempoAt } from '../../model/score'
import { buildScore, estimateKey, histogram, octaveFit, type RawNote } from '../../model/quantize'
import { PPQ, type Score } from '../../model/types'
import { Listener, type Recording } from '../../transcribe/client'
import { Btn, Field, Modal, Num, Seg, Switch } from '../bits'
import { MeterSelect } from '../panels/choices'
import * as S from '../store'
import { useStore } from '../store'
import { close } from './Basics'

const isEmpty = (s: Score) => !s.parts.some((p) => p.measures.some((m) => m.staves.some((st) => st.some((v) => v.some((e) => e.notes.length)))))

export function HumDialog() {
  const st = useStore((s) => s)
  const blank = isEmpty(st.score)
  const target = S.selMeasures(st)[0]
  const [where, setWhere] = useState<'new' | 'here'>(blank ? 'new' : 'here')
  const here = where === 'here'
  const [bpm, setBpm] = useState(blank ? 90 : tempoAt(st.score, target))
  const [meter, setMeter] = useState(blank ? { beats: 4, unit: 4 } : meterAt(st.score, target))
  const [click, setClick] = useState(false)
  const [stage, setStage] = useState<'ready' | 'rec' | 'work' | 'done'>('ready')
  const [work, setWork] = useState(0)
  const [error, setError] = useState('')
  const [beat, setBeat] = useState(0)
  const [level, setLevel] = useState(0)
  const [notes, setNotes] = useState<RawNote[]>([])
  const [keep, setKeep] = useState<Recording>()
  /** When the first beat falls in the recording */
  const [first, setFirst] = useState(0)
  const rec = useRef<Recorder>(undefined)
  const t0 = useRef(0)
  const listener = useRef<Listener>(undefined)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      rec.current?.close()
      listener.current?.close()
    }
  }, [])
  const quarters = bpm * tempoUnit(meter)
  const beatLen = (60 / quarters) * (4 / meter.unit)

  const start = async () => {
    setError('')
    try {
      player.pause()
      S.set({ playing: false })
      const r = await Recorder.open(await microphone())
      if (!alive.current) return r.close()
      rec.current = r
      t0.current = r.now + 0.25 + meter.beats * beatLen
      setStage('rec')
      const c = r.ctx
      const tick = (k: number) => {
        const t = t0.current + k * beatLen
        const o = c.createOscillator()
        const g = c.createGain()
        o.frequency.value = ((k % meter.beats) + meter.beats) % meter.beats === 0 ? 1600 : 1100
        g.gain.setValueAtTime(k < 0 ? 0.35 : 0.2, t)
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.05)
        o.connect(g).connect(c.destination)
        o.start(t)
        o.stop(t + 0.06)
      }
      let k = -meter.beats
      const loop = () => {
        if (rec.current !== r) return
        while (t0.current + k * beatLen < r.now + 0.3 && (k < 0 || click)) tick(k++)
        setBeat(Math.floor((r.now - t0.current) / beatLen))
        setLevel(r.level)
        if (r.now - t0.current > 300) return void stop()
        requestAnimationFrame(loop)
      }
      loop()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  const stop = async () => {
    const r = rec.current
    if (!r) return
    rec.current = undefined
    // sound arrives late by the way through the speakers and the microphone
    const latency = Math.min(0.25, (r.ctx.outputLatency || 0.02) + ((r.stream.getAudioTracks()[0]?.getSettings() as { latency?: number })?.latency ?? 0.01))
    const from = Math.max(0, t0.current - 0.3)
    const audio = r.stop(from)
    if (audio.audio.length / audio.rate < 1) {
      setStage('ready')
      return setError('That was too short.')
    }
    setKeep(audio)
    setFirst(t0.current - from + latency)
    setStage('work')
    setWork(0)
    try {
      listener.current ??= new Listener()
      const n = await listener.current.hum(audio, { bpm: quarters, start: t0.current - from + latency, fifths: 0 }, setWork)
      if (!alive.current) return
      if (!n.length) throw new Error('No melody was heard. Sing a little louder or closer to the microphone, on “la” or “da”.')
      setNotes(n)
      setStage('done')
    } catch (e) {
      if (!alive.current) return
      setError(e instanceof Error ? e.message : String(e))
      setStage('ready')
    }
  }
  const use = () => {
    const key = here ? keyAt(st.score, target) : estimateKey(histogram(notes))
    const oct = octaveFit(notes)
    const list = notes.map((n) => ({ ...n, midi: n.midi + oct }))
    const pos = S.selEvent()?.pos ?? { part: 0, staff: 0, voice: 0, m: target }
    const p = st.score.parts[pos.part]
    const s = buildScore({
      title: '',
      tempo: bpm,
      meter,
      key,
      tracks: [{ name: here ? p.name : 'Melody', ...(here && { instrument: { name: p.name, abbr: p.abbr, program: p.program, clefs: [p.clefs[0]], transpose: p.transpose, group: '' } }), ...(!here && { program: 52 }), notes: list }],
      quant: { legato: PPQ / 2 },
      heard: (tick) => first + ((tick / PPQ) * 60) / quarters,
    })
    if (!here) return void S.openScore(s).then(() => keep && S.addRecording(keep, 'Your singing'))
    S.edit((d) => {
      const at = voiceOf(d, { part: pos.part, staff: pos.staff, voice: 0 }, target)[0]
      const clip = E.copyEvents(s, s.parts[0].measures.flatMap((m) => m.staves[0][0].map((e) => e.id)))
      if (at && clip) E.pasteClip(d, at.id, clip)
    })
    close()
  }
  const hear = () => {
    if (!keep) return
    const c = new AudioContext()
    const b = c.createBuffer(1, keep.audio.length, keep.rate)
    b.copyToChannel(keep.audio as Float32Array<ArrayBuffer>, 0)
    const n = c.createBufferSource()
    n.buffer = b
    n.connect(c.destination)
    n.onended = () => void c.close()
    n.start()
  }
  return (
    <Modal
      title="Sing or hum"
      close={close}
      foot={
        stage === 'ready' ? (
          <Btn className="primary" onClick={() => void start()}>
            <Mic /> Start with a one-bar count-in
          </Btn>
        ) : stage === 'rec' ? (
          <Btn className="primary" onClick={() => void stop()}>
            <CircleStop /> Done
          </Btn>
        ) : stage === 'done' ? (
          <>
            <Btn className="labelled" onClick={() => setStage('ready')}>
              Try again
            </Btn>
            <Btn className="primary" onClick={use}>
              {here ? `Put it in from bar ${barNumber(st.score, target)}` : 'Create the score'}
            </Btn>
          </>
        ) : undefined
      }
    >
      {error && <p className="error" role="alert">{error}</p>}
      {stage === 'ready' && (
        <>
          {!blank && <Seg label="Where to" value={where} items={[['here', `Into this score, bar ${barNumber(st.score, target)}`], ['new', 'New score']]} set={(w) => (setWhere(w), w === 'here' && (setBpm(tempoAt(st.score, target)), setMeter(meterAt(st.score, target))))} />}
          <div className="form">
            <Field label="Beats per minute">
              <Num label="Beats per minute" min={40} max={220} value={bpm} set={setBpm} />
            </Field>
            {!here && (
              <Field label="Time">
                <MeterSelect value={`${meter.beats}/${meter.unit}`} set={(m) => m && setMeter(m)} />
              </Field>
            )}
          </div>
          <Switch label="Keep clicking while I sing (use headphones)" on={click} set={setClick} />
          <p className="tip">One voice at a time. Clear syllables such as “da” give the cleanest rhythm. Whistling and single-note instruments work too.</p>
        </>
      )}
      {stage === 'rec' && (
        <div className="beats" role="status">
          <p className="count">{beat < 0 ? meter.beats + beat + 1 : `Bar ${Math.floor(beat / meter.beats) + 1}`}</p>
          <div>
            {Array.from({ length: meter.beats }, (_, i) => (
              <i key={i} className={((beat % meter.beats) + meter.beats) % meter.beats === i ? 'now' : ''} />
            ))}
          </div>
          <meter min={0} max={1} value={Math.sqrt(level)} aria-label="Input level" />
          <p className="tip">{beat < 0 ? 'Get ready…' : 'Sing now'}</p>
        </div>
      )}
      {stage === 'work' && (
        <div className="working" role="status">
          <progress value={work} max={1} />
          <p>Writing down what you sang…</p>
        </div>
      )}
      {stage === 'done' && (
        <p className="found">
          <b>{notes.length} notes</b>
          <Btn className="labelled" onClick={hear}>
            <Play /> Hear the recording
          </Btn>
        </p>
      )}
    </Modal>
  )
}
