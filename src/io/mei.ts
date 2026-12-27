/** Score → MEI, the input format of the Verovio engraver. Every element keeps its model id. */
import { capoChord, chordLabel } from '../model/chords'
import { beatTicks, evTicks, isCompound } from '../model/duration'
import { drumOf, keyAlter, midiOf, writtenFifths } from '../model/pitch'
import { keyAt, measureLen, measureOffset, meterAt } from '../model/score'
import { drawn } from '../model/slash'
import { articId, tabId, tabOf, tuningText, type Tab } from '../model/tab'
import { PPQ, type ClefName, type Ev, type Jump, type Note, type Score, type Slash } from '../model/types'

export const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
const CLEF: Record<ClefName, string> = {
  G: 'shape="G" line="2"',
  F: 'shape="F" line="4"',
  C: 'shape="C" line="3"',
  T: 'shape="C" line="4"',
  G8vb: 'shape="G" line="2" dis="8" dis.place="below"',
  perc: 'shape="perc" line="3"',
}
const ACC: Record<string, string> = { '-2': 'ff', '-1': 'f', '0': 'n', '1': 's', '2': 'x' }
const sig = (f: number) => (f === 0 ? '0' : Math.abs(f) + (f > 0 ? 's' : 'f'))
export const JUMP_TEXT: Record<Jump, string> = {
  segno: 'Segno', coda: 'Coda', toCoda: 'To Coda', fine: 'Fine', dc: 'D.C.', ds: 'D.S.',
  dcFine: 'D.C. al Fine', dsFine: 'D.S. al Fine', dcCoda: 'D.C. al Coda', dsCoda: 'D.S. al Coda',
}
export const DIAGRAM_LINES = 3

export interface MeiOptions {
  /** Restrict to some parts (indices), e.g. when printing a single part. */
  parts?: number[]
  /** Placeholders that reserve room for fret diagrams below the chord names. */
  diagrams?: boolean
  /** Empty text lines reserved below the header, for the chord overview. */
  topSpace?: number
  /** Room for the heading in 1/10 mm; a long title gets smaller and the credits go on two lines when they do not fit */
  headWidth?: number
  /** Line and page breaks by measure, replacing those of the score */
  breaks?: Map<number, 'system' | 'page'>
  /** Tablature by part, when it is known already */
  tabs?: Tabs
}
export type Tabs = Map<number, Tab>
export function tabsOf(s: Score, parts?: number[]): Tabs {
  const out: Tabs = new Map()
  s.parts.forEach((_, i) => {
    const t = !parts || parts.includes(i) ? tabOf(s, i) : undefined
    if (t) out.set(i, t)
  })
  return out
}
export const staffId = (m: number, part: number, staff: number) => `st-${m}-${part}-${staff}`
export const tabStaffId = (m: number, part: number) => `tab-${m}-${part}-0`

