/** Guitar Pro files (gp3 to gp8), read with the loader of alphaTab. */
import * as alphaTab from '@coderline/alphatab/core'
import { parseChord } from '../model/chords'
import { tempoUnit } from '../model/duration'
import { DRUMS, spellMidi } from '../model/pitch'
import { meterAt } from '../model/score'
import { neckOf, setTab, setTuning } from '../model/tab'
import { PPQ, type Jump, type Play, type Score } from '../model/types'
import { emit, harmonyXml, type XEvent, type XPart } from './foreign'
import { fromMusicXml } from './musicxml-read'

type Beat = alphaTab.model.Beat
const { SlideOutType, GraceType, AccentuationType, Clef, Direction, TripletFeel } = alphaTab.model
const TYPE: Record<number, string> = { 1: 'whole', 2: 'half', 4: 'quarter', 8: 'eighth', 16: '16th', 32: '32nd', 64: '64th' }
const DYN = ['ppp', 'pp', 'p', 'mp', 'mf', 'f', 'ff', 'fff']
const JUMPS: [alphaTab.model.Direction, Jump][] = [
  [Direction.TargetSegno, 'segno'],
  [Direction.TargetCoda, 'coda'],
  [Direction.TargetFine, 'fine'],
  [Direction.JumpDaCoda, 'toCoda'],
  [Direction.JumpDaCapo, 'dc'],
  [Direction.JumpDaCapoAlCoda, 'dcCoda'],
  [Direction.JumpDaCapoAlFine, 'dcFine'],
  [Direction.JumpDalSegno, 'ds'],
  [Direction.JumpDalSegnoAlCoda, 'dsCoda'],
  [Direction.JumpDalSegnoAlFine, 'dsFine'],
]

