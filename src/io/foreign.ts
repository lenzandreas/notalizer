/** Common ground of the importers, which translate to MusicXML and read that, and the importer for MEI and ABC. */
import { keyAlter } from '../model/pitch'
import { PPQ, type Play, type Score, type Slash, type Step } from '../model/types'
import { fromMusicXml } from './musicxml-read'
import { BASE, CLEF, TYPE } from './names'
import { esc, kid, kids, parseXml, text } from './xml'

export interface XNote {
  step: Step
  alter: number
  octave: number
  tie?: boolean
  /** String to play it on, 1 is the highest */
  string?: number
  play?: Play
  spoken?: boolean
}
export interface XEvent {
  notes: XNote[]
  type: string
  dots: number
  full?: boolean
  hidden?: boolean
  tuplet?: { num: number; den: number; start: boolean; stop: boolean }
  grace?: boolean
  slash?: boolean
  /** Slashes instead of note heads */
  heads?: Slash
  lyrics?: { verse: number; text: string; syl: string }[]
  /** Raw MusicXML placed in front of the note and behind it */
  before?: string
  after?: string
  /** Ticks from the start of the bar; without it, events follow each other */
  at?: number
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
export const ticksOf = (e: XEvent, full: number) => {
  if (e.full) return full
  const b = (PPQ * 4) / (BASE[e.type] ?? 4)
  const d = 2 * b - b / 2 ** e.dots
  return e.tuplet ? (d * e.tuplet.den) / e.tuplet.num : d
}
/** The names of clefs in MuseScore and our importers */
export const CLEFS: Record<string, string> = { ...CLEF, G8: CLEF.G8vb, P: CLEF.perc }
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
          if (!e.grace && e.at !== undefined && Math.round(e.at) > t) {
            o += `<forward><duration>${Math.round(e.at) - t}</duration></forward>`
            t = Math.round(e.at)
          }
          t += d
          o += e.before ?? ''
          const nt = `${e.tuplet?.start ? '<tuplet type="start"/>' : ''}${e.tuplet?.stop ? '<tuplet type="stop"/>' : ''}${e.notations ?? ''}`
          const tail = `<voice>${vi + 1}</voice>${e.full ? '' : `<type>${e.type}</type>${'<dot/>'.repeat(e.dots)}`}${e.tuplet ? `<time-modification><actual-notes>${e.tuplet.num}</actual-notes><normal-notes>${e.tuplet.den}</normal-notes></time-modification>` : ''}<staff>${v.staff + 1}</staff>`
          const ly = (e.lyrics ?? []).map((l) => `<lyric number="${l.verse + 1}"><syllabic>${l.syl}</syllabic><text>${esc(l.text)}</text></lyric>`).join('')
          if (!e.notes.length) o += `<note${e.hidden ? ' print-object="no"' : ''}><rest${e.full ? ' measure="yes"' : ''}/><duration>${d}</duration>${tail}${nt ? `<notations>${nt}</notations>` : ''}</note>`
          e.notes.forEach((n, i) => {
            const pitch = p.percussion ? `<unpitched><display-step>${n.step}</display-step><display-octave>${n.octave}</display-octave></unpitched>` : `<pitch><step>${n.step}</step><alter>${n.alter}</alter><octave>${n.octave}</octave></pitch>`
            o += `<note>${e.grace ? `<grace${e.slash === false ? '' : ' slash="yes"'}/>` : ''}${i ? '<chord/>' : ''}${pitch}${e.grace ? '' : `<duration>${d}</duration>`}${n.tie ? '<tie type="start"/>' : ''}${tail}${e.heads ? `${e.heads === 'beats' ? '<stem>none</stem>' : ''}<notehead>slash</notehead>` : n.spoken ? '<notehead>x</notehead>' : ''}${(i === 0 && nt) || n.string || n.play ? `<notations>${i ? '' : nt}${n.play === 'slide' ? '<slide type="start"/>' : ''}${n.string || n.play ? `<technical>${n.string ? `<string>${n.string}</string>` : ''}${n.play === 'hammer' ? '<hammer-on type="start">H</hammer-on>' : typeof n.play === 'number' ? `<bend><bend-alter>${n.play}</bend-alter></bend>` : ''}</technical>` : ''}</notations>` : ''}${i === 0 ? ly : ''}</note>`
          })
          o += e.after ?? ''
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

// ---------------------------------------------------------------- MEI
const MEI_DUR: Record<string, string> = { ...TYPE, breve: 'whole' }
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
        if (k !== undefined) [key, pendingKey] = [k, true]
        if (t) [meter, pendingMeter] = [t, true]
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
                const alter = w != null ? (MEI_ACC[w] ?? 0) : g != null ? (MEI_ACC[g] ?? 0) : (acc.get(k) ?? keyAlter(key, step))
                const id = x.getAttribute('xml:id') ?? x.getAttributeNS('http://www.w3.org/XML/1998/namespace', 'id')
                ev.notes.push({ step, octave, alter, tie: /[im]/.test(x.getAttribute('tie') ?? c.getAttribute('tie') ?? '') || (!!id && tieFrom.has(id)), spoken: x.getAttribute('head.shape') === 'x' })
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
  const s = fromMusicXml(emit({ title: first('title'), composer: first('composer') }, parts, (i) => lens[i]))
  // verses after the music
  const verse = (lg: Element) => all(lg, 'l').map((x) => (x.textContent ?? '').replace(/\s+/g, ' ').trim()).join('\n').trim()
  const after = all(music, 'lg').filter((x) => !all(x, 'lg').length).map(verse).filter(Boolean)
  if (after.length) s.after = after.join('\n\n')
  return s
}
/** The words after the music in ABC, which stand on lines with W: */
export function abcWords(abc: string): string {
  // a file can have several tunes, and the first is read
  const [tune] = abc.slice(Math.max(0, abc.search(/^X:/m))).split(/\n(?=X:)/)
  return [...tune.matchAll(/^W:[ \t]*(.*)$/gm)].map((x) => x[1].trim()).join('\n').trim()
}