export function toMei(score: Score, o: MeiOptions = {}): string {
  const s = drawn(score)
  const parts = s.parts.map((p, i) => ({ p, i })).filter((x) => !o.parts || o.parts.includes(x.i))
  const tabs = o.tabs ?? tabsOf(score, o.parts)
  const staffNo = new Map<string, number>()
  let n = 0
  parts.forEach(({ p, i }) => {
    p.clefs.forEach((_, st) => staffNo.set(`${i}.${st}`, ++n))
    // tablature alone stands in the place of the notes
    if (tabs.has(i)) staffNo.set(`${i}.tab`, tabs.get(i)!.only ? n : ++n)
  })
  const key0 = keyAt(s, 0).fifths
  const meter0 = meterAt(s, 0)
  const multi = parts.length > 1
  const defs = parts.map(({ p, i }) => {
    const label = multi || p.clefs.length > 1 ? `<label>${esc(p.name)}</label><labelAbbr>${esc(p.abbr)}</labelAbbr>` : ''
    const fifths = p.percussion ? 0 : writtenFifths(key0, p.transpose)
    const d = p.clefs.map((c, st) => `<staffDef n="${staffNo.get(`${i}.${st}`)}" lines="5" key.sig="${sig(fifths)}">${p.clefs.length > 1 || tabs.has(i) ? '' : label}<clef ${CLEF[p.measures[0].clefs?.[st] ?? c]}/></staffDef>`).join('')
    const tab = tabs.get(i)
    const tabDef = tab && `<staffDef n="${staffNo.get(`${i}.tab`)}" lines="${tab.open.length}" notationtype="tab.guitar">${tab.only ? label : ''}<clef shape="TAB" line="5"/>${tab.only ? '' : NO_METER}</staffDef>`
    if (tab) return tab.only ? tabDef : `<staffGrp symbol="${multi ? 'line' : 'bracket'}" bar.thru="true">${label}${d}${tabDef}</staffGrp>`
    return p.clefs.length > 1 ? `<staffGrp symbol="brace" bar.thru="true">${label}${d}</staffGrp>` : d
  })
  const cell = (h: string, v: string, inner: string, size = '100%') => (inner ? `<rend halign="${h}" valign="${v}" fontsize="${size}">${inner}</rend>` : '')
  const spacer = o.topSpace ? `<rend halign="left" valign="bottom" fontsize="100%">${Array(o.topSpace).fill('\u00a0').join('<lb/>')}</rend>` : ''
  const words = s.lyricist ? `Words: ${s.lyricist}` : ''
  // average widths of a letter at the sizes used
  const room = o.headWidth ?? Infinity
  const titleSize = Math.round(Math.max(90, Math.min(190, (190 * room) / (40 * Math.max(1, s.title.length)))))
  const stacked = !!words && !!s.composer && (words.length + s.composer.length + 3) * 20 > room
  const head = `<pgHead>${cell('center', 'top', `${esc(s.title)}${s.subtitle ? `<lb/><rend fontsize="60%">${esc(s.subtitle)}</rend>` : ''}`, `${titleSize}%`)}${cell('left', 'middle', esc(words) + (stacked ? `<lb/>${esc(s.composer)}` : ''))}${cell('right', 'middle', stacked ? '' : esc(s.composer))}${spacer}</pgHead>${s.copyright ? `<pgFoot>${cell('center', 'bottom', esc(s.copyright), '80%')}</pgFoot>` : ''}`
  const body = s.measures.map((_, m) => measure(s, m, parts.map((x) => x.i), staffNo, tabs, o)).join('')
  return `<?xml version="1.0" encoding="UTF-8"?><mei xmlns="http://www.music-encoding.org/ns/mei" meiversion="5.0"><meiHead><fileDesc><titleStmt><title>${esc(s.title)}</title></titleStmt><pubStmt/></fileDesc></meiHead><music><body><mdiv><score><scoreDef meter.count="${meter0.beats}" meter.unit="${meter0.unit}">${head}<staffGrp ${multi ? 'symbol="bracket" bar.thru="false"' : ''}>${defs.join('')}</staffGrp></scoreDef><section>${body}</section></score></mdiv></body></music></mei>`
}

