/** Score → MuseScore file (format 3.01, which every MuseScore from 3.0 on opens). */
import { strToU8, zipSync } from 'fflate'
import { voicingFor } from '../model/chords'
import { evTicks, isCompound } from '../model/duration'
import { gcd } from '../model/numbers'
import { asPrinted } from '../model/song-print'
import { furtherVerses } from '../model/verses'
import { drumOf, lofOf, midiOf, writtenFifths } from '../model/pitch'
import { DEFAULT_SETTINGS, measureLen, meterAt } from '../model/score'
import { drawn } from '../model/slash'
import { diagramStrings, tabOf, tuningText, type Tab } from '../model/tab'
import { PPQ, type Artic, type ChordSym, type ClefName, type Ev, type Note, type Part, type Score, type ScoreSettings } from '../model/types'
import { JUMP_TEXT, TYPE } from './names'
import { esc, tag } from './xml'

const CLEF: Record<ClefName, string> = { G: 'G', F: 'F', C: 'C3', T: 'C4', G8vb: 'G8vb', perc: 'PERC' }
const ARTIC: Partial<Record<Artic, string>> = { stacc: 'articStaccatoAbove', ten: 'articTenutoAbove', acc: 'articAccentAbove', marc: 'articMarcatoAbove' }
const VELOCITY = { ppp: 16, pp: 33, p: 49, mp: 64, mf: 80, f: 96, ff: 112, fff: 126 }
/** Ticks as a fraction of a whole note */
function frac(t: number): string {
  const g = gcd(Math.abs(Math.round(t)), PPQ * 4) || 1
  return `${Math.round(t) / g}/${(PPQ * 4) / g}`
}
interface Place {
  m: number
  t: number
}
/** The way from one place to another as MuseScore counts it: bars, then the difference of the positions in them */
function way(a: Place, b: Place): string {
  const [m, t] = [b.m - a.m, b.t - a.t]
  return `<location>${m ? `<measures>${m}</measures>` : ''}${t ? `<fractions>${frac(t)}</fractions>` : ''}</location>`
}
const line = (type: string, body: string, from: Place, to: Place) => `<Spanner type="${type}">${body}<next>${way(from, to)}</next></Spanner>`
const lineEnd = (type: string, from: Place, to: Place) => `<Spanner type="${type}"><prev>${way(to, from)}</prev></Spanner>`