export function fromGuitarPro(data: Uint8Array): Score {
  let gp: alphaTab.model.Score
  try {
    const settings = new alphaTab.Settings()
    settings.core.logLevel = alphaTab.LogLevel.None
    gp = alphaTab.importer.ScoreLoader.loadScoreFromBytes(data, settings)
  } catch {
    throw new Error('This Guitar Pro file is damaged or of an unknown version.')
  }
  const lens = gp.masterBars.map((b) => Math.round((PPQ * 4 * b.timeSignatureNumerator) / b.timeSignatureDenominator))
  const parts = gp.tracks.map((t) => partOf(t, lens))
  if (gp.masterBars[0]?.isAnacrusis) {
    const l = Math.max(...gp.tracks.flatMap((t) => t.staves.flatMap((s) => s.bars[0].voices.map((v) => v.beats.reduce((a, b) => a + ticks(b), 0)))))
    if (l > 0 && l < lens[0]) {
      lens[0] = Math.round(l)
      parts.forEach((p) => (p.measures[0].implicit = true))
    }
  }
  const s = fromMusicXml(emit({ title: gp.title, composer: gp.music || gp.artist, lyricist: gp.words, copyright: gp.copyright }, parts, (m) => lens[m]))
  if (gp.subTitle) s.subtitle = gp.subTitle
  // facts about bars are clearer to set directly than to write as MusicXML
  let bpm = 0
  let quarters = gp.tempo
  gp.masterBars.forEach((b, m) => {
    const info = s.measures[m]
    if (!info) return
    // counted in quarters here
    quarters = b.tempoAutomations[0]?.value ?? quarters
    const tempo = Math.round(quarters / tempoUnit(meterAt(s, m)))
    if (tempo && tempo !== bpm) info.tempo = bpm = tempo
    if (b.isRepeatStart) info.repeatStart = true
    if (b.repeatCount > 0) info.repeatEnd = Math.max(2, b.repeatCount)
    const endings = [1, 2, 3, 4, 5, 6, 7, 8].filter((n) => b.alternateEndings & (1 << (n - 1)))
    if (endings.length) info.volta = endings
    const name = b.section?.text || b.section?.marker
    if (name) info.section = name
    if (b.isDoubleBar) info.barline = 'double'
    const jump = JUMPS.find(([d]) => b.directions?.has(d))
    if (jump) info.jump = jump[1]
  })
  if (gp.masterBars.some((b) => b.tripletFeel === TripletFeel.Triplet8th)) s.settings.swing = 0.67
  gp.tracks.forEach((t, i) => {
    const p = s.parts[i]
    if (!p) return
    p.volume = Math.min(1, t.playbackInfo.volume / 16)
    p.pan = Math.max(-1, Math.min(1, (t.playbackInfo.balance - 8) / 8))
    p.mute = t.playbackInfo.isMute || undefined
    const [st] = t.staves
    if (st.isStringed && st.showTablature && p.clefs.length === 1) {
      const neck = neckOf(openOf(st))
      setTab(p, neck.kind, !st.showStandardNotation)
      setTuning(p, neck.open)
    }
  })
  const fretted = gp.tracks.flatMap((t) => t.staves).find((x) => x.isStringed)
  if (fretted) {
    s.settings.capo = fretted.capo
    if (fretted.tuning.length === 4 && fretted.tuning.at(-1)! > 55) s.settings.tuning = 'ukulele'
  }
  return s
}
/** Bends are given in quarter tones */
function playOf(n: alphaTab.model.Note): Play | undefined {
  if (n.isHammerPullOrigin) return 'hammer'
  if (n.slideOutType === SlideOutType.Shift || n.slideOutType === SlideOutType.Legato) return 'slide'
  const by = Math.max(0, ...(n.bendPoints ?? []).map((p) => p.value)) / 2
  return by > 0 ? (Math.max(1, Math.min(3, Math.round(by))) as Play) : undefined
}
/** Open strings from the lowest to the highest line */
const openOf = (s: alphaTab.model.Staff) => [...s.tuning].reverse()
const ticks = (b: Beat): number => {
  if (b.graceType !== GraceType.None) return 0
  const d = (PPQ * 4) / Math.max(1, b.duration)
  return ((2 * d - d / 2 ** b.dots) * (b.hasTuplet ? b.tupletDenominator : 1)) / (b.hasTuplet ? b.tupletNumerator : 1)
}
function partOf(t: alphaTab.model.Track, lens: number[]): XPart {
  const drums = t.isPercussion || t.staves.some((s) => s.isPercussion)
  // guitars are written an octave higher than they sound: with an 8 below the clef, or for basses as a transposition
  const low = (s: alphaTab.model.Staff) => s.displayTranspositionPitch !== 0 && Math.abs(s.displayTranspositionPitch) % 12 === 0
  const clefOf = (s: alphaTab.model.Staff) => {
    const c = s.bars[0]?.clef
    return drums ? 'P' : c === Clef.F4 || (s.isStringed && Math.max(...s.tuning) <= 48) ? 'F' : c === Clef.C3 ? 'C' : c === Clef.C4 ? 'T' : low(s) ? 'G8' : 'G'
  }
  const bass = !drums && t.staves.length === 1 && clefOf(t.staves[0]) === 'F' && low(t.staves[0])
  const part: XPart = {
    name: t.name || 'Part',
    abbr: t.shortName || undefined,
    program: t.playbackInfo.program,
    percussion: drums,
    transpose: bass ? { dia: -7, chrom: -12 } : undefined,
    staves: t.staves.map((s) => ({ clef: clefOf(s) })),
    measures: lens.map(() => ({ attributes: '', voices: [] })),
  }
  let meter = ''
  let key: number | undefined
  let loud = ''
  t.staves.forEach((s, si) => {
    let chord = ''
    // verses in the middle of a word
    const open = new Set<number>()
    s.bars.forEach((bar, m) => {
      const x = part.measures[m]
      if (!x) return
      const mb = bar.masterBar
      const fifths = bar.keySignature as number
      if (!si) {
        if (fifths !== key) x.attributes += `<key><fifths>${fifths}</fifths><mode>${bar.keySignatureType === alphaTab.model.KeySignatureType.Minor ? 'minor' : 'major'}</mode></key>`
        const sig = `<time><beats>${mb.timeSignatureNumerator}</beats><beat-type>${mb.timeSignatureDenominator}</beat-type></time>`
        if (sig !== meter) x.attributes += sig
        meter = sig
        key = fifths
      }
      bar.voices.forEach((v, vi) => {
        const beats = v.beats.filter((b) => !b.isEmpty)
        if (vi && !beats.some((b) => b.notes.length)) return
        const events = beats.map((b): XEvent => {
          const e: XEvent = { notes: [], type: TYPE[Math.max(1, b.duration)] ?? 'quarter', dots: b.dots, grace: b.graceType !== GraceType.None, before: '' }
          if (b.isFullBarRest || (beats.length === 1 && b.isRest)) e.full = true
          const c = b.chord && parseChord(b.chord.name)
          if (b.chord && !c) chord = ''
          if (c && b.chord!.name !== chord) {
            e.before += harmonyXml(c.root, c.kind, c.bass)
            chord = b.chord!.name
          }
          if (b.text && !(b.text === b.chord?.name)) e.before += `<direction><direction-type><words>${b.text.replace(/[<&]/g, ' ')}</words></direction-type></direction>`
          const d = DYN[b.dynamics as number]
          if (!vi && !si && b.notes.length && d && d !== loud) {
            if (loud) e.before += `<direction><direction-type><dynamics><${d}/></dynamics></direction-type></direction>`
            loud = d
          }
          if (b.hasTuplet && !e.grace && !e.full) {
            const g = b.tupletGroup?.beats ?? [b]
            e.tuplet = { num: b.tupletNumerator, den: b.tupletDenominator, start: g[0] === b, stop: g.at(-1) === b }
          }
          for (const n of b.notes) {
            // dead strokes have no pitch
            if (n.isDead && !drums) continue
            const tie = !!n.tieDestination
            if (drums) {
              const midi = t.percussionArticulations[n.percussionArticulation]?.outputMidiNumber ?? n.percussionArticulation
              const q = DRUMS.find((k) => k.midi === midi) ?? DRUMS.reduce((a, k) => (Math.abs(k.midi - midi) < Math.abs(a.midi - midi) ? k : a))
              if (!e.notes.some((k) => k.step === q.step && k.octave === q.octave)) e.notes.push({ step: q.step, alter: 0, octave: q.octave, tie })
            } else {
              const p = spellMidi(Math.round(n.realValue) + (bass ? 12 : 0), fifths)
              if (!e.notes.some((k) => k.step === p.step && k.octave === p.octave && k.alter === p.alter)) e.notes.push({ ...p, tie, string: s.isStringed ? s.tuning.length - n.string + 1 : undefined, play: playOf(n) })
            }
          }
          const marks = [
            b.notes.some((n) => n.isStaccato) && '<staccato/>',
            b.notes.some((n) => n.accentuated === AccentuationType.Normal) && '<accent/>',
            b.notes.some((n) => n.accentuated === AccentuationType.Heavy) && '<strong-accent/>',
            b.notes.some((n) => n.accentuated === AccentuationType.Tenuto) && '<tenuto/>',
          ].filter(Boolean)
          e.notations = (marks.length ? `<articulations>${marks.join('')}</articulations>` : '') + (b.fermata ? '<fermata/>' : '')
          b.lyrics?.forEach((l, verse) => {
            const text = l.replace(/-$/, '').trim()
            if (!text) return
            const more = l.endsWith('-')
            ;(e.lyrics ??= []).push({ verse, text, syl: open.has(verse) ? (more ? 'middle' : 'end') : more ? 'begin' : 'single' })
            if (more) open.add(verse)
            else open.delete(verse)
          })
          return e
        })
        if (events.length) x.voices.push({ staff: si, events: events.filter((e) => !e.grace || e.notes.length) })
      })
    })
  })
  return part
}