/** Size of text in percent. It grows with the distance of the lines, which is wider in tablature. */
const size = (percent: number, tab: boolean | undefined) => `fontsize="${Math.round(tab ? percent / 1.75 : percent)}%"`
const small = (text: string, tab: boolean | undefined) => (tab ? `<rend ${size(100, true)}>${text}</rend>` : text)
/** The staff above shows the metre */
const NO_METER = '<meterSig count="4" unit="4" visible="false"/>'
function measure(s: Score, m: number, parts: number[], staffNo: Map<string, number>, tabs: Tabs, o: MeiOptions): string {
  const info = s.measures[m]
  const len = measureLen(s, m)
  const meter = meterAt(s, m)
  const off = measureOffset(s, m)
  const unitTicks = (PPQ * 4) / meter.unit
  const stamp = (tick: number) => +(tick / unitTicks + 1).toFixed(4)
  let pre = ''
  const brk = o.breaks ? o.breaks.get(m) : info.break
  if (m > 0 && brk) pre += brk === 'page' ? '<pb/>' : '<sb/>'
  if (m > 0 && (info.key || info.meter)) {
    const meterAttr = info.meter ? ` meter.count="${meter.beats}" meter.unit="${meter.unit}"` : ''
    const keyDefs = info.key
      ? parts.filter((i) => !tabs.get(i)?.only).flatMap((i) => s.parts[i].clefs.map((_, st) => `<staffDef n="${staffNo.get(`${i}.${st}`)}" lines="5" key.sig="${sig(s.parts[i].percussion ? 0 : writtenFifths(info.key!.fifths, s.parts[i].transpose))}"/>`)).join('')
      : ''
    const tabDefs = info.meter ? parts.filter((i) => tabs.get(i)?.only === false).map((i) => `<staffDef n="${staffNo.get(`${i}.tab`)}">${NO_METER}</staffDef>`).join('') : ''
    pre += `<scoreDef${meterAttr}>${keyDefs || tabDefs ? `<staffGrp>${keyDefs}${tabDefs}</staffGrp>` : ''}</scoreDef>`
  }
  const next = s.measures[m + 1]
  const right = info.repeatEnd ? (next?.repeatStart ? 'rptboth' : 'rptend') : next?.repeatStart ? 'rptstart' : info.barline === 'final' ? 'end' : info.barline === 'double' ? 'dbl' : ''
  const left = info.repeatStart && m === 0 ? ' left="rptstart"' : ''

  const ctl: string[] = []
  const staves: string[] = []
  parts.forEach((pi, order) => {
    const p = s.parts[pi]
    const fifths = p.percussion ? 0 : writtenFifths(keyAt(s, m).fifths, p.transpose)
    const tab = tabs.get(pi)
    if (!tab?.only) p.clefs.forEach((_, st) => {
      const no = staffNo.get(`${pi}.${st}`)!
      const clefCh = m > 0 ? p.measures[m].clefs?.[st] : undefined
      const accs = accidentals(p.measures[m].staves[st], len, fifths, prevTied(s, pi, st, m))
      const voices = p.measures[m].staves[st]
      const look: Look = p.measures[m].slash?.[st] ?? (p.percussion ? 'drums' : undefined)
      const layers = voices.map((v, vi) => (v.length ? `<layer n="${vi + 1}">${vi === 0 && clefCh ? `<clef ${CLEF[clefCh]}/>` : ''}${layer(v, len, off, meter, (e) => event(e, accs, look, voices.length > 1 ? (vi % 2 ? 'down' : 'up') : '', ctl, no))}</layer>` : ''))
      staves.push(`<staff n="${no}" xml:id="${staffId(m, pi, st)}">${layers.join('')}</staff>`)
      voices.forEach((v, vi) => v.forEach((e, i) => ties(s, { part: pi, staff: st, voice: vi }, m, v, e, i, ctl)))
    })
    const no = staffNo.get(`${pi}.0`)!
    if (tab) {
      const voice = (v: Ev[], below: boolean) => (tab.only ? layer(v, len, off, meter, (e) => tabEvent(e, tab, !!o.tabs, !!p.measures[m].slash?.[0], ctl, no, below), ' num.place="above" bracket.place="above"') : tabLayer(v, tab))
      staves.push(`<staff n="${staffNo.get(`${pi}.tab`)}" xml:id="${tabStaffId(m, pi)}">${p.measures[m].staves[0].map((v, vi) => (v.length ? `<layer n="${vi + 1}">${voice(v, vi % 2 > 0)}</layer>` : '')).join('')}</staff>`)
    }
    const tuned = m ? undefined : tuningText(p)
    if (tab && tuned) ctl.push(`<dir staff="${staffNo.get(`${pi}.tab`)}" tstamp="1" place="below"><rend fontstyle="normal" ${size(100, true)}>${esc(tuned)}</rend></dir>`)
    for (const c of p.measures[m].chords) {
      const label = chordLabel(capoChord(c, order === 0 || !p.transpose.chrom ? s.settings.capo : 0))
      ctl.push(`<harm xml:id="${c.id}" staff="${no}" tstamp="${stamp(c.tick)}" place="above"><rend ${size(118, tab?.only)}>${esc(label)}</rend></harm>`)
      if (o.diagrams) ctl.push(`<dir type="fret" xml:id="fd-${c.id}" staff="${no}" tstamp="${stamp(c.tick)}" place="above">${small(Array(DIAGRAM_LINES).fill('\u00a0').join('<lb/>'), tab?.only)}</dir>`)
    }
    for (const sp of p.spans) {
      if (!p.measures[m].staves.some((st) => st.some((v) => v.some((e) => e.id === sp.start)))) continue
      if (!exists(s, pi, sp.end)) continue
      // slurs would start at the stems and cross the numbers
      if (tab?.only && sp.kind === 'slur') continue
      ctl.push(sp.kind === 'slur' ? `<slur xml:id="${sp.id}" startid="#${sp.start}" endid="#${sp.end}"/>` : `<hairpin xml:id="${sp.id}" form="${sp.kind === 'cresc' ? 'cres' : 'dim'}" startid="#${sp.start}" endid="#${sp.end}"/>`)
    }
  })
  const top = staffNo.get(`${parts[0]}.0`)!
  const onTab = tabs.get(parts[0])?.only
  if (info.section) ctl.unshift(`<reh staff="${top}" tstamp="1" place="above"><rend rend="box" ${size(100, onTab)}>${esc(info.section)}</rend></reh>`)
  if (info.tempo) ctl.unshift(`<tempo staff="${top}" tstamp="1" place="above" midi.bpm="${info.tempo}">${small(`<rend fontweight="normal">${isCompound(meter) ? '&#xE1D5;&#xE1E7;' : '&#xE1D5;'}</rend> = ${info.tempo}`, onTab)}</tempo>`)
  if (info.jump) {
    const right = !['segno', 'coda'].includes(info.jump)
    const g = info.jump === 'segno' ? `<rend fontstyle="normal" ${size(140, onTab)}>&#xE047;</rend>` : info.jump === 'coda' ? `<rend fontstyle="normal" ${size(140, onTab)}>&#xE048;</rend>` : `<rend fontweight="bold" fontstyle="normal" ${size(100, onTab)}>${JUMP_TEXT[info.jump]}</rend>`
    ctl.push(`<dir staff="${top}" tstamp="${right ? Math.max(1, stamp(len) - 1) : 1}" place="above">${g}</dir>`)
  }
  const mm = `<measure xml:id="${info.id}" n="${number(s, m)}"${info.length ? ' metcon="false"' : ''}${left}${right ? ` right="${right}"` : ''}>${staves.join('')}${ctl.join('')}</measure>`
  if (!info.volta) return pre + mm
  // consecutive measures with the same ending share one element
  const same = (k: number) => s.measures[k]?.volta?.join() === info.volta!.join()
  const opens = !same(m - 1) || !!s.measures[m - 1].repeatEnd
  const closes = !same(m + 1) || !!info.repeatEnd
  return `${pre}${opens ? `<ending n="${info.volta.join(', ')}." label="${info.volta.join(', ')}." lendsym="${info.repeatEnd ? 'angledown' : 'none'}">` : ''}${mm}${closes ? '</ending>' : ''}`
}
const number = (s: Score, m: number) => (s.measures[0].length ? m : m + 1)
const exists = (s: Score, part: number, id: string) => s.parts[part].measures.some((pm) => pm.staves.some((st) => st.some((v) => v.some((e) => e.id === id))))