/** Margins, words and space between lines, where they are not the usual ones; MuseScore has its own */
function sizes({ margin, lyricsSize, lineSpace }: ScoreSettings, wide: number): string {
  const edge = margin === DEFAULT_SETTINGS.margin ? 15 / 25.4 : margin / 25.4
  const sides = ['Left', 'Top', 'Bottom'].flatMap((x) => ['Even', 'Odd'].map((y) => tag(`page${y}${x}Margin`, edge.toFixed(3)))).join('')
  const words = ['Odd', 'Even'].map((x) => tag(`lyrics${x}FontSize`, lyricsSize / 10)).join('')
  const lines = tag('minSystemDistance', (8.5 * lineSpace) / 100) + tag('maxSystemDistance', (15 * lineSpace) / 100)
  return tag('pagePrintableWidth', (wide - 2 * edge).toFixed(3)) + sides + (lyricsSize === 100 ? '' : words) + (lineSpace === 100 ? '' : lines)
}
export function toMuseScore(score: Score): string {
  const s = drawn(asPrinted(score))
  const tabs = score.parts.map((_, i) => tabOf(score, i))
  const wide = s.settings.paper === 'letter' ? [8.5, 11] : [8.27, 11.69]
  const { swing, measureNumbers, staffSize } = s.settings
  const shuffle = swing > 0.5 ? `<swingUnit>eighth</swingUnit><swingRatio>${Math.round(swing * 100)}</swingRatio>` : ''
  const page = `<pageWidth>${wide[0]}</pageWidth><pageHeight>${wide[1]}</pageHeight>${sizes(s.settings, wide[0])}`
  const bars = measureNumbers ? '' : '<showMeasureNumber>0</showMeasureNumber>'
  const style = `<Style>${page}${shuffle}${bars}<Spatium>${((1.75 * staffSize) / 100).toFixed(3)}</Spatium></Style>`
  const meta = Object.entries({ workTitle: s.title, composer: s.composer, lyricist: s.lyricist, copyright: s.copyright, source: '' }).map(([k, v]) => `<metaTag name="${k}">${esc(v)}</metaTag>`)
  let no = 0
  const parts = s.parts.map((p, pi) => {
    const tab = tabs[pi]
    const staves = (tab?.only ? [] : p.clefs).map((c, i) => {
      const kind = p.percussion ? '<StaffType group="percussion"><name>perc5Line</name><keysig>0</keysig></StaffType>' : '<StaffType group="pitched"><name>stdNormal</name></StaffType>'
      return `<Staff id="${++no}">${kind}${i === 0 && p.clefs.length > 1 ? `<bracket type="1" span="${p.clefs.length}" col="0"/><barLineSpan>1</barLineSpan>` : ''}${tab ? '<bracket type="0" span="2" col="0"/><barLineSpan>1</barLineSpan>' : ''}${c === 'G' ? '' : tag('defaultClef', CLEF[c])}</Staff>`
    })
    if (tab) {
      const n = tab.open.length
      staves.push(`<Staff id="${++no}"><StaffType group="tablature"><name>tab${n > 3 && n < 7 ? n : 6}StrCommon</name><lines>${n}</lines><lineDistance>1.5</lineDistance><timesig>${tab.only ? 1 : 0}</timesig><durations>0</durations>${tab.only ? '<stemless>0</stemless><showRests>1</showRests>' : ''}<onLines>1</onLines><useNumbers>1</useNumbers></StaffType><defaultClef>${tabClef(tab)}</defaultClef></Staff>`)
    }
    const sound = `<Channel><program value="${p.program}"/><controller ctrl="7" value="${Math.round(p.volume * 127)}"/><controller ctrl="10" value="${Math.min(127, Math.round(64 + p.pan * 63))}"/>${p.mute ? '<mute>1</mute>' : ''}</Channel>`
    return `<Part>${staves.join('')}${tag('trackName', p.name)}<Instrument>${tag('longName', p.name)}${tag('shortName', p.abbr)}${tag('trackName', p.name)}${p.transpose.chrom ? `<transposeDiatonic>${p.transpose.dia}</transposeDiatonic><transposeChromatic>${p.transpose.chrom}</transposeChromatic>` : ''}${p.percussion ? '<useDrumset>1</useDrumset>' : ''}${(tab?.only ? [] : p.clefs).map((c, i) => (i || c !== 'G' ? `<clef${i ? ` staff="${i + 1}"` : ''}>${CLEF[c]}</clef>` : '')).join('')}${tab ? `<clef${tab.only ? '' : ' staff="2"'}>${tabClef(tab)}</clef><StringData><frets>24</frets>${tab.open.map((o) => `<string>${o}</string>`).join('')}</StringData>` : ''}${sound}</Instrument></Part>`
  })
  no = 0
  const music = s.parts.map((p, pi) => {
    const staves = (tabs[pi]?.only ? [] : p.clefs).map((_, si) => {
      const box = no++ ? '' : heading(s)
      return `<Staff id="${no}">${box}${s.measures.map((_, m) => measure(s, p, pi, si, m)).join('\n')}${no === 1 ? stanzas(s) : ''}</Staff>`
    })
    const tab = tabs[pi]
    if (tab) {
      const q = numbers(tab.only ? p : score.parts[pi], tab)
      const only = { ...score, parts: score.parts.map((x, i) => (i === pi ? q : x)) }
      const box = no++ ? '' : heading(s)
      staves.push(`<Staff id="${no}">${box}${s.measures.map((_, m) => measure(only, q, pi, 0, m, tab)).join('\n')}${no === 1 ? stanzas(s) : ''}</Staff>`)
    }
    return staves.join('\n')
  })
  return `<?xml version="1.0" encoding="UTF-8"?>
<museScore version="3.01"><Score><LayerTag id="0" tag="default"></LayerTag><currentLayer>0</currentLayer><Division>480</Division>${style}<showInvisible>1</showInvisible><showUnprintable>1</showUnprintable><showFrames>1</showFrames><showMargins>0</showMargins>${meta.join('')}
${parts.join('\n')}
${music.join('\n')}
</Score></museScore>
`
}
const tabClef = (t: Tab) => (t.open.length === 4 ? 'TAB4' : 'TAB')
/** A part reduced to what its tablature shows */
function numbers(p: Part, tab: Tab): Part {
  const played = <T extends Note>(list: T[], before?: Ev) => list.filter((n) => tab.frets.has(n.id) && (!tab.held.has(n.id) || before?.notes.some((x) => x.tie && midiOf(x) === midiOf(n)))).map((n) => ({ ...n, octave: n.octave + tab.shift / 12 }))
  const tuned = tuningText(p)
  // MuseScore 3 has slurs for hammer-ons; they cannot start at grace notes
  const owner = new Map(p.measures.flatMap((pm) => pm.staves[0].flat().flatMap((e) => e.notes.map((n) => [n.id, e.id] as const))))
  const legato = new Map(tab.signs.filter((x) => (x.kind === 'H' || x.kind === 'P') && owner.has(x.id) && owner.has(x.to!)).map((x) => [owner.get(x.id)!, { id: 'hp-' + x.id, kind: 'slur' as const, start: owner.get(x.id)!, end: owner.get(x.to!)! }]))
  if (tab.only)
    return {
      ...p,
      spans: [...p.spans.filter((x) => x.kind !== 'slur' || legato.get(x.start)?.end !== x.end), ...legato.values()],
      measures: p.measures.map((pm, m) => ({
        ...pm,
        clefs: undefined,
        staves: pm.staves.map((st) =>
          st.map((v, vi) =>
            v.map((e, i) => ({
              ...e,
              ...(tuned && !m && !vi && !i && { text: e.text ? `${tuned} ${e.text}` : tuned }),
              ...(!pm.slash?.[0] && { notes: played(e.notes, v[i - 1] ?? p.measures[m - 1]?.staves[0][vi]?.at(-1)), graces: e.graces?.map((g) => ({ ...g, notes: played(g.notes) })).filter((g) => g.notes.length) }),
            })),
          ),
        ),
      })),
    }
  return {
    ...p,
    spans: [...legato.values()],
    measures: p.measures.map((pm, m) => ({
      chords: [],
      staves: [
        pm.staves[0].map((v, vi) =>
          v.map(({ lyrics: _l, artics: _a, dyn: _d, text: _t, beam: _b, graces, ...e }, i): Ev => ({ ...e, ...(!m && !vi && !i && { text: tuned }), notes: played(e.notes, v[i - 1] ?? p.measures[m - 1]?.staves[0][vi]?.at(-1)), ...(graces && { graces: graces.map((g) => ({ ...g, notes: played(g.notes) })).filter((g) => g.notes.length) }) })),
        ),
      ],
    })),
  }
}
/** The same, packed as MuseScore saves it. */
export function toMscz(s: Score): Uint8Array {
  const name = 'score.mscx'
  return zipSync({ 'META-INF/container.xml': strToU8(`<?xml version="1.0" encoding="UTF-8"?><container><rootfiles><rootfile full-path="${name}"/></rootfiles></container>`), [name]: strToU8(toMuseScore(s)) })
}
/** The verses after the music */
function stanzas(s: Score): string {
  const list = furtherVerses(s)
  return list.length ? `<TBox><Text><style>Frame</style><text>${esc(list.map((v) => `${v.no}. ${v.lines.join('\n')}`).join('\n\n'))}</text></Text></TBox>` : ''
}
function heading(s: Score): string {
  const t = (style: string, v: string) => (v ? `<Text><style>${style}</style><text>${esc(v)}</text></Text>` : '')
  const all = t('Title', s.title) + t('Subtitle', s.subtitle) + t('Composer', s.composer) + t('Lyricist', s.lyricist)
  return all && `<VBox><height>10</height>${all}</VBox>`
}

