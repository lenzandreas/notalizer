/** Importers for MuseScore and MEI/ABC files. Both are translated to MusicXML and read from there. */
import { DRUMS, fromLof } from '../model/pitch'
import { PPQ, type Score, type Step } from '../model/types'
import { esc } from './mei'
import { fromMusicXml } from './musicxml-read'
import { kid, kids, num, parseXml, path, text } from './xml'

export interface XNote {
  step: Step
  alter: number
  octave: number
  tie?: boolean
  tieEnd?: boolean
}
export interface XEvent {
  notes: XNote[]
  type: string
  dots: number
  full?: boolean
  hidden?: boolean
  tuplet?: { num: number; den: number; start: boolean; stop: boolean }
  grace?: boolean
  lyrics?: { verse: number; text: string; syl: string }[]
  /** Raw MusicXML placed in front of the note */
  before?: string
  notations?: string
}
export interface XPart {
  name: string
  abbr?: string
  program?: number
  percussion?: boolean
  transpose?: { dia: number; chrom: number }
  staves: { clef: string }[]
  measures: { attributes: string; left?: string; right?: string; implicit?: boolean; voices: { staff: number; events: XEvent[] }[] }[]
}
const TYPES: Record<string, number> = { whole: 1, half: 2, quarter: 4, eighth: 8, '16th': 16, '32nd': 32, '64th': 64 }
const ticksOf = (e: XEvent, full: number) => {
  if (e.full) return full
  const b = (PPQ * 4) / (TYPES[e.type] ?? 4)
  const d = 2 * b - b / 2 ** e.dots
  return e.tuplet ? (d * e.tuplet.den) / e.tuplet.num : d
}
const CLEFS: Record<string, string> = {
  G: '<sign>G</sign><line>2</line>',
  F: '<sign>F</sign><line>4</line>',
  C: '<sign>C</sign><line>3</line>',
  T: '<sign>C</sign><line>4</line>',
  G8: '<sign>G</sign><line>2</line><clef-octave-change>-1</clef-octave-change>',
  P: '<sign>percussion</sign>',
}
export function emit(meta: { title?: string; composer?: string; lyricist?: string; copyright?: string }, parts: XPart[], barTicks: (m: number) => number): string {
  const list = parts.map((p, i) => `<score-part id="P${i + 1}"><part-name>${esc(p.name)}</part-name>${p.abbr ? `<part-abbreviation>${esc(p.abbr)}</part-abbreviation>` : ''}${p.program !== undefined || p.percussion ? `<midi-instrument id="P${i + 1}-I1"><midi-channel>${p.percussion ? 10 : (i % 9) + 1}</midi-channel><midi-program>${(p.program ?? 0) + 1}</midi-program></midi-instrument>` : ''}</score-part>`)
  const body = parts.map((p, pi) => {
    const ms = p.measures.map((x, m) => {
      let o = ''
      if (x.left) o += `<barline location="left">${x.left}</barline>`
      const tr = p.transpose
      o += `<attributes>${m === 0 ? `<divisions>${PPQ}</divisions>` : ''}${x.attributes}${m === 0 ? (p.staves.length > 1 ? `<staves>${p.staves.length}</staves>` : '') + p.staves.map((s, i) => `<clef number="${i + 1}">${CLEFS[s.clef]}</clef>`).join('') + (tr?.chrom ? `<transpose><diatonic>${tr.dia}</diatonic><chromatic>${tr.chrom}</chromatic></transpose>` : '') : ''}</attributes>`
      const full = barTicks(m)
      x.voices.forEach((v, vi) => {
        let t = 0
        for (const e of v.events) {
          const d = e.grace ? 0 : Math.round(ticksOf(e, full))
          t += d
          o += e.before ?? ''
          const nt = `${e.tuplet?.start ? '<tuplet type="start"/>' : ''}${e.tuplet?.stop ? '<tuplet type="stop"/>' : ''}${e.notations ?? ''}`
          const tail = `<voice>${vi + 1}</voice>${e.full ? '' : `<type>${e.type}</type>${'<dot/>'.repeat(e.dots)}`}${e.tuplet ? `<time-modification><actual-notes>${e.tuplet.num}</actual-notes><normal-notes>${e.tuplet.den}</normal-notes></time-modification>` : ''}<staff>${v.staff + 1}</staff>`
          const ly = (e.lyrics ?? []).map((l) => `<lyric number="${l.verse + 1}"><syllabic>${l.syl}</syllabic><text>${esc(l.text)}</text></lyric>`).join('')
          if (!e.notes.length) o += `<note${e.hidden ? ' print-object="no"' : ''}><rest${e.full ? ' measure="yes"' : ''}/><duration>${d}</duration>${tail}${nt ? `<notations>${nt}</notations>` : ''}</note>`
          e.notes.forEach((n, i) => {
            const pitch = p.percussion ? `<unpitched><display-step>${n.step}</display-step><display-octave>${n.octave}</display-octave></unpitched>` : `<pitch><step>${n.step}</step><alter>${n.alter}</alter><octave>${n.octave}</octave></pitch>`
            o += `<note>${e.grace ? '<grace slash="yes"/>' : ''}${i ? '<chord/>' : ''}${pitch}${e.grace ? '' : `<duration>${d}</duration>`}${n.tie ? '<tie type="start"/>' : ''}${tail}${i === 0 && nt ? `<notations>${nt}</notations>` : ''}${i === 0 ? ly : ''}</note>`
          })
        }
        if (vi < x.voices.length - 1 && t) o += `<backup><duration>${t}</duration></backup>`
      })
      if (x.right) o += `<barline location="right">${x.right}</barline>`
      return `<measure number="${m + 1}"${x.implicit ? ' implicit="yes"' : ''}>${o}</measure>`
    })
    return `<part id="P${pi + 1}">${ms.join('')}</part>`
  })
  const c = (t: string, v?: string) => (v ? `<creator type="${t}">${esc(v)}</creator>` : '')
  return `<score-partwise version="4.0"><work><work-title>${esc(meta.title ?? '')}</work-title></work><identification>${c('composer', meta.composer)}${c('lyricist', meta.lyricist)}${meta.copyright ? `<rights>${esc(meta.copyright)}</rights>` : ''}</identification><part-list>${list.join('')}</part-list>${body.join('')}</score-partwise>`
}
export const harmonyXml = (root: { step: string; alter: number }, kind: string, bass?: { step: string; alter: number }, offset = 0) =>
  `<harmony><root><root-step>${root.step}</root-step><root-alter>${root.alter}</root-alter></root><kind text="${esc(kind)}">${kind ? 'other' : 'major'}</kind>${bass ? `<bass><bass-step>${bass.step}</bass-step><bass-alter>${bass.alter}</bass-alter></bass>` : ''}${offset ? `<offset>${offset}</offset>` : ''}</harmony>`