/** Notes tied over from the previous measure need no new accidental. */
function prevTied(s: Score, part: number, staff: number, m: number): Set<string> {
  const out = new Set<string>()
  if (m === 0) return out
  s.parts[part].measures[m - 1].staves[staff]?.forEach((v, vi) => v[v.length - 1]?.notes.forEach((n) => n.tie && out.add(`${vi}:${n.step}${n.octave}:${n.alter}`)))
  return out
}
/** Notes that need a printed accidental. */
function accidentals(voices: Ev[][], len: number, fifths: number, tied: Set<string>): Set<string> {
  const show = new Set<string>()
  const list: { t: number; v: number; n: Note; first: boolean }[] = []
  voices.forEach((v, vi) => {
    let t = 0
    v.forEach((e, i) => {
      e.graces?.forEach((g) => g.notes.forEach((n) => list.push({ t: t - 1, v: vi, n, first: false })))
      e.notes.forEach((n) => list.push({ t, v: vi, n, first: i === 0 }))
      t += evTicks(e, len)
    })
  })
  list.sort((a, b) => a.t - b.t)
  const state = new Map<string, number>()
  for (const { v, n, first } of list) {
    if (first && tied.has(`${v}:${n.step}${n.octave}:${n.alter}`)) continue
    const k = n.step + n.octave
    if ((state.get(k) ?? keyAlter(fifths, n.step)) !== n.alter) show.add(n.id)
    state.set(k, n.alter)
  }
  return show
}

