/** Score → MusicXML 4.0 partwise. This is also Notalizer's save format. */
import { qualityOf, voicingFor } from '../model/chords'
import { evTicks, isCompound } from '../model/duration'
import { accidentals } from '../model/accidentals'
import { drumOf, midiOf, spellMidi, writtenFifths } from '../model/pitch'
import { measureLen, meterAt } from '../model/score'
import { diagramStrings, tabOf, tuningText, type Sign, type Tab } from '../model/tab'
import { PPQ, type ChordSym, type Ev, type Note, type Part, type Score, type Slash } from '../model/types'
import { AFTER_TYPE, CLEF, JUMP_TEXT, TYPE } from './names'
import { esc, tag } from './xml'

const ACC: Record<string, string> = { '-2': 'flat-flat', '-1': 'flat', '0': 'natural', '1': 'sharp', '2': 'double-sharp' }

export function toMusicXml(s: Score): string {
  const st = s.settings
  const misc = Object.entries({
    diagrams: st.diagrams, capo: st.capo, tuning: st.tuning, staffSize: st.staffSize, margin: st.margin,
    lyricsSize: st.lyricsSize, lineSpace: st.lineSpace, measureNumbers: st.measureNumbers,
    chordPlayback: st.chordPlayback, chordProgram: st.chordProgram, swing: st.swing, paper: st.paper,
    barsPerLine: st.barsPerLine, subtitle: s.subtitle, versesUnder: st.verses ?? '', sameWords: st.sameWords || '',
  })
    .filter(([, v]) => v !== '')
    .map(([k, v]) => `<miscellaneous-field name="notalizer-${k}">${esc(String(v))}</miscellaneous-field>`)
    .join('')
  const list = s.parts
    .map((p, i) => {
      const id = `P${i + 1}`
      const ch = p.percussion ? 10 : (i % 15) + (i % 15 >= 9 ? 2 : 1)
      const mix = `<volume>${Math.round(p.volume * 100)}</volume><pan>${Math.round(p.pan * 90)}</pan>`
      const drums = p.percussion ? drumsUsed(p) : []
      const inst = drums.length ? drums.map((d) => `<score-instrument id="${id}-I${d.midi}"><instrument-name>${d.name}</instrument-name></score-instrument>`).join('') : `<score-instrument id="${id}-I1"><instrument-name>${esc(p.name)}</instrument-name></score-instrument>`
      const midi = drums.length
        ? drums.map((d) => `<midi-instrument id="${id}-I${d.midi}"><midi-channel>10</midi-channel><midi-program>1</midi-program><midi-unpitched>${d.midi + 1}</midi-unpitched>${mix}</midi-instrument>`).join('')
        : `<midi-instrument id="${id}-I1"><midi-channel>${ch}</midi-channel><midi-program>${p.program + 1}</midi-program>${mix}</midi-instrument>`
      return `<score-part id="${id}"><part-name>${esc(p.name)}</part-name><part-abbreviation>${esc(p.abbr)}</part-abbreviation>${inst}${midi}${p.mute ? '<?notalizer mute?>' : ''}${p.solo ? '<?notalizer solo?>' : ''}</score-part>`
    })
    .join('')
  const parts = s.parts
    .map((p, i) => {
      const tab = tabOf(s, i)
      return `<part id="P${i + 1}">${s.measures.map((_, m) => measure(s, p, i, m, tab)).join('\n')}</part>`
    })
    .join('\n')
  // text on the page. It has no place, as MuseScore takes one that has a place for a part of the heading
  const after = s.after ? `<credit><credit-type>${AFTER_TYPE}</credit-type><credit-words xml:space="preserve">${esc(s.after)}</credit-words></credit>` : ''
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">
<score-partwise version="4.0"><work>${tag('work-title', s.title)}</work><identification>${tag('creator', s.composer, ' type="composer"')}${tag('creator', s.lyricist, ' type="lyricist"')}${tag('rights', s.copyright)}<encoding><software>Notalizer</software></encoding><miscellaneous>${misc}</miscellaneous></identification>${after}
<part-list>${list}</part-list>
${parts}
</score-partwise>
`
}
const drumsUsed = (p: Part) => {
  const m = new Map<number, ReturnType<typeof drumOf>>()
  for (const pm of p.measures) for (const st of pm.staves) for (const v of st) for (const e of v) for (const n of e.notes) m.set(drumOf(n).midi, drumOf(n))
  return [...m.values()]
}

function measure(s: Score, p: Part, pi: number, m: number, tab: Tab | undefined): string {
  const info = s.measures[m]
  const pm = p.measures[m]
  const len = measureLen(s, m)
  const out: string[] = []
  const several = p.clefs.length > 1 || !!tab
  if (info.check && pi === 0) out.push(`<?notalizer check-${info.check}?>`)
  if (m > 0 && info.break && pi === 0) out.push(`<print new-${info.break}="yes"/>`)
  if (info.repeatStart || (info.volta && !(s.measures[m - 1]?.volta?.join() === info.volta.join() && !s.measures[m - 1].repeatEnd)))
    out.push(`<barline location="left">${info.repeatStart ? '<bar-style>heavy-light</bar-style>' : ''}${info.volta ? `<ending number="${info.volta.join(',')}" type="start"/>` : ''}${info.repeatStart ? '<repeat direction="forward"/>' : ''}</barline>`)

  const clefs = p.clefs.map((c, i) => (m === 0 ? (pm.clefs?.[i] ?? c) : pm.clefs?.[i]))
  let attr = m === 0 ? `<divisions>${PPQ}</divisions>` : ''
  if (info.key) {
    const k = p.percussion ? 0 : writtenFifths(info.key.fifths, p.transpose)
    attr += `<key><fifths>${k}</fifths><mode>${info.key.minor ? 'minor' : 'major'}</mode></key>`
  }
  if (info.meter) attr += `<time><beats>${info.meter.beats}</beats><beat-type>${info.meter.unit}</beat-type></time>`
  if (m === 0 && several) attr += `<staves>${p.clefs.length + (tab ? 1 : 0)}</staves>`
  clefs.forEach((c, i) => c && (attr += `<clef${several ? ` number="${i + 1}"` : ''}>${CLEF[c]}</clef>`))
  if (m === 0 && tab) {
    const { capo } = tab
    attr += '<clef number="2"><sign>TAB</sign><line>5</line></clef>'
    if (tab.only) attr += '<staff-details number="1" print-object="no"/>'
    attr += `<staff-details number="2"><staff-lines>${tab.open.length}</staff-lines>${tab.open
      .map((o, i) => {
        const q = spellMidi(o - capo, 0)
        return `<staff-tuning line="${i + 1}"><tuning-step>${q.step}</tuning-step>${q.alter ? `<tuning-alter>${q.alter}</tuning-alter>` : ''}<tuning-octave>${q.octave}</tuning-octave></staff-tuning>`
      })
      .join('')}${capo ? `<capo>${capo}</capo>` : ''}</staff-details>`
  }
  if (m === 0 && p.transpose.chrom) {
    const oct = Math.trunc(p.transpose.chrom / 12)
    attr += `<transpose><diatonic>${p.transpose.dia - 7 * oct}</diatonic><chromatic>${p.transpose.chrom - 12 * oct}</chromatic>${oct ? `<octave-change>${oct}</octave-change>` : ''}</transpose>`
  }
  p.clefs.forEach((_, i) => {
    const [was, now] = [p.measures[m - 1]?.slash?.[i] ?? undefined, pm.slash?.[i] ?? undefined]
    if (was === now) return
    const style = (type: string, x: Slash) => `<measure-style${several ? ` number="${i + 1}"` : ''}><slash type="${type}" use-stems="${x === 'rhythm' ? 'yes' : 'no'}"/></measure-style>`
    attr += (was ? style('stop', was) : '') + (now ? style('start', now) : '')
  })
  if (attr) out.push(`<attributes>${attr}</attributes>`)
  if (pi === 0) {
    if (info.tempo) {
      const mt = meterAt(s, m)
      const dotted = isCompound(mt)
      out.push(`<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit>${dotted ? '<beat-unit-dot/>' : ''}<per-minute>${info.tempo}</per-minute></metronome></direction-type><sound tempo="${dotted ? info.tempo * 1.5 : info.tempo}"/></direction>`)
    }
    if (info.section) out.push(`<direction placement="above"><direction-type><rehearsal>${esc(info.section)}</rehearsal></direction-type></direction>`)
    if (info.jump === 'segno' || info.jump === 'coda') out.push(`<direction placement="above"><direction-type><${info.jump}/></direction-type><sound ${info.jump}="${info.jump}"/></direction>`)
  }

  const chords = [...pm.chords]
  let pos = 0
  const move = (to: number) => {
    if (to < pos) out.push(`<backup><duration>${pos - to}</duration></backup>`)
    if (to > pos) out.push(`<forward><duration>${to - pos}</duration></forward>`)
    pos = to
  }
  pm.staves.forEach((voices, si) => {
    const accs = p.percussion ? new Set<string>() : accidentals(s, pi, si, m)
    voices.forEach((v, vi) => {
      if (!v.length) return
      move(0)
      v.forEach((e, i) => {
        const d = evTicks(e, len)
        if (si === 0 && vi === 0) while (chords.length && chords[0].tick < pos + d) out.push(harmony(s, chords[0], chords.shift()!.tick - pos))
        out.push(event(s, p, pi, e, d, si, vi, m, v[i - 1], v[i + 1], i, several, accs))
        pos += d
      })
    })
  })
  if (tab)
    pm.staves[0].forEach((v, vi) => {
      if (!v.length) return
      move(0)
      const tuned = m || vi ? undefined : tuningText(p)
      if (tuned) out.push(`<direction placement="below"><direction-type><words>${esc(tuned)}</words></direction-type><voice>5</voice><staff>2</staff></direction>`)
      v.forEach((e, i) => out.push(tabEvent(tab, e, evTicks(e, len), vi, v[i - 1] ?? (i ? undefined : p.measures[m - 1]?.staves[0][vi]?.at(-1)), v[i - 1], v[i + 1])))
      pos = len
    })
  if (pi === 0 && info.jump && info.jump !== 'segno' && info.jump !== 'coda') {
    const snd = info.jump === 'fine' ? 'fine="yes"' : info.jump === 'toCoda' ? 'tocoda="coda"' : info.jump.startsWith('dc') ? 'dacapo="yes"' : 'dalsegno="segno"'
    out.push(`<direction placement="above"><direction-type><words>${JUMP_TEXT[info.jump]}</words></direction-type><sound ${snd}/></direction>`)
  }
  const lastOfVolta = info.volta && (info.repeatEnd || s.measures[m + 1]?.volta?.join() !== info.volta.join())
  if (info.repeatEnd || info.barline || lastOfVolta)
    out.push(`<barline location="right">${info.repeatEnd || info.barline === 'final' ? '<bar-style>light-heavy</bar-style>' : info.barline ? '<bar-style>light-light</bar-style>' : ''}${lastOfVolta ? `<ending number="${info.volta!.join(',')}" type="${info.repeatEnd ? 'stop' : 'discontinue'}"/>` : ''}${info.repeatEnd ? `<repeat direction="backward"${info.repeatEnd > 2 ? ` times="${info.repeatEnd}"` : ''}/>` : ''}</barline>`)
  const no = s.measures[0].length ? m : m + 1
  return `<measure number="${no}"${info.length ? ' implicit="yes"' : ''}>${out.join('\n')}</measure>`
}

function harmony(s: Score, c: ChordSym, offset: number): string {
  const q = qualityOf(c.kind)
  const p = (n: string, x: { step: string; alter: number }) => `<${n}><${n}-step>${x.step}</${n}-step>${x.alter ? `<${n}-alter>${x.alter}</${n}-alter>` : ''}</${n}>`
  const v = c.voicing ?? (s.settings.diagrams === 'inline' ? voicingFor(c, diagramStrings(s)) : undefined)
  let frame = ''
  if (v) {
    const hi = Math.max(...v.frets)
    const lo = Math.min(...v.frets.filter((f) => f > 0), 99)
    const base = hi <= 4 ? 1 : lo
    const n = v.frets.length
    frame = `<frame><frame-strings>${n}</frame-strings><frame-frets>${Math.max(4, hi - base + 1)}</frame-frets>${base > 1 ? `<first-fret>${base}</first-fret>` : ''}${v.frets.map((f, i) => (f < 0 ? '' : `<frame-note><string>${n - i}</string><fret>${f}</fret></frame-note>`)).join('')}</frame>`
  }
  return `<harmony${c.voicing ? '' : v ? ' print-frame="yes"' : ''}>${p('root', c.root)}<kind text="${esc(c.kind)}">${q?.xml ?? 'other'}</kind>${c.bass ? p('bass', c.bass) : ''}${frame}${offset ? `<offset>${offset}</offset>` : ''}</harmony>`
}

function event(s: Score, p: Part, pi: number, e: Ev, ticks: number, staff: number, voice: number, m: number, prev: Ev | undefined, next: Ev | undefined, i: number, several: boolean, accs: Set<string>): string {
  const v = `<voice>${staff * 4 + voice + 1}</voice>`
  const stf = several ? `<staff>${staff + 1}</staff>` : ''
  let pre = ''
  if (e.dyn) pre += `<direction placement="below"><direction-type><dynamics><${e.dyn}/></dynamics></direction-type>${v}${stf}</direction>`
  if (e.text) pre += `<direction placement="above"><direction-type><words font-style="italic">${esc(e.text)}</words></direction-type>${v}${stf}</direction>`
  for (const sp of p.spans) if (sp.kind !== 'slur' && sp.start === e.id) pre += `<direction placement="below"><direction-type><wedge type="${sp.kind === 'cresc' ? 'crescendo' : 'diminuendo'}" number="1"/></direction-type>${v}${stf}</direction>`
  const post = p.spans.some((sp) => sp.kind !== 'slur' && sp.end === e.id) ? `<direction placement="below"><direction-type><wedge type="stop" number="1"/></direction-type>${v}${stf}</direction>` : ''

  const type = e.full ? '' : `<type>${TYPE[e.dur.base]}</type>${'<dot/>'.repeat(e.dur.dots)}`
  const tup = e.tuplet
  const tm = tup ? `<time-modification><actual-notes>${tup.num}</actual-notes><normal-notes>${tup.den}</normal-notes></time-modification>` : ''
  const tupN = tup ? `${prev?.tuplet?.id !== tup.id ? '<tuplet type="start" bracket="yes"/>' : ''}${next?.tuplet?.id !== tup.id ? '<tuplet type="stop"/>' : ''}` : ''
  const artics = e.artics ?? []
  const artMap = { stacc: '<staccato/>', ten: '<tenuto/>', acc: '<accent/>', marc: '<strong-accent/>' } as Record<string, string>
  const art = artics.filter((a) => a !== 'fermata').map((a) => artMap[a]).join('')
  const slurs = p.spans
    .filter((x) => x.kind === 'slur')
    .map((x, k) => (x.start === e.id ? `<slur type="start" number="${(k % 6) + 1}"/>` : x.end === e.id ? `<slur type="stop" number="${(k % 6) + 1}"/>` : ''))
    .join('')
  if (!e.notes.length) {
    const nt = tupN + (artics.includes('fermata') ? '<fermata/>' : '')
    return `${pre}<note><rest${e.full ? ' measure="yes"' : ''}/><duration>${ticks}</duration>${v}${type}${tm}${stf}${nt ? `<notations>${nt}</notations>` : ''}</note>${post}`
  }
  const before = prev ?? (i === 0 && m > 0 ? s.parts[pi].measures[m - 1].staves[staff]?.[voice]?.at(-1) : undefined)
  const tiedIn = (n: Note) => !!before?.notes.some((x) => x.tie && midiOf(x) === midiOf(n))
  const pitch = (n: Note) =>
    p.percussion ? `<unpitched><display-step>${n.step}</display-step><display-octave>${n.octave}</display-octave></unpitched>` : pitchXml(n)
  const inst = (n: Note) => (p.percussion ? `<instrument id="P${pi + 1}-I${drumOf(n).midi}"/>` : '')
  const head = (n: Note) => (p.measures[m].slash?.[staff] === 'rhythm' ? '<notehead>slash</notehead>' : (p.percussion ? drumOf(n).x : n.spoken) ? '<notehead>x</notehead>' : '')
  const beam = e.beam ? `<?notalizer beam-${e.beam}?>` : ''
  const acc = (n: Note) => (accs.has(n.id) ? `<accidental>${ACC[n.alter]}</accidental>` : '')
  const graces = (e.graces ?? [])
    .map((g) => g.notes.map((n, k) => `${chosen(n)}<note><grace${g.slash ? ' slash="yes"' : ''}/>${k ? '<chord/>' : ''}${pitch(n)}${inst(n)}${v}<type>${TYPE[g.base]}</type>${acc(n)}${head(n)}${stf}</note>`).join(''))
    .join('')
  const notes = e.notes
    .map((n, k) => {
      const inn = tiedIn(n)
      const nt = `${inn ? '<tied type="stop"/>' : ''}${n.tie ? '<tied type="start"/>' : ''}${k === 0 ? slurs + tupN + (art ? `<articulations>${art}</articulations>` : '') + (artics.includes('fermata') ? '<fermata/>' : '') : ''}`
      const ly = k === 0 ? (e.lyrics ?? []).map((l, vi) => (l?.text ? `<lyric number="${vi + 1}"><syllabic>${l.syl}</syllabic><text>${esc(l.text)}</text></lyric>` : '')).join('') : ''
      return `${chosen(n)}<note>${k ? '<chord/>' : ''}${pitch(n)}<duration>${ticks}</duration>${inn ? '<tie type="stop"/>' : ''}${n.tie ? '<tie type="start"/>' : ''}${inst(n)}${v}${type}${acc(n)}${tm}${head(n)}${stf}${nt ? `<notations>${nt}</notations>` : ''}${ly}</note>`
    })
    .join('')
  // new lines and headings in front of a word
  const lead = (e.lyrics ?? []).map((l, vi) => (l?.before ? `<?notalizer before-${vi + 1} ${JSON.stringify(l.before).replaceAll('>', '\\u003e')}?>` : '')).join('')
  return pre + beam + lead + graces + notes + post
}
const pitchXml = (n: Note, octaves = 0) => `<pitch><step>${n.step}</step>${n.alter ? `<alter>${n.alter}</alter>` : ''}<octave>${n.octave + octaves}</octave></pitch>`
/** A string chosen by hand, which the tablature staff does not tell from the others, how the note is played, and what slashes hide */
const chosen = (n: Note) => (n.string || n.play || n.spoken ? `<?notalizer ${[n.spoken && 'spoken', n.string && `string-${n.string}`, n.play && `play-${n.play}`].filter(Boolean).join(' ')}?>` : '')
/** An event of the tablature staff, for other programs */
function tabEvent(tab: Tab, e: Ev, ticks: number, voice: number, before: Ev | undefined, prev: Ev | undefined, next: Ev | undefined): string {
  const tail = `<voice>${voice + 5}</voice>`
  const type = e.full ? '' : `<type>${TYPE[e.dur.base]}</type>${'<dot/>'.repeat(e.dur.dots)}`
  const tup = e.tuplet
  const tm = tup ? `<time-modification><actual-notes>${tup.num}</actual-notes><normal-notes>${tup.den}</normal-notes></time-modification>` : ''
  const marks = tup ? `${prev?.tuplet?.id !== tup.id ? '<tuplet type="start" show-number="none" bracket="no"/>' : ''}${next?.tuplet?.id !== tup.id ? '<tuplet type="stop"/>' : ''}` : ''
  const place = (n: Note) => {
    const f = tab.frets.get(n.id)!
    const legato = (x: Sign, type: string) => (x.kind === 'H' ? `<hammer-on type="${type}" number="${f.string}">H</hammer-on>` : x.kind === 'P' ? `<pull-off type="${type}" number="${f.string}">P</pull-off>` : '')
    const slide = (x: Sign, type: string) => (x.kind === 'S' ? `<slide type="${type}" line-type="solid" number="${f.string}"/>` : '')
    const [into, from] = [tab.signs.filter((x) => x.to === n.id), tab.signs.filter((x) => x.id === n.id)]
    const both = (fn: typeof slide) => into.map((x) => fn(x, 'stop')).join('') + from.map((x) => fn(x, 'start')).join('')
    return `${both(slide)}<technical><string>${f.string}</string><fret>${f.fret}</fret>${both(legato)}${from.map((x) => (typeof x.kind === 'number' ? `<bend><bend-alter>${x.kind}</bend-alter></bend>` : '')).join('')}</technical>`
  }
  const graces = (e.graces ?? []).map((g) =>
    g.notes
      .filter((n) => tab.frets.has(n.id))
      .map((n, k) => `<note><grace${g.slash ? ' slash="yes"' : ''}/>${k ? '<chord/>' : ''}${pitchXml(n, tab.shift / 12)}${tail}<type>${TYPE[g.base]}</type><staff>2</staff><notations>${place(n)}</notations></note>`)
      .join(''),
  )
  const into = (n: Note) => tab.held.has(n.id) && !!before?.notes.some((x) => x.tie && midiOf(x) === midiOf(n))
  const notes = e.notes.filter((n) => tab.frets.has(n.id) && (into(n) || !tab.held.has(n.id)))
  if (!notes.length) return `${graces.join('')}<note${tab.only && !e.notes.length ? '' : ' print-object="no"'}><rest${e.full ? ' measure="yes"' : ''}/><duration>${ticks}</duration>${tail}${type}${tm}<staff>2</staff>${marks ? `<notations>${marks}</notations>` : ''}</note>`
  return (
    graces.join('') +
    notes
      .map((n, k) => {
        const inn = into(n)
        return `<note>${k ? '<chord/>' : ''}${pitchXml(n, tab.shift / 12)}<duration>${ticks}</duration>${inn ? '<tie type="stop"/>' : ''}${n.tie ? '<tie type="start"/>' : ''}${tail}${type}${tm}${tab.only ? '' : '<stem>none</stem>'}<staff>2</staff><notations>${inn ? '<tied type="stop"/>' : ''}${n.tie ? '<tied type="start"/>' : ''}${k ? '' : marks}${place(n)}</notations></note>`
      })
      .join('')
  )
}