// ---------------------------------------------------------------- MuseScore
/** MuseScore's tonal pitch class counts fifths with C = 14. */
const fromTpc = (tpc: number) => fromLof(tpc - 14)

export function fromMuseScore(src: string): Score {
  const root = parseXml(src).documentElement
  if (root.localName !== 'museScore') throw new Error('This is not a MuseScore file.')
  const score = kid(root, 'Score') ?? root
  const tag = (n: string) => kids(score, 'metaTag').find((t) => t.getAttribute('name') === n)?.textContent?.trim()
  const staffEls = kids(score, 'Staff')
  if (!staffEls.length) throw new Error('This MuseScore file is too old to be read directly. Please export it as MusicXML.')
  const vbox = kids(staffEls[0], 'VBox').flatMap((b) => kids(b, 'Text'))
  const boxText = (style: string) => text(vbox.find((t) => text(t, 'style')?.toLowerCase() === style), 'text')
  const parts: XPart[] = []
  const lens: number[] = []
  let meter = { n: 4, d: 4 }
  let next = 0
  for (const pe of kids(score, 'Part')) {
    const inst = kid(pe, 'Instrument')
    const defs = kids(pe, 'Staff')
    const count = Math.max(1, defs.length)
    const els = staffEls.slice(next, next + count)
    next += count
    const chrom = num(inst, 'transposeChromatic') ?? 0
    const part: XPart = {
      name: text(inst, 'longName') || text(pe, 'trackName') || 'Part',
      abbr: text(inst, 'shortName'),
      program: Number(path(inst, 'Channel', 'program')?.getAttribute('value') ?? 0),
      percussion: num(inst, 'useDrumset') === 1,
      transpose: { chrom, dia: num(inst, 'transposeDiatonic') ?? 0 },
      staves: els.map(() => ({ clef: 'G' })),
      measures: [],
    }
    els.forEach((_, i) => {
      const dc = text(defs[i], 'defaultClef') ?? kids(inst, 'clef').find((c) => c.getAttribute('staff') === String(i + 1))?.textContent ?? (i === 1 ? 'F' : 'G')
      part.staves[i].clef = part.percussion ? 'P' : clef(dc)
    })
    els.forEach((se, si) => {
      kids(se, 'Measure').forEach((me, m) => {
        const x = (part.measures[m] ??= { attributes: '', voices: [] })
        const lenAttr = me.getAttribute('len')
        const voices = kids(me, 'voice')
        if (!voices.length) voices.push(me)
        if (kid(me, 'startRepeat')) x.left = `${x.left ?? ''}<bar-style>heavy-light</bar-style><repeat direction="forward"/>`
        const er = kid(me, 'endRepeat')
        if (er) x.right = `<bar-style>light-heavy</bar-style><repeat direction="backward" times="${er.textContent || 2}"/>`
        voices.forEach((ve) => {
          const events: XEvent[] = []
          let tup: { num: number; den: number; fresh: boolean } | undefined
          let before = ''
          let shift = 0
          for (const e of kids(ve)) {
            const n = e.localName
            if (n === 'KeySig' && si === 0) x.attributes = `<key><fifths>${num(e, 'accidental') ?? num(e, 'concertKey') ?? 0}</fifths></key>` + x.attributes
            else if (n === 'TimeSig') {
              if (parts.length === 0 && si === 0) meter = { n: num(e, 'sigN') ?? 4, d: num(e, 'sigD') ?? 4 }
              if (si === 0) x.attributes += `<time><beats>${num(e, 'sigN')}</beats><beat-type>${num(e, 'sigD')}</beat-type></time>`
            } else if (n === 'Tempo') {
              const q = (num(e, 'tempo') ?? 2) * 60
              before += `<direction><sound tempo="${q.toFixed(2)}"/></direction>`
            } else if (n === 'RehearsalMark') before += `<direction><direction-type><rehearsal>${esc(text(e, 'text') ?? '')}</rehearsal></direction-type></direction>`
            else if (n === 'StaffText' || n === 'SystemText') before += `<direction><direction-type><words>${esc(text(e, 'text') ?? '')}</words></direction-type></direction>`
            else if (n === 'Dynamic') before += `<direction><direction-type><dynamics><${/^[pmf]+$/.test(text(e, 'subtype') ?? '') ? text(e, 'subtype') : 'mf'}/></dynamics></direction-type></direction>`
            else if (n === 'Harmony') {
              const h = kid(e, 'harmonyInfo') ?? e
              const r = num(h, 'root')
              const b = num(h, 'base') ?? num(h, 'bass')
              if (r !== undefined) before += harmonyXml(fromTpc(r), text(h, 'name') ?? '', b !== undefined ? fromTpc(b) : undefined, Math.round(shift * 4 * PPQ))
            } else if (n === 'Tuplet') tup = { num: num(e, 'actualNotes') ?? 3, den: num(e, 'normalNotes') ?? 2, fresh: true }
            else if (n === 'endTuplet') {
              const l = events[events.length - 1]
              if (l?.tuplet) l.tuplet.stop = true
              tup = undefined
            } else if (n === 'BarLine') {
              const st = text(e, 'subtype')
              if (si === 0 && !x.right && (st === 'end' || st === 'double')) x.right = `<bar-style>${st === 'end' ? 'light-heavy' : 'light-light'}</bar-style>`
            } else if (n === 'Chord' || n === 'Rest') {
              for (const [type, b] of Object.entries(TYPES))
                while (shift >= 1 / b - 1e-9) {
                  events.push({ notes: [], type, dots: 0, hidden: true })
                  shift -= 1 / b
                }
              shift = 0
              const type = text(e, 'durationType') ?? 'quarter'
              const grace = ['acciaccatura', 'appoggiatura', 'grace4', 'grace16', 'grace32'].some((g) => kid(e, g))
              const ev: XEvent = { notes: [], type, dots: num(e, 'dots') ?? 0, full: type === 'measure', grace, before }
              before = ''
              if (tup && !grace) {
                ev.tuplet = { num: tup.num, den: tup.den, start: tup.fresh, stop: false }
                tup.fresh = false
              }
              let nt = ''
              for (const a of kids(e, 'Articulation')) {
                const t = (text(a, 'subtype') ?? '').toLowerCase()
                if (t.includes('staccato')) nt += '<articulations><staccato/></articulations>'
                else if (t.includes('tenuto')) nt += '<articulations><tenuto/></articulations>'
                else if (t.includes('accent')) nt += '<articulations><accent/></articulations>'
              }
              for (const sp of kids(e, 'Spanner')) if (sp.getAttribute('type') === 'Slur') nt += `<slur type="${kid(sp, 'next') ? 'start' : 'stop'}"/>`
              ev.notations = nt
              for (const ne of kids(e, 'Note')) {
                const midi = num(ne, 'pitch') ?? 60
                // the file stores sounding pitch; tpc2 is the written spelling of transposing instruments
                const drum = part.percussion ? DRUMS.find((d) => d.midi === midi) : undefined
                if (drum) {
                  ev.notes.push({ step: drum.step, alter: 0, octave: drum.octave })
                  continue
                }
                const p = fromTpc((chrom && num(ne, 'tpc2')) || (num(ne, 'tpc') ?? 14))
                const pc = [0, 2, 4, 5, 7, 9, 11]['CDEFGAB'.indexOf(p.step)] + p.alter
                const tie = kids(ne, 'Spanner').some((s) => s.getAttribute('type') === 'Tie' && kid(s, 'next')) || !!kid(ne, 'Tie')
                ev.notes.push({ ...p, octave: Math.round((midi - chrom - pc) / 12) - 1, tie })
              }
              for (const l of kids(e, 'Lyrics')) (ev.lyrics ??= []).push({ verse: num(l, 'no') ?? 0, text: text(l, 'text') ?? '', syl: text(l, 'syllabic') ?? 'single' })
              events.push(ev)
            } else if (n === 'location') {
              // moves the cursor: back and forth around symbols between notes, or over a gap in a voice
              const f = /^(-?\d+)\/(\d+)$/.exec(text(e, 'fractions') ?? '')
              if (f) shift += +f[1] / +f[2]
            }
          }
          if (events.length) {
            if (before) events[events.length - 1].before = (events[events.length - 1].before ?? '') + before
            x.voices.push({ staff: si, events })
          }
        })
        if (parts.length === 0 && si === 0) {
          const f = /^(\d+)\/(\d+)$/.exec(lenAttr ?? '')
          lens[m] = ((f ? +f[1] / +f[2] : meter.n / meter.d) * 4 * PPQ) | 0
        }
        if (lenAttr) x.implicit = true
      })
    })
    parts.push(part)
  }
  return fromMusicXml(
    emit({ title: boxText('title') || tag('workTitle'), composer: boxText('composer') || tag('composer'), lyricist: boxText('lyricist') || boxText('poet') || tag('lyricist'), copyright: tag('copyright') }, parts, (m) => lens[m] ?? 4 * PPQ),
  )
}
const clef = (c: string) => (c.startsWith('F') ? 'F' : c === 'C4' ? 'T' : c.startsWith('C') ? 'C' : c === 'G8vb' || c === 'G8vbp' ? 'G8' : c.startsWith('PERC') ? 'P' : 'G')

