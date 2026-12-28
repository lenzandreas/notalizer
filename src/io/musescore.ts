/** Reads MuseScore files of versions 1 to 4 (.mscx, or taken out of .mscz). */
import { exactDur } from '../model/duration'
import { DRUMS, fromLof, midiOf } from '../model/pitch'
import { neckOf, setTab, setTuning, tuningText } from '../model/tab'
import { PPQ, type Fretted, type Jump, type MeasureInfo, type Play, type Score } from '../model/types'
import { CLEFS, emit, harmonyXml, ticksOf, type XEvent, type XPart } from './foreign'
import { fromMusicXml } from './musicxml-read'
import { TYPE } from './names'
import { esc, kid, kids, num, parseXml, path, text } from './xml'

/** MuseScore's tonal pitch class counts fifths with C = 14. */
const fromTpc = (tpc: number) => fromLof(tpc - 14)
const WHOLE = PPQ * 4
const fraction = (s: string | undefined) => {
  const f = /^(-?\d+)\/(\d+)$/.exec(s?.trim() ?? '')
  return f ? (+f[1] / +f[2]) * WHOLE : 0
}
const clefOf = (c: string) => (c.startsWith('F') ? 'F' : c === 'C4' ? 'T' : c.startsWith('C') ? 'C' : c === 'G8vb' || c === 'G8vbp' || c === 'G8vbo' ? 'G8' : c.startsWith('PERC') ? 'P' : 'G')
const words = (e: Element | undefined) => [...(e?.childNodes ?? [])].map((n) => n.textContent ?? '').join('').replace(/\s+/g, ' ').trim()
const direction = (xml: string) => `<direction><direction-type>${xml}</direction-type></direction>`

const ARTICS: [RegExp, string][] = [
  [/stac/, '<staccato/>'],
  [/tenuto|portato/, '<tenuto/>'],
  [/accent|sforzato/, '<accent/>'],
  [/marcato/, '<strong-accent/>'],
]
const MARKERS: Record<string, Jump> = { segno: 'segno', varsegno: 'segno', coda: 'toCoda', tocoda: 'toCoda', tocodasym: 'toCoda', codab: 'coda', varcoda: 'coda', fine: 'fine' }

interface Bar {
  el: Element
  start: number
  len: number
  irregular: boolean
}