/** Heads other than the usual ones */
type Look = Slash | 'drums' | undefined
function layer(v: Ev[], len: number, off: number, meter: { beats: number; unit: number }, draw: (e: Ev) => string, tuplet = ''): string {
  // beam groups: ranges of event indices
  const beat = beatTicks(meter)
  const starts: number[] = []
  let t = off
  for (const e of v) {
    starts.push(t)
    t += evTicks(e, len)
  }
  const flagged = (e: Ev) => e.notes.length > 0 && e.dur.base >= 8
  const eighthsOnly = (a: number, b: number) => v.every((e, i) => starts[i] < a || starts[i] >= b || (e.dur.base === 8 && !e.tuplet && e.notes.length > 0))
  const group = (i: number): number => {
    const x = starts[i]
    if (v[i].tuplet) return -1
    if (!isCompound(meter) && meter.unit === 4 && meter.beats === 4) {
      const h = Math.floor(x / (2 * beat))
      if (eighthsOnly(h * 2 * beat, (h + 1) * 2 * beat)) return 1000 + h
    }
    return Math.floor(x / (meter.unit === 8 && !isCompound(meter) ? beat * 2 : beat))
  }
  const beamStart = new Set<number>()
  const beamEnd = new Set<number>()
  let open = -1
  const close = (i: number) => {
    if (open >= 0 && i - 1 > open) {
      beamStart.add(open)
      beamEnd.add(i - 1)
    }
    open = -1
  }
  v.forEach((e, i) => {
    if (!flagged(e)) return close(i)
    const p = v[i - 1]
    const cut = open < 0 || e.beam === 'break' || e.tuplet?.id !== p?.tuplet?.id || (e.beam !== 'join' && !e.tuplet && group(i) !== group(i - 1))
    if (cut) {
      close(i)
      open = i
    }
  })
  close(v.length)

  let out = ''
  v.forEach((e, i) => {
    const tup = e.tuplet
    if (tup && v[i - 1]?.tuplet?.id !== tup.id) out += `<tuplet xml:id="${tup.id}" num="${tup.num}" numbase="${tup.den}" num.format="count"${tuplet}>`
    if (beamStart.has(i)) out += '<beam>'
    out += draw(e)
    if (beamEnd.has(i)) out += '</beam>'
    if (tup && v[i + 1]?.tuplet?.id !== tup.id) out += '</tuplet>'
  })
  return out
}
const tabNotes = (e: Ev, tab: Tab, inner = '') =>
  e.notes
    .filter((n) => !tab.held.has(n.id) && tab.frets.has(n.id))
    .map((n, i) => {
      const f = tab.frets.get(n.id)!
      return `<note xml:id="${tabId(n.id)}" tab.course="${f.string}" tab.fret="${f.fret}">${i ? '' : inner}</note>`
    })
/** Notes in tablature that stands alone. Where there is no number, a placeholder tells the engraver where to put a slash or nothing. */
function tabEvent(e: Ev, tab: Tab, holders: boolean, slash: boolean, ctl: string[], staff: number, below: boolean): string {
  const rows = holders && e.notes.length ? articRows(e) : 0
  // tablature has no articulations of its own: a word keeps the place free, the engraver draws them there
  if (rows) ctl.push(`<dir xml:id="${articId(e.id)}" staff="${staff}" startid="#${e.id}" place="${below ? 'below' : 'above'}"><rend fontstyle="normal" ${size(70, true)}>${Array(rows).fill('x').join('<lb/>')}</rend></dir>`)
  signs(e, ctl, staff, true)
  const words = verses(e, true)
  if (e.full) return `<mRest xml:id="${e.id}"/>`
  const d = `dur="${e.dur.base}"${e.dur.dots ? ` dots="${e.dur.dots}"` : ''}`
  if (!e.notes.length) return `<rest xml:id="${e.id}" ${d}/>`
  const notes = tabNotes(e, tab, words).join('') || (holders ? `<note xml:id="${slash ? TAB_SLASH : TAB_HELD}${e.id}" tab.course="${Math.ceil(tab.open.length / 2)}" tab.fret="0">${words}</note>` : '')
  return `<tabGrp xml:id="${e.id}" ${d}><tabDurSym/>${notes}</tabGrp>`
}
export const [TAB_SLASH, TAB_HELD, TAB_DYN] = ['tsl-', 'tno-', 'tdy-']
const articRows = (e: Ev) => (e.artics ?? []).filter((a) => a !== 'fermata').length
/** The numbers of a voice; grace notes would take time here, the engraver adds them. */
function tabLayer(v: Ev[], tab: Tab): string {
  if (v.length === 1 && v[0].full) return '<mSpace/>'
  return v
    .map((e, i) => {
      const tup = e.tuplet
      const d = `dur="${e.dur.base}"${e.dur.dots ? ` dots="${e.dur.dots}"` : ''}`
      const notes = tabNotes(e, tab)
      const open = tup && v[i - 1]?.tuplet?.id !== tup.id ? `<tuplet num="${tup.num}" numbase="${tup.den}" num.visible="false" bracket.visible="false">` : ''
      return `${open}${notes.length ? `<tabGrp xml:id="${tabId(e.id)}" ${d}>${notes.join('')}</tabGrp>` : `<space ${d}/>`}${tup && v[i + 1]?.tuplet?.id !== tup.id ? '</tuplet>' : ''}`
    })
    .join('')
}
const noteAttrs = (n: Note, accs: Set<string>, look: Look) =>
  `xml:id="${n.id}" pname="${n.step.toLowerCase()}" oct="${n.octave}"${look === 'drums' ? (drumOf(n).x ? ' head.shape="x"' : '') : look ? ' head.shape="slash"' : accs.has(n.id) ? ` accid="${ACC[n.alter]}"` : n.alter ? ` accid.ges="${ACC[n.alter]}"` : ''}`