// ---------------------------------------------------------------- MEI
const MEI_DUR: Record<string, string> = { '1': 'whole', '2': 'half', '4': 'quarter', '8': 'eighth', '16': '16th', '32': '32nd', '64': '64th', breve: 'whole' }
const MEI_ACC: Record<string, number> = { s: 1, f: -1, n: 0, x: 2, ss: 2, ff: -2 }

export function fromMei(src: string): Score {
  const doc = parseXml(src)
  const all = (e: Element | Document, n: string) => [...e.getElementsByTagNameNS('*', n)]
  const music = all(doc, 'music')[0]
  if (!music) throw new Error('This MEI file contains no music.')
  const def = all(music, 'scoreDef')[0]
  const keyFifths = (e: Element | undefined) => {
    const k = e?.getAttribute('key.sig') ?? e?.getAttribute('keysig') ?? kid(e, 'keySig')?.getAttribute('sig')
    if (k == null) return undefined
    return k === '0' ? 0 : parseInt(k, 10) * (k.endsWith('f') ? -1 : 1)
  }
  const meterOf = (e: Element | undefined) => {
    const ms = kid(e, 'meterSig')
    const n = Number(e?.getAttribute('meter.count') ?? ms?.getAttribute('count'))
    const d = Number(e?.getAttribute('meter.unit') ?? ms?.getAttribute('unit'))
    const sym = e?.getAttribute('meter.sym') ?? ms?.getAttribute('sym')
    if (!n || !d) return sym === 'cut' ? { n: 2, d: 2 } : sym === 'common' ? { n: 4, d: 4 } : undefined
    return { n, d }
  }
  const sdefs = all(def, 'staffDef')
  let key = keyFifths(def) ?? keyFifths(sdefs[0]) ?? 0
  let meter = meterOf(def) ?? meterOf(sdefs[0]) ?? { n: 4, d: 4 }
  const clefOf = (e: Element | undefined) => {
    const c = kid(e, 'clef')
    const sh = e?.getAttribute('clef.shape') ?? c?.getAttribute('shape') ?? 'G'
    const ln = e?.getAttribute('clef.line') ?? c?.getAttribute('line')
    const dis = e?.getAttribute('clef.dis') ?? c?.getAttribute('dis')
    return sh === 'perc' ? 'P' : sh === 'F' ? 'F' : sh === 'C' ? (ln === '4' ? 'T' : 'C') : dis === '8' ? 'G8' : 'G'
  }
  const parts: XPart[] = sdefs.map((d, i) => ({ name: text(d, 'label') || d.getAttribute('label') || (sdefs.length > 1 ? `Part ${i + 1}` : 'Melody'), staves: [{ clef: clefOf(d) }], percussion: clefOf(d) === 'P', measures: [] }))
  const tieFrom = new Set(all(music, 'tie').map((t) => t.getAttribute('startid')?.slice(1)))
  const lens: number[] = []
  let pendingKey = true
  let pendingMeter = true
  let m = 0
  const walk = (e: Element) => {
    for (const c of kids(e)) {
      if (c.localName === 'scoreDef' && c !== def) {
        const k = keyFifths(c) ?? keyFifths(all(c, 'staffDef')[0])
        const t = meterOf(c) ?? meterOf(all(c, 'staffDef')[0])
        if (k !== undefined) (key = k), (pendingKey = true)
        if (t) (meter = t), (pendingMeter = true)
      } else if (c.localName === 'measure') measure(c)
      else walk(c)
    }
  }
  const measure = (me: Element) => {
    const nominal = (4 * PPQ * meter.n) / meter.d
    let longest = 0
    parts.forEach((p, pi) => {
      const st = kids(me, 'staff').find((x) => Number(x.getAttribute('n')) === Number(sdefs[pi].getAttribute('n') ?? pi + 1))
      const attributes = (pendingKey ? `<key><fifths>${key}</fifths></key>` : '') + (pendingMeter ? `<time><beats>${meter.n}</beats><beat-type>${meter.d}</beat-type></time>` : '')
      const voices = kids(st, 'layer').map((ly) => {
        const acc = new Map<string, number>()
        const events: XEvent[] = []
        const visit = (e: Element, tup?: { num: number; den: number }) => {
          for (const c of kids(e)) {
            const n = c.localName
            if (n === 'beam' || n === 'graceGrp') visit(c, tup)
            else if (n === 'tuplet') {
              const t = { num: Number(c.getAttribute('num') ?? 3), den: Number(c.getAttribute('numbase') ?? 2) }
              const a = events.length
              visit(c, t)
              const inner = events.slice(a).filter((x) => x.tuplet)
              if (inner.length) {
                inner[0].tuplet!.start = true
                inner[inner.length - 1].tuplet!.stop = true
              }
            } else if (['note', 'chord', 'rest', 'mRest', 'space', 'mSpace'].includes(n)) {
              const dur = c.getAttribute('dur') ?? kid(c, 'note')?.getAttribute('dur') ?? '4'
              const ev: XEvent = { notes: [], type: MEI_DUR[dur] ?? 'quarter', dots: Number(c.getAttribute('dots') ?? 0) || kids(c, 'dot').length, full: n === 'mRest' || n === 'mSpace', hidden: n === 'space', grace: c.hasAttribute('grace') }
              if (tup && !ev.grace) ev.tuplet = { ...tup, start: false, stop: false }
              for (const x of n === 'note' ? [c] : n === 'chord' ? kids(c, 'note') : []) {
                const step = (x.getAttribute('pname') ?? 'c').toUpperCase() as Step
                const octave = Number(x.getAttribute('oct') ?? 4)
                const ac = kid(x, 'accid')
                const w = x.getAttribute('accid') ?? ac?.getAttribute('accid')
                const g = x.getAttribute('accid.ges') ?? ac?.getAttribute('accid.ges')
                const k = step + octave
                if (w != null) acc.set(k, MEI_ACC[w] ?? 0)
                const alter = w != null ? (MEI_ACC[w] ?? 0) : g != null ? (MEI_ACC[g] ?? 0) : (acc.get(k) ?? keyAlterOf(key, step))
                const id = x.getAttribute('xml:id') ?? x.getAttributeNS('http://www.w3.org/XML/1998/namespace', 'id')
                ev.notes.push({ step, octave, alter, tie: /[im]/.test(x.getAttribute('tie') ?? c.getAttribute('tie') ?? '') || (!!id && tieFrom.has(id)) })
              }
              for (const v of kids(c, 'verse')) {
                const sy = kid(v, 'syl')
                const wp = sy?.getAttribute('wordpos')
                const t = text(sy)
                if (t) (ev.lyrics ??= []).push({ verse: Number(v.getAttribute('n') ?? 1) - 1, text: t, syl: wp === 'i' ? 'begin' : wp === 'm' ? 'middle' : wp === 't' ? 'end' : 'single' })
              }
              events.push(ev)
            }
          }
        }
        visit(ly)
        longest = Math.max(longest, events.reduce((a, e) => a + (e.grace || e.full ? 0 : ticksOf(e, nominal)), 0))
        return { staff: 0, events }
      })
      // chord symbols attach to the event at their time stamp
      for (const h of kids(me, 'harm').filter((x) => Number(x.getAttribute('staff') ?? 1) === Number(sdefs[pi].getAttribute('n') ?? pi + 1))) {
        const c = /^([A-G])([#♯b♭]?)([^/]*)(?:\/([A-G])([#♯b♭]?))?$/.exec((h.textContent ?? '').trim())
        const evs = voices[0]?.events
        if (!c || !evs) continue
        const at = ((Number(h.getAttribute('tstamp') ?? 1) - 1) * 4 * PPQ) / meter.d
        let t = 0
        const a = (x?: string) => (!x ? 0 : /[#♯]/.test(x) ? 1 : -1)
        for (const e of evs) {
          const d = e.grace ? 0 : ticksOf(e, nominal)
          if (at < t + d) {
            e.before = (e.before ?? '') + harmonyXml({ step: c[1], alter: a(c[2]) }, c[3], c[4] ? { step: c[4], alter: a(c[5]) } : undefined)
            break
          }
          t += d
        }
      }
      const l = me.getAttribute('left')
      const r = me.getAttribute('right')
      p.measures.push({
        attributes,
        voices,
        ...(l === 'rptstart' && { left: '<repeat direction="forward"/>' }),
        ...((r === 'rptend' || r === 'rptboth') && { right: '<bar-style>light-heavy</bar-style><repeat direction="backward"/>' }),
        ...(r === 'end' && { right: '<bar-style>light-heavy</bar-style>' }),
        ...(r === 'dbl' && { right: '<bar-style>light-light</bar-style>' }),
        ...(longest && longest < nominal && { implicit: true }),
      })
    })
    lens[m++] = longest || nominal
    pendingKey = pendingMeter = false
  }
  walk(music)
  if (!m) throw new Error('This file contains no measures.')
  const head = all(doc, 'meiHead')[0]
  // the title of the file may be empty and that of the work filled in
  const first = (n: string) => (head ? all(head, n).map((e) => e.textContent?.trim()).find(Boolean) : undefined)
  return fromMusicXml(emit({ title: first('title'), composer: first('composer') }, parts, (i) => lens[i]))
}
const keyAlterOf = (f: number, s: Step) => {
  const i = 'FCGDAEB'.indexOf(s)
  return f > 0 ? (i < f ? 1 : 0) : 6 - i < -f ? -1 : 0
}