export function fromMuseScore(src: string): Score {
  const root = parseXml(src).documentElement
  if (root.localName !== 'museScore') throw new Error('This is not a MuseScore file.')
  const version = parseFloat(root.getAttribute('version') ?? '3')
  const score = kid(root, 'Score') ?? root
  const tag = (n: string) => kids(score, 'metaTag').find((t) => t.getAttribute('name') === n)?.textContent?.trim()
  const staffEls = kids(score, 'Staff')
  if (!staffEls.length) throw new Error('This file contains no staves.')
  const vbox = kids(staffEls[0], 'VBox').flatMap((b) => kids(b, 'Text'))
  const boxText = (...styles: string[]) => {
    const all = vbox.filter((t) => styles.includes((text(t, 'style') ?? '').toLowerCase().replace(/[ _]/g, '')))
    return all.map((t) => words(kid(t, 'text'))).find(Boolean)
  }

  // bars and their lengths; bars that merely sum up rests are written in addition to the real ones
  const barsOf = (staff: Element) => kids(staff, 'Measure').filter((m) => !kid(m, 'multiMeasureRest'))
  const bars: Bar[] = []
  let nominal = WHOLE
  let at = 0
  for (const el of barsOf(staffEls[0])) {
    const sig = [...kids(el, 'TimeSig'), ...kids(el, 'voice').flatMap((v) => kids(v, 'TimeSig'))][0]
    if (sig) nominal = (WHOLE * (num(sig, 'sigN') ?? num(sig, 'nom1') ?? 4)) / (num(sig, 'sigD') ?? num(sig, 'den') ?? 4)
    const len = fraction(el.getAttribute('len') ?? undefined) || nominal
    bars.push({ el, start: at, len, irregular: len !== nominal })
    at += len
  }
  const infos: Partial<MeasureInfo>[] = bars.map(() => ({}))
  /** Distance given by a <location> from a position */
  const goal = (from: number, m: number, loc: Element | undefined) => {
    const over = num(loc, 'measures') ?? 0
    const base = bars[Math.min(bars.length - 1, Math.max(0, m + over))]?.start ?? 0
    return (over ? base + (from - bars[m].start) : from) + fraction(text(loc, 'fractions'))
  }

  const parts: XPart[] = []
  const necks: Partial<Record<number, { kind: Fretted; open: number[]; capo: number; only: boolean }>> = {}
  let next = 0
  for (const pe of kids(score, 'Part')) {
    const inst = kid(pe, 'Instrument')
    const defs = kids(pe, 'Staff')
    const count = Math.max(1, defs.length)
    /** Slurs that are read as hammer-ons */
    const arcs = new Set<Element | undefined>()
    const picked = new Map<string, { string?: number; play?: Play }[]>()
    let els = staffEls.slice(next, next + count)
    let mine = defs
    next += count
    if (!els.length) continue
    // tablature repeats what the staff above says
    const tab = (d: Element | undefined) => kid(d, 'StaffType')?.getAttribute('group') === 'tablature'
    if (defs.some(tab) && defs.some((d) => !tab(d))) {
      els = els.filter((_, i) => !tab(defs[i]))
      mine = defs.filter((d) => !tab(d))
    }
    const chrom = num(inst, 'transposeChromatic') ?? 0
    const drums = num(inst, 'useDrumset') === 1
    if (defs.some(tab) && !drums) {
      necks[parts.length] = { ...neckOf(kids(kid(inst, 'StringData'), 'string').map((q) => Number(q.textContent)), true), only: defs.every(tab) }
      // the strings are found in the tablature, in the same order for each note name of a bar
      const tabBars = barsOf(staffEls.slice(next - count, next).find((_, i) => tab(defs[i]))!)
      // a slur over two notes in tablature is a hammer-on or a pull-off
      const legato = new Set<Element>()
      for (let v = 0; v < 4; v++) {
        const row = tabBars.flatMap((me) => kids(kids(me, 'voice')[v], 'Chord'))
        const slur = (c: Element | undefined, end: string) => kids(c, 'Spanner').find((x) => /^(Slur|HammerOnPullOff)$/.test(x.getAttribute('type') ?? '') && kid(x, end))
        row.forEach((c, i) => {
          // the slur of a tied note goes over the ties
          let k = i + 1
          while (row[k] && !slur(row[k], 'prev') && kids(row[k], 'Note').some((n) => kids(n, 'Spanner').some((x) => x.getAttribute('type') === 'Tie' && kid(x, 'prev')))) k++
          const [from, to] = [slur(c, 'next'), slur(row[k], 'prev')]
          if (!from || !to) return
          legato.add(c)
          arcs.add(from).add(to)
        })
      }
      tabBars.forEach((me, m) => {
        for (const ne of me.getElementsByTagName('Note')) {
          const key = `${m}:${(num(ne, 'pitch') ?? 0) % 12}${isX(ne, version) ? 'x' : ''}`
          const at = num(ne, 'string')
          picked.set(key, [...(picked.get(key) ?? []), { ...(at !== undefined && { string: at + 1 }), play: playOf(ne, legato) }])
        }
      })
    }
    const part: XPart = {
      name: text(inst, 'longName') || text(pe, 'trackName') || 'Part',
      abbr: text(inst, 'shortName'),
      program: Number(path(inst, 'Channel', 'program')?.getAttribute('value') ?? 0),
      percussion: drums,
      transpose: { chrom, dia: num(inst, 'transposeDiatonic') ?? 0 },
      staves: els.map((_, i) => {
        const dc = text(mine[i], 'defaultClef') ?? kids(inst, 'clef').find((c) => c.getAttribute('staff') === String(i + 1))?.textContent ?? (i === 1 ? 'F' : 'G')
        const only = tab(mine[i]) && necks[parts.length]?.kind
        return { clef: drums ? 'P' : only ? (only === 'bass' ? 'F' : only === 'guitar' && !chrom ? 'G8' : 'G') : clefOf(dc) }
      }),
      measures: bars.map(() => ({ attributes: '', voices: [] })),
    }
    // numbers of slurs, by id (version 2) or by where they began
    const open = new Map<string, number>()
    let slurNo = 0
    els.forEach((se, si) => {
      const ofScore = si === 0 && parts.length === 0
      const wedges: { from: number; to: number; dim: boolean }[] = []
      const wedgeById = new Map<string, { from: number; to: number; dim: boolean }>()
      const shifts: { from: number; to: number; by: number }[] = []
      const shiftById = new Map<string, (typeof shifts)[number]>()
      const voltaById = new Map<string, { from: number; ends: number[] }>()
      const placed: { abs: number; e: XEvent; v: number }[] = []
      barsOf(se).forEach((me, m) => {
        const bar = bars[m]
        const x = part.measures[m]
        if (!bar) return
        const info = infos[m]
        if (ofScore) {
          if (kid(me, 'startRepeat')) info.repeatStart = true
          const er = kid(me, 'endRepeat')
          if (er) info.repeatEnd = Number(er.textContent) || 2
          for (const k of kids(me, 'Marker')) {
            const j = MARKERS[(text(k, 'label') ?? '').toLowerCase()]
            if (j) info.jump = j
          }
          for (const k of kids(me, 'Jump')) {
            const [to, until] = [text(k, 'jumpTo'), text(k, 'playUntil')]
            info.jump = `${to === 'segno' || to === 'varsegno' ? 'ds' : 'dc'}${until === 'fine' ? 'Fine' : until === 'coda' || until === 'varcoda' ? 'Coda' : ''}` as Jump
          }
          if (kids(me, 'LayoutBreak').some((b) => text(b, 'subtype') === 'page') && infos[m + 1]) infos[m + 1].break = 'page'
        }
        const lists: XEvent[][] = []
        const old = !kid(me, 'voice')
        for (const [vi, ve] of (old ? [me] : kids(me, 'voice')).entries()) {
          // where the next element goes, in ticks of the bar
          let cur = 0
          const tuplets = new Map<string, { num: number; den: number; fresh: boolean; last?: XEvent }>()
          let tup: string | undefined
          let before = ''
          let chords: { at: number; e: Element; box?: Element }[] = []
          let box: { at: number; e: Element } | undefined
          let fermata = false
          let joined = false
          let graces: XEvent[] = []
          let late: XEvent[] = []
          for (const e of kids(ve)) {
            const n = e.localName
            const v = old ? (((num(e, 'track') ?? 0) % 4) + 4) % 4 : vi
            const abs = bar.start + cur
            if (n === 'tick') cur = (Number(e.textContent) / 480) * PPQ - bar.start
            else if (n === 'location') cur += fraction(text(e, 'fractions'))
            else if (n === 'KeySig') {
              if (si) continue
              const concert = num(e, 'concertKey')
              const shift = (((-chrom * 7) % 12) + 12) % 12
              const f = num(e, 'accidental') ?? num(e, 'subtype') ?? (concert === undefined ? 0 : concert + (shift > 6 ? shift - 12 : shift))
              x.attributes = `<key><fifths>${f}</fifths>${text(e, 'mode') === 'minor' ? '<mode>minor</mode>' : ''}</key>${x.attributes.replace(/<key>.*?<\/key>/, '')}`
            } else if (n === 'TimeSig') {
              if (!si) x.attributes = `${x.attributes.replace(/<time>.*?<\/time>/, '')}<time><beats>${num(e, 'sigN') ?? num(e, 'nom1') ?? 4}</beats><beat-type>${num(e, 'sigD') ?? num(e, 'den') ?? 4}</beat-type></time>`
            } else if (n === 'Clef') {
              const c = clefOf(text(e, 'concertClefType') ?? text(e, 'subtype') ?? 'G')
              const to = cur > 0 ? m + 1 : m
              if (to === 0) part.staves[si].clef = drums ? 'P' : c
              else if (part.measures[to] && !drums) part.measures[to].attributes += `<clef number="${si + 1}">${CLEFS[c]}</clef>`
            } else if (n === 'Tempo') before += `<direction><sound tempo="${((num(e, 'tempo') ?? 2) * 60).toFixed(2)}"/></direction>`
            else if (n === 'RehearsalMark') {
              if (words(kid(e, 'text'))) info.section ??= words(kid(e, 'text'))
            } else if (n === 'StaffText' || n === 'SystemText' || n === 'Expression') {
              const t = words(kid(e, 'text'))
              if (t) before += direction(`<words>${esc(t)}</words>`)
            } else if (n === 'Dynamic') {
              const t = text(e, 'subtype') ?? ''
              if (/^(p{1,3}|mp|mf|f{1,3})$/.test(t)) before += direction(`<dynamics><${t}/></dynamics>`)
              else if (/^(sfz?|sffz|fz|rfz?|fp)$/.test(t)) before += direction('<dynamics><f/></dynamics>')
            } else if (n === 'Harmony') {
              chords.push({ at: cur, e, box: box?.at === cur ? box.e : undefined })
            } else if (n === 'FretDiagram') {
              box = { at: cur, e }
              for (const h of kids(e, 'Harmony')) chords.push({ at: cur, e: h, box: e })
              const early = chords.at(-1)
              if (early?.at === cur) early.box = e
            }
            else if (n === 'Fermata') fermata = true
            else if (n === 'BarLine') {
              const t = text(e, 'subtype')
              if (ofScore && cur >= bar.len && (t === 'end' || t === 'double')) info.barline = t === 'end' ? 'final' : 'double'
            } else if (n === 'Tuplet') {
              const id = e.getAttribute('id') ?? 'now'
              tuplets.set(id, { num: num(e, 'actualNotes') ?? 3, den: num(e, 'normalNotes') ?? 2, fresh: true })
              if (!old) tup = id
            } else if (n === 'endTuplet') {
              const l = tuplets.get(tup ?? '')?.last
              if (l?.tuplet) l.tuplet.stop = true
              tup = undefined
            } else if (n === 'HairPin') {
              const w = { from: abs, to: abs, dim: (num(e, 'subtype') ?? 0) % 2 === 1 }
              wedges.push(w)
              wedgeById.set(e.getAttribute('id') ?? '', w)
            } else if (n === 'Ottava') {
              const w = { from: abs, to: abs, by: ottava(e) }
              shifts.push(w)
              shiftById.set(e.getAttribute('id') ?? '', w)
            } else if (n === 'Volta') voltaById.set(e.getAttribute('id') ?? '', { from: m, ends: endings(e) })
            else if (n === 'endSpanner') {
              const id = e.getAttribute('id') ?? ''
              const w = wedgeById.get(id) ?? shiftById.get(id)
              if (w) w.to = abs
              const q = voltaById.get(id)
              if (q && ofScore) for (let k = q.from; k < (cur > 0 ? m + 1 : Math.max(m, q.from + 1)); k++) infos[k].volta = q.ends
            } else if (n === 'Spanner') {
              const to = kid(kid(e, 'next'), 'location')
              if (!to) continue
              const end = goal(abs, m, to)
              const type = e.getAttribute('type')
              if (type === 'HairPin') wedges.push({ from: abs, to: end, dim: (num(kid(e, 'HairPin'), 'subtype') ?? 0) % 2 === 1 })
              if (type === 'Ottava') shifts.push({ from: abs, to: end, by: ottava(kid(e, 'Ottava')) })
              if (type === 'Volta' && ofScore) for (let k = m; k < bars.length && bars[k].start < end - 1; k++) infos[k].volta = endings(kid(e, 'Volta'))
            } else if (n === 'Chord' || n === 'Rest') {
              const type = text(e, 'durationType') ?? 'quarter'
              const mark = kids(e).find((g) => /^(grace\d|acciaccatura$|appoggiatura$)/.test(g.localName))?.localName
              const ev: XEvent = { notes: [], type, dots: num(e, 'dots') ?? 0, before: '' }
              if (type === 'measure') ev.full = true
              // notes joined by a tremolo look twice as long as they are
              const pair = kids(e, 'Tremolo').some((q) => text(q, 'subtype')?.startsWith('c'))
              const real = (pair || joined) && !mark ? exactDur(Math.round(fraction(text(e, 'duration')))) : undefined
              if (real) Object.assign(ev, { type: TYPE[real.base], dots: real.dots })
              joined = pair
              if (mark) Object.assign(ev, { grace: true, slash: mark === 'acciaccatura' })
              const key = old ? text(e, 'Tuplet') : tup
              const t = key ? tuplets.get(key) : undefined
              if (t && !mark) {
                ev.tuplet = { num: t.num, den: t.den, start: t.fresh, stop: false }
                t.fresh = false
                t.last = ev
              }
              notesOf(e, ev, chrom, drums, version)
              kids(e, 'Note').forEach((ne, i) => !drums && ev.notes[i] && Object.assign(ev.notes[i], picked.get(`${m}:${(num(ne, 'pitch') ?? 0) % 12}${ev.notes[i].spoken ? 'x' : ''}`)?.shift()))
              for (const l of kids(e, 'Lyrics')) (ev.lyrics ??= []).push({ verse: num(l, 'no') ?? 0, text: words(kid(l, 'text')), syl: text(l, 'syllabic') ?? 'single' })
              let nt = ''
              for (const a of kids(e, 'Articulation')) {
                const s = (text(a, 'subtype') ?? '').toLowerCase()
                if (s.includes('fermata')) fermata = true
                const marks = ARTICS.filter(([re]) => re.test(s)).map((q) => q[1])
                if (marks.length) nt += `<articulations>${marks.join('')}</articulations>`
              }
              if (fermata && !mark) {
                nt += '<fermata/>'
                fermata = false
              }
              // slurs
              for (const s of kids(e, 'Slur')) {
                const id = 'slur' + (s.getAttribute('id') ?? s.getAttribute('number') ?? '')
                if (s.getAttribute('type') === 'start') {
                  open.set(id, ++slurNo)
                  nt += `<slur type="start" number="${slurNo}"/>`
                } else if (open.has(id)) nt += `<slur type="stop" number="${open.get(id)}"/>`
              }
              for (const s of kids(e, 'Spanner').filter((q) => q.getAttribute('type') === 'Slur' && !arcs.has(q))) {
                const [to, back] = [kid(kid(s, 'next'), 'location'), kid(kid(s, 'prev'), 'location')]
                if (back) {
                  const id = `${v}@${Math.round(goal(abs, m, back))}`
                  const o = open.get(id) ?? [...open].reverse().find(([k]) => k.endsWith(id.slice(id.indexOf('@'))))?.[1]
                  if (o) nt += `<slur type="stop" number="${o}"/>`
                }
                if (to) {
                  open.set(`${v}@${Math.round(abs)}`, ++slurNo)
                  nt += `<slur type="start" number="${slurNo}"/>`
                }
              }
              ev.notations = nt
              const list = (lists[v] ??= [])
              if (mark) {
                // small notes behind a note go in front of the following one
                ;(mark.endsWith('after') ? late : graces).push(ev)
                continue
              }
              ev.at = cur
              ev.before = before + chords.map((c) => harmony(c.e, c.box, c.at - cur)).join('')
              before = ''
              chords = []
              list.push(...graces, ev)
              graces = late
              late = []
              placed.push({ abs, e: ev, v })
              cur += ev.full ? fraction(text(e, 'duration')) || bar.len : ticksOf(ev, bar.len)
            }
          }
          const last = lists.flat().at(-1)
          if (last) last.after = (last.after ?? '') + before + chords.map((c) => harmony(c.e, c.box, c.at - cur)).join('')
          for (const [, t] of tuplets) if (old && t.last?.tuplet) t.last.tuplet.stop = true
        }
        for (let v = 0; v < 4; v++) if (lists[v]?.length) x.voices.push({ staff: si, events: lists[v] })
      })
      // under an "8va" the file holds the written pitch
      for (const w of shifts) for (const p of placed) if (p.abs >= w.from - 1 && p.abs < w.to - 1) for (const q of p.e.notes) q.octave += w.by
      // hairpins begin before their first note and end behind their last one
      for (const w of wedges) {
        const inside = placed.filter((p) => p.abs >= w.from - 1 && p.abs < w.to - 1)
        const v = inside[0]?.v
        const line = inside.filter((p) => p.v === v)
        if (line.length < 2) continue
        line[0].e.before += direction(`<wedge type="${w.dim ? 'diminuendo' : 'crescendo'}"/>`)
        const end = line[line.length - 1].e
        end.after = direction('<wedge type="stop"/>') + (end.after ?? '')
      }
    })
    bars.forEach((b, m) => (part.measures[m].implicit = b.irregular || undefined))
    parts.push(part)
  }
  const meta = {
    title: boxText('title', 'worktitle', 'movementtitle') || tag('workTitle') || tag('movementTitle'),
    composer: boxText('composer') || tag('composer'),
    lyricist: boxText('lyricist', 'poet') || tag('lyricist') || tag('poet'),
    copyright: tag('copyright'),
  }
  const s = fromMusicXml(emit(meta, parts, (m) => bars[m]?.len ?? WHOLE))
  s.subtitle = boxText('subtitle') ?? ''
  // text after the music, as further verses are written
  const after = [...staffEls[0].children].slice([...staffEls[0].children].findLastIndex((e) => e.localName === 'Measure') + 1)
  const verses = after.filter((e) => e.localName === 'TBox').flatMap((b) => (kid(kid(b, 'Text'), 'text')?.textContent ?? '').split(/\n\s*\n/)).map((v) => v.trim().replace(/^\d{1,2}[.)]\s*/, '')).filter(Boolean)
  if (verses.length) s.verses = verses
  infos.forEach((i, m) => s.measures[m] && Object.assign(s.measures[m], i))
  for (const [i, neck] of Object.entries(necks)) {
    if (!neck || s.parts[+i].clefs.length > 1) continue
    setTab(s.parts[+i], neck.kind, neck.only)
    setTuning(s.parts[+i], neck.open)
    // the tuning is written again
    const first = s.parts[+i].measures[0].staves[0][0][0]
    const tuned = tuningText(s.parts[+i])
    if (first?.text && tuned && first.text.startsWith(tuned)) first.text = first.text.slice(tuned.length).trim() || undefined
    if (neck.capo) s.settings.capo = neck.capo
  }
  return s
}
const ottava = (e: Element | undefined) => {
  const t = text(e, 'subtype') ?? '8va'
  return { '8va': 1, '0': 1, '8vb': -1, '1': -1, '15ma': 2, '2': 2, '15mb': -2, '3': -2 }[t] ?? 0
}
const endings = (v: Element | undefined) => {
  const l = (text(v, 'endings') ?? '1').split(/[^\d]+/).map(Number).filter(Boolean)
  return l.length ? l : [1]
}