/** Signs above and below an event */
function signs(e: Ev, ctl: string[], staff: number, tab = false) {
  if (e.artics?.includes('fermata')) ctl.push(`<fermata startid="#${e.id}" place="above"/>`)
  if (e.dyn) ctl.push(`<dynam${tab ? ` xml:id="${TAB_DYN}${e.id}"` : ''} staff="${staff}" startid="#${e.id}" place="below">${e.dyn}</dynam>`)
  if (e.text) ctl.push(`<dir staff="${staff}" startid="#${e.id}" place="above">${small(esc(e.text), tab)}</dir>`)
}
const verses = (e: Ev, tab = false) =>
  (e.lyrics ?? [])
    .map((l, i) => {
      if (!l) return ''
      const wp = l.syl === 'begin' ? ' wordpos="i" con="d"' : l.syl === 'middle' ? ' wordpos="m" con="d"' : l.syl === 'end' ? ' wordpos="t"' : ''
      return `<verse n="${i + 1}"><syl${wp}>${small(esc(l.text), tab)}</syl></verse>`
    })
    .join('')
function event(e: Ev, accs: Set<string>, look: Look, stem: string, ctl: string[], staff: number): string {
  signs(e, ctl, staff)
  if (e.full) return `<mRest xml:id="${e.id}"/>`
  const d = `dur="${e.dur.base}"${e.dur.dots ? ` dots="${e.dur.dots}"` : ''}`
  if (!e.notes.length) return `<rest xml:id="${e.id}" ${d}/>`
  let pre = ''
  for (const g of e.graces ?? []) {
    const gd = `dur="${g.base}" grace="${g.slash ? 'unacc' : 'acc'}"${g.slash ? ' stem.mod="1slash"' : ''}`
    pre += g.notes.length === 1 ? `<note ${gd} ${noteAttrs(g.notes[0], accs, look)}/>` : `<chord ${gd} xml:id="${g.id}">${g.notes.map((n) => `<note ${noteAttrs(n, accs, look)}/>`).join('')}</chord>`
  }
  const artic = e.artics?.filter((a) => a !== 'fermata') ?? []
  const inner = (artic.length ? `<artic artic="${artic.join(' ')}"/>` : '') + verses(e)
  const sd = look === 'beats' ? ' stem.visible="false"' : stem ? ` stem.dir="${stem}"` : ''
  // the chord element carries the event id; a wrapper keeps it for single notes as well
  return `${pre}<chord xml:id="${e.id}" ${d}${sd}>${e.notes.map((n) => `<note ${noteAttrs(n, accs, look)}/>`).join('')}${inner}</chord>`
}

function ties(s: Score, l: { part: number; staff: number; voice: number }, m: number, v: Ev[], e: Ev, i: number, ctl: string[]) {
  if (!e.notes.some((n) => n.tie)) return
  let next: Ev | undefined = v[i + 1]
  if (!next) next = s.parts[l.part].measures[m + 1]?.staves[l.staff]?.[l.voice]?.[0]
  for (const n of e.notes) {
    const target = n.tie && next?.notes.find((x) => midiOf(x) === midiOf(n))
    if (target) ctl.push(`<tie startid="#${n.id}" endid="#${target.id}"/>`)
  }
}