function measure(s: Score, p: Part, pi: number, si: number, m: number, tab?: Tab): string {
  const info = s.measures[m]
  const pm = p.measures[m]
  const len = measureLen(s, m)
  const top = pi === 0 && si === 0 && (!tab || tab.only)
  let head = ''
  if (info.length) head += '<irregular>1</irregular>'
  if (info.repeatStart) head += '<startRepeat/>'
  if (info.repeatEnd) head += `<endRepeat>${info.repeatEnd}</endRepeat>`
  if (top) {
    const b = s.measures[m + 1]?.break
    if (b) head += `<LayoutBreak><subtype>${b === 'page' ? 'page' : 'line'}</subtype></LayoutBreak>`
    if (info.jump) head += jump(info.jump)
  }
  const voices = pm.staves[si].map((v, vi) => {
    let o = ''
    const first = vi === 0
    if (first) {
      if (m === 0) o += clef(pm.clefs?.[si])
      if (info.key && !p.percussion) o += `<KeySig><accidental>${writtenFifths(info.key.fifths, p.transpose)}</accidental>${info.key.minor ? '<mode>minor</mode>' : ''}</KeySig>`
      if (info.meter) o += `<TimeSig><sigN>${info.meter.beats}</sigN><sigD>${info.meter.unit}</sigD></TimeSig>`
      if (top) {
        o += voltas(s, m)
        if (info.tempo) {
          const dotted = isCompound(meterAt(s, m))
          o += `<Tempo><tempo>${((info.tempo * (dotted ? 1.5 : 1)) / 60).toFixed(5)}</tempo><followText>1</followText><text><sym>metNoteQuarterUp</sym>${dotted ? '<sym>space</sym><sym>metAugmentationDot</sym>' : ''} = ${info.tempo}</text></Tempo>`
        }
        if (info.section) o += `<RehearsalMark><text>${esc(info.section)}</text></RehearsalMark>`
      }
    }
    const chords = first && si === 0 ? [...pm.chords] : []
    let pos = 0
    v.forEach((e, i) => {
      const d = evTicks(e, len)
      while (chords.length && chords[0].tick < pos + d) {
        const c = chords.shift()!
        const off = c.tick - pos
        o += off ? `<location><fractions>${frac(off)}</fractions></location>${harmony(s, c)}<location><fractions>${frac(-off)}</fractions></location>` : harmony(s, c)
      }
      o += event(s, p, pi, si, vi, { m, t: pos }, e, d, v[i - 1], v[i + 1], tab)
      pos += d
      for (const sp of p.spans) if (sp.kind !== 'slur' && sp.end === e.id) o += hairpinEnd(s, p, sp.start, { m, t: pos })
    })
    // a new clef stands before the bar line
    if (first) o += clef(p.measures[m + 1]?.clefs?.[si])
    if (first && top && m === s.measures.length - 1) o += voltaEnd(s, m + 1, { m, t: len })
    if (first && (info.barline === 'double' || info.barline === 'final') && !info.repeatEnd) o += `<BarLine><subtype>${info.barline === 'final' ? 'end' : 'double'}</subtype></BarLine>`
    return `<voice>${o}</voice>`
  })
  return `<Measure${info.length ? ` len="${frac(len)}"` : ''}>${head}${voices.join('')}</Measure>`
}
const clef = (c: ClefName | null | undefined) => (c ? `<Clef><concertClefType>${CLEF[c]}</concertClefType><transposingClefType>${CLEF[c]}</transposingClefType></Clef>` : '')
const sameVolta = (s: Score, a: number, b: number) => !!s.measures[a]?.volta && s.measures[a]?.volta?.join() === s.measures[b]?.volta?.join() && !s.measures[Math.min(a, b)].repeatEnd
function voltas(s: Score, m: number): string {
  const v = s.measures[m].volta
  let o = voltaEnd(s, m, { m, t: 0 })
  if (v && !sameVolta(s, m - 1, m)) {
    let e = m + 1
    while (e < s.measures.length && sameVolta(s, e - 1, e)) e++
    const to = e < s.measures.length ? { m: e, t: 0 } : { m: e - 1, t: measureLen(s, e - 1) }
    o += line('Volta', `<Volta>${s.measures[e - 1].repeatEnd ? '<endHook type="hook"/><endHookType>1</endHookType>' : ''}<beginText>${v.join(', ')}.</beginText><endings>${v.join(', ')}</endings></Volta>`, { m, t: 0 }, to)
  }
  return o
}
/** Closes the ending that ran up to bar `m`, if there was one. */
function voltaEnd(s: Score, m: number, here: Place): string {
  if (!s.measures[m - 1]?.volta || sameVolta(s, m - 1, m)) return ''
  let a = m - 1
  while (sameVolta(s, a - 1, a)) a--
  return lineEnd('Volta', { m: a, t: 0 }, here)
}
function jump(j: NonNullable<Score['measures'][number]['jump']>): string {
  const mark = (side: string, text: string, label: string) => `<Marker><style>Repeat Text ${side}</style><text>${text}</text><label>${label}</label></Marker>`
  if (j === 'segno') return mark('Left', '<sym>segno</sym>', 'segno')
  if (j === 'coda') return mark('Left', '<sym>coda</sym>', 'codab')
  if (j === 'toCoda') return mark('Right', 'To Coda', 'coda')
  if (j === 'fine') return mark('Right', 'Fine', 'fine')
  const until = j.endsWith('Fine') ? 'fine' : j.endsWith('Coda') ? 'coda' : 'end'
  return `<Jump><style>Repeat Text Right</style><text>${JUMP_TEXT[j]}</text><jumpTo>${j.startsWith('ds') ? 'segno' : 'start'}</jumpTo><playUntil>${until}</playUntil><continueAt>${until === 'coda' ? 'codab' : ''}</continueAt></Jump>`
}
const tpc = (x: { step: Note['step']; alter: number }) => lofOf(x) + 14
function harmony(s: Score, c: ChordSym): string {
  const v = c.voicing ?? (s.settings.diagrams === 'inline' ? voicingFor(c, diagramStrings(s)) : undefined)
  let box = ''
  if (v) {
    const hi = Math.max(...v.frets)
    const base = hi <= 4 ? 1 : Math.min(...v.frets.filter((f) => f > 0))
    const strings = v.frets.map((f, i) => `<string no="${i}">${f <= 0 ? `<marker>${f < 0 ? 'cross' : 'circle'}</marker>` : `<dot fret="${f - base + 1}">normal</dot>`}</string>`)
    box = `<FretDiagram>${v.frets.length === 6 ? '' : `<strings>${v.frets.length}</strings>`}${base > 1 ? `<fretOffset>${base - 1}</fretOffset>` : ''}<fretDiagram version="2">${strings.join('')}</fretDiagram></FretDiagram>`
  }
  return `${box}<Harmony><root>${tpc(c.root)}</root>${tag('name', c.kind.replaceAll('♭', 'b').replaceAll('♯', '#').replaceAll('ø', '0'))}${c.bass ? `<base>${tpc(c.bass)}</base>` : ''}</Harmony>`
}
/** Where an event of the part stands */
function placeOf(s: Score, p: Part, id: string): Place | undefined {
  for (let m = 0; m < p.measures.length; m++)
    for (const v of p.measures[m].staves.flat()) {
      let t = 0
      for (const e of v) {
        if (e.id === id) return { m, t }
        t += evTicks(e, measureLen(s, m))
      }
    }
}
function hairpinEnd(s: Score, p: Part, start: string, here: Place): string {
  const a = placeOf(s, p, start)
  return a ? lineEnd('HairPin', a, here) : ''
}
function event(s: Score, p: Part, pi: number, si: number, vi: number, at: Place, e: Ev, ticks: number, prev?: Ev, next?: Ev, tab?: Tab): string {
  let o = ''
  if (e.dyn) o += `<Dynamic><subtype>${e.dyn}</subtype><velocity>${VELOCITY[e.dyn]}</velocity></Dynamic>`
  if (e.text) o += `<StaffText><text><i>${esc(e.text)}</i></text></StaffText>`
  for (const sp of p.spans) {
    if (sp.kind === 'slur' || sp.start !== e.id) continue
    const z = placeOf(s, p, sp.end)
    const last = z && p.measures[z.m].staves.flat(2).find((x) => x.id === sp.end)
    if (z && last) o += line('HairPin', `<HairPin><subtype>${sp.kind === 'cresc' ? 0 : 1}</subtype></HairPin>`, at, { m: z.m, t: z.t + evTicks(last, measureLen(s, z.m)) })
  }
  const tu = e.tuplet
  if (tu && prev?.tuplet?.id !== tu.id) {
    const v = p.measures[at.m].staves[si][vi]
    const total = v.filter((x) => x.tuplet?.id === tu.id).reduce((a, x) => a + evTicks(x, 0), 0)
    const unit = total / tu.den
    const base = ([1, 2, 4, 8, 16, 32, 64] as const).find((b) => (PPQ * 4) / b <= unit + 1) ?? 8
    o += `<Tuplet><normalNotes>${tu.den}</normalNotes><actualNotes>${tu.num}</actualNotes><baseNote>${TYPE[base]}</baseNote><Number><style>Tuplet</style><text>${tu.num}</text></Number></Tuplet>`
  }
  if (e.artics?.includes('fermata')) o += '<Fermata><subtype>fermataAbove</subtype></Fermata>'
  const length = e.full ? `<durationType>measure</durationType><duration>${frac(ticks)}</duration>` : `${e.dur.dots ? `<dots>${e.dur.dots}</dots>` : ''}<durationType>${TYPE[e.dur.base]}</durationType>`
  if (!e.notes.length) o += `<Rest>${tab && !tab.only ? '<visible>0</visible>' : ''}${length}</Rest>`
  else {
    const slash = p.measures[at.m].slash?.[si]
    const spell = (n: Note) => {
      if (slash) return `<pitch>${midiOf(n) + p.transpose.chrom}</pitch><tpc>${tpc(n) + 7 * p.transpose.chrom - 12 * p.transpose.dia}</tpc>${p.transpose.chrom ? `<tpc2>${tpc(n)}</tpc2>` : ''}<head>slash</head><play>0</play><fixed>1</fixed><fixedLine>4</fixedLine>`
      if (p.percussion) return `<pitch>${drumOf(n).midi}</pitch><tpc>14</tpc>${drumOf(n).x ? '<head>cross</head>' : ''}`
      // written → sounding, in fifths
      const shift = 7 * p.transpose.chrom - 12 * p.transpose.dia
      // both staves would be heard, so the tablature is silent
      const f = tab?.frets.get(n.id)
      return `<pitch>${midiOf(n) + p.transpose.chrom}</pitch><tpc>${tpc(n) + shift}</tpc>${p.transpose.chrom ? `<tpc2>${tpc(n)}</tpc2>` : ''}${n.spoken ? '<head>cross</head>' : ''}${f ? `<fret>${f.fret}</fret><string>${f.string - 1}</string>${tab!.only ? '' : '<play>0</play>'}` : ''}`
    }
    for (const g of e.graces ?? []) o += `<Chord><durationType>${TYPE[g.base]}</durationType><${g.slash ? 'acciaccatura' : 'appoggiatura'}/>${g.notes.map((n) => `<Note>${spell(n)}</Note>`).join('')}</Chord>`
    const lyrics = (e.lyrics ?? []).map((l, i) => (l ? `<Lyrics>${i ? `<no>${i}</no>` : ''}${l.syl === 'single' ? '' : `<syllabic>${l.syl}</syllabic>`}<text>${esc(l.text)}</text></Lyrics>` : '')).join('')
    const artics = (e.artics ?? []).map((a) => (ARTIC[a] ? `<Articulation><subtype>${ARTIC[a]}</subtype></Articulation>` : '')).join('')
    const slurs = p.spans
      .filter((x) => x.kind === 'slur')
      .map((x) => {
        const other = x.start === e.id ? placeOf(s, p, x.end) : x.end === e.id ? placeOf(s, p, x.start) : undefined
        return !other ? '' : x.start === e.id ? line('Slur', '<Slur></Slur>', at, other) : lineEnd('Slur', other, at)
      })
      .join('')
    // ties
    const before = prev ?? s.parts[pi].measures[at.m - 1]?.staves[si]?.[vi]?.at(-1)
    const start = before && (prev ? { m: at.m, t: at.t - evTicks(prev, measureLen(s, at.m)) } : { m: at.m - 1, t: measureLen(s, at.m - 1) - evTicks(before, measureLen(s, at.m - 1)) })
    const after = next ?? s.parts[pi].measures[at.m + 1]?.staves[si]?.[vi]?.[0]
    const end = next ? { m: at.m, t: at.t + ticks } : { m: at.m + 1, t: 0 }
    const notes = e.notes.map((n) => {
      const same = (x: Note) => midiOf(x) === midiOf(n)
      const out = n.tie && after?.notes.some(same) ? line('Tie', '<Tie></Tie>', at, end) : ''
      const into = start && before!.notes.some((x) => x.tie && same(x)) ? lineEnd('Tie', start, at) : ''
      const signs = (tab?.signs ?? []).map((x) => {
        if (typeof x.kind === 'number') return x.id === n.id ? `<Bend><point time="0" pitch="0" vibrato="0"/><point time="15" pitch="${x.kind * 50}" vibrato="0"/><point time="60" pitch="${x.kind * 50}" vibrato="0"/></Bend>` : ''
        if (x.kind !== 'S' || (x.id !== n.id && x.to !== n.id)) return ''
        const far = p.measures.flatMap((pm) => pm.staves[0].flat()).find((o) => o.notes.some((k) => k.id === (x.id === n.id ? x.to : x.id)))
        const other = far && placeOf(s, p, far.id)
        return !other ? '' : x.id === n.id ? line('Glissando', '<Glissando><subtype>0</subtype></Glissando>', at, other) : lineEnd('Glissando', other, at)
      })
      return `<Note>${into}${out}${signs.join('')}${spell(n)}</Note>`
    })
    o += `<Chord>${e.beam ? `<BeamMode>${e.beam === 'break' ? 'begin' : 'mid'}</BeamMode>` : ''}${length}${slash === 'beats' ? '<noStem>1</noStem>' : ''}${lyrics}${artics}${slurs}${notes.join('')}</Chord>`
  }
  if (tu && next?.tuplet?.id !== tu.id) o += '<endTuplet/>'
  return o
}