function playOf(ne: Element, legato: Set<Element>): Play | undefined {
  if (legato.has(ne.parentElement!)) return 'hammer'
  if (kids(ne, 'Spanner').some((x) => x.getAttribute('type') === 'Glissando' && kid(x, 'next'))) return 'slide'
  // a whole tone is 100
  const by = Math.max(0, ...kids(kid(ne, 'Bend'), 'point').map((p) => Number(p.getAttribute('pitch')) || 0)) / 50
  return by > 0 ? (Math.max(1, Math.min(3, Math.round(by))) as Play) : undefined
}
/** Version 2 has numbers for the shapes of note heads */
const isX = (ne: Element, version: number) => (version < 3 ? text(ne, 'head') === '1' : /^(cross|xcircle|withx)$/.test(text(ne, 'head') ?? ''))
function notesOf(e: Element, ev: XEvent, chrom: number, drums: boolean, version: number) {
  for (const ne of kids(e, 'Note')) {
    const midi = num(ne, 'pitch') ?? 60
    if (text(ne, 'head') === 'slash') ev.heads = text(e, 'noStem') === '1' ? 'beats' : 'rhythm'
    const tie = version >= 3 ? kids(ne, 'Spanner').some((s) => s.getAttribute('type') === 'Tie' && kid(s, 'next')) : !!kid(ne, 'Tie')
    if (drums) {
      const d = DRUMS.find((q) => q.midi === midi) ?? DRUMS.reduce((a, q) => (Math.abs(q.midi - midi) < Math.abs(a.midi - midi) ? q : a))
      if (!ev.notes.some((q) => q.step === d.step && q.octave === d.octave)) ev.notes.push({ step: d.step, alter: 0, octave: d.octave, tie })
      continue
    }
    // the file stores sounding pitch; tpc2 is the written spelling of transposing instruments
    const p = fromTpc((chrom && num(ne, 'tpc2')) || (num(ne, 'tpc') ?? 14))
    ev.notes.push({ ...p, octave: Math.round((midi - chrom - midiOf({ ...p, octave: 0 })) / 12), tie, spoken: isX(ne, version) })
  }
}
function harmony(e: Element, box?: Element, offset = 0): string {
  const h = kid(e, 'harmonyInfo') ?? e
  // Roman numerals and Nashville numbers have no root note
  if (text(e, 'harmonyType') && text(e, 'harmonyType') !== '0') return ''
  const r = num(h, 'root')
  if (r === undefined) return ''
  const b = num(h, 'base') ?? num(h, 'bass')
  const xml = harmonyXml(fromTpc(r), text(h, 'name') ?? '', b !== undefined ? fromTpc(b) : undefined, Math.round(offset))
  const d = kid(box, 'fretDiagram')
  if (!d) return xml
  const n = num(box, 'strings') ?? 6
  const first = (num(box, 'fretOffset') ?? 0) + 1
  const frets = Array<number>(n).fill(0)
  for (const s of kids(d, 'string')) {
    const k = Number(s.getAttribute('no'))
    if (text(s, 'marker') === 'cross') frets[k] = -1
    for (const q of kids(s, 'dot')) frets[k] = Math.max(frets[k], Number(q.getAttribute('fret')) + first - 1)
  }
  for (const q of kids(d, 'barre')) for (let k = Number(q.getAttribute('start') ?? 0); k <= (Number(q.getAttribute('end') ?? -1) + n) % n; k++) if (frets[k] >= 0) frets[k] = Math.max(frets[k], Number(q.textContent) + first - 1)
  const frame = `<frame><frame-strings>${n}</frame-strings><frame-frets>4</frame-frets>${frets.map((f, k) => (f < 0 ? '' : `<frame-note><string>${n - k}</string><fret>${f}</fret></frame-note>`)).join('')}</frame>`
  return offset ? xml.replace('<offset>', `${frame}<offset>`) : xml.replace('</harmony>', `${frame}</harmony>`)
}
