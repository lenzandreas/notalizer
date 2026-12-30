/** MusicXML → score. The importers for MuseScore, Guitar Pro, MEI and ABC come through here too. */
import { renewed, type Older } from '../model/older'
import { qualityByXml, qualityOf, QUALITIES } from '../model/chords'
import { evTicks, exactDur, meterTicks, splitTicks, tempoUnit } from '../model/duration'
import { DRUMS, midiOf } from '../model/pitch'
import { DEFAULT_SETTINGS, fullRest, INSTRUMENTS, measureLen, measureOffset, meterAt, note, rest, uid } from '../model/score'
import { DYNAMICS, PPQ, type Artic, type ChordSym, type ClefName, type Dur, type Dynamic, type Ev, type Grace, type Jump, type MeasureInfo, type Note, type Part, type PartMeasure, type Play, type Score, type Slash, type Step, type Syllable, type Tuplet } from '../model/types'
import { putSlash } from '../model/slash'
import { neckOf, setTab, setTuning, TUNED } from '../model/tab'
import { AFTER_TYPE, BASE } from './names'
import { kid, kids, num, parseXml, path, text } from './xml'


function clefName(c: Element): ClefName {
  const sign = text(c, 'sign')
  const line = num(c, 'line')
  if (sign === 'percussion') return 'perc'
  if (sign === 'F') return 'F'
  if (sign === 'C') return line === 4 ? 'T' : 'C'
  return num(c, 'clef-octave-change') === -1 ? 'G8vb' : 'G'
}
const jumpFromText = (t: string): Jump | undefined => {
  const x = t.toLowerCase().replace(/[^a-z]/g, '')
  if (x === 'fine') return 'fine'
  if (x === 'tocoda') return 'toCoda'
  const base = x.startsWith('dc') || x.startsWith('dacapo') ? 'dc' : x.startsWith('ds') || x.startsWith('dalsegno') ? 'ds' : undefined
  if (!base) return
  return x.includes('coda') ? `${base}Coda` : x.includes('fine') ? `${base}Fine` : base
}

interface Raw {
  /** Start tick inside the measure */
  t: number
  d: number
  ev: Ev
}

export function fromMusicXml(src: string): Score {
  const doc = parseXml(src)
  const root = doc.documentElement
  if (root.localName === 'score-timewise') throw new Error('Time-wise MusicXML is not supported. Please export as "partwise" MusicXML.')
  if (root.localName !== 'score-partwise') throw new Error('This XML file is not a MusicXML score.')
  const ident = kid(root, 'identification')
  const creators = kids(ident, 'creator')
  const creator = (...types: string[]) => creators.find((c) => types.includes(c.getAttribute('type') ?? ''))?.textContent?.trim() ?? ''
  const own = new Map(kids(kid(ident, 'miscellaneous'), 'miscellaneous-field').map((f) => [f.getAttribute('name') ?? '', f.textContent ?? '']))
  // text on the page: the heading, and verses after the music, which other programs may not name but which have a number
  const texts = kids(root, 'credit').map((c) => ({ c, type: text(c, 'credit-type'), all: kids(c, 'credit-words').map((w) => w.textContent ?? '').join('') }))
  const verses = texts.filter(({ type, all }) => type === AFTER_TYPE || (!type && /^\s*\d{1,2}[.)]\s.*\n/.test(all)))
  const after = verses.map((x) => x.all).join('\n\n')
  const credits = kids(root, 'credit').filter((c) => !verses.some((x) => x.c === c)).map((c) => ({ type: text(c, 'credit-type'), words: kids(c, 'credit-words').map((w) => w.textContent ?? '').join(' ').trim(), size: Math.max(0, ...kids(c, 'credit-words').map((w) => Number(w.getAttribute('font-size')) || 0)) }))
  const s: Older = {
    title: path(root, 'work', 'work-title')?.textContent?.trim() || text(root, 'movement-title') || credits.find((c) => c.type === 'title')?.words || [...credits].sort((a, b) => b.size - a.size)[0]?.words || '',
    subtitle: own.get('notalizer-subtitle') ?? credits.find((c) => c.type === 'subtitle')?.words ?? '',
    composer: creator('composer', 'music') || (creators.length === 1 && !creators[0].getAttribute('type') ? creators[0].textContent!.trim() : '') || credits.find((c) => c.type === 'composer')?.words || '',
    lyricist: creator('lyricist', 'poet', 'words'),
    copyright: text(ident, 'rights') ?? '',
    ...(after.trim() && { after }),
    // files of earlier versions
    ...(own.get('notalizer-verses') && { verses: own.get('notalizer-verses')!.split(/\n{2,}/) }),
    ...(own.get('notalizer-words') && { words: own.get('notalizer-words')! }),
    settings: { ...DEFAULT_SETTINGS, ...(Number(own.get('notalizer-versesUnder')) > 0 && { verses: Number(own.get('notalizer-versesUnder')) }) },
    measures: [],
    parts: [],
  }
  for (const k of Object.keys(DEFAULT_SETTINGS) as (keyof typeof DEFAULT_SETTINGS)[]) {
    const v = own.get('notalizer-' + k)
    if (v === undefined) continue
    const d = DEFAULT_SETTINGS[k]
    Object.assign(s.settings, { [k]: typeof d === 'number' ? (Number.isFinite(+v) ? +v : d) : typeof d === 'boolean' ? v === 'true' : v })
  }

  const defs = new Map(kids(kid(root, 'part-list'), 'score-part').map((p) => [p.getAttribute('id') ?? '', p]))
  const xmlParts = kids(root, 'part')
  if (!xmlParts.length) throw new Error('The file contains no parts.')
  const count = Math.max(...xmlParts.map((p) => kids(p, 'measure').length))
  if (!count) throw new Error('The file contains no measures.')
  s.measures = Array.from({ length: count }, (): MeasureInfo => ({ id: uid('m') }))
  const lengths: number[] = Array(count).fill(0)
  const shortest: number[] = Array(count).fill(Infinity)
  // these programs write every bar in full, so one that falls short is meant to be short
  const careful = /MuseScore|Sibelius|Finale|Dorico/i.test(text(kid(kid(root, 'identification'), 'encoding'), 'software') ?? '')
  const raws: { part: Part; bars: Bar[] }[] = []

  for (const xp of xmlParts) {
    const def = defs.get(xp.getAttribute('id') ?? '')
    const mi = kid(def, 'midi-instrument')
    const drumMap = new Map(kids(def, 'midi-instrument').map((x) => [x.getAttribute('id') ?? '', (num(x, 'midi-unpitched') ?? 0) - 1]))
    const name = text(def, 'part-name') || 'Part'
    const program = num(mi, 'midi-program')
    const guess = INSTRUMENTS.find((i) => i.name.toLowerCase() === name.toLowerCase()) ?? INSTRUMENTS.find((i) => name.toLowerCase().includes(i.name.toLowerCase().split(' ')[0]))
    const part: Part = {
      id: uid('p'),
      name,
      abbr: text(def, 'part-abbreviation') || guess?.abbr || name.slice(0, 4) + '.',
      program: program !== undefined ? program - 1 : (guess?.program ?? 0),
      percussion: num(mi, 'midi-channel') === 10 || undefined,
      volume: Math.min(1, (num(mi, 'volume') ?? 80) / 100),
      pan: (num(mi, 'pan') ?? 0) / 90,
      transpose: { dia: 0, chrom: 0 },
      clefs: ['G'],
      spans: [],
      measures: [],
    }
    for (const node of def?.childNodes ?? []) if (node.nodeType === 7 && node.nodeName === 'notalizer' && /^(mute|solo)$/.test(node.nodeValue ?? '')) part[node.nodeValue as 'mute' | 'solo'] = true
    const bars: Bar[] = []
    let div = 1
    let tupId: Record<string, Tuplet | undefined> = {}
    const slurs = new Map<string, string>()
    let wedge: { kind: 'cresc' | 'dim'; start?: string } | undefined
    let lastEv: Ev | undefined
    let openVolta: number[] | undefined
    let nextClefs: (ClefName | null)[] = []
    const slashing: (Slash | undefined)[] = []
    // staves with tablature, and their open strings as far as they are given
    const tabs = new Map<number, number[]>()
    const strings = { own: 0, play: undefined as Play | undefined, spoken: false, capo: 0, hidden: new Set<number>() }

    kids(xp, 'measure').forEach((xm, m) => {
      const info = s.measures[m]
      const first = raws.length === 0
      const bar: Bar = { voices: new Map(), chords: [], clefs: nextClefs, slash: [], heads: [] }
      nextClefs = []
      bars.push(bar)
      let pos = 0
      let maxPos = 0
      let graces: Grace[] = []
      let pend: { dyn?: Dynamic; text?: string; beam?: 'break' | 'join'; before?: string[] } = {}
      let cur: Raw | undefined
      const tk = (d: number) => Math.round((d * PPQ) / div)
      for (const node of xm.childNodes) {
        if (node.nodeType === 7 && node.nodeName === 'notalizer') {
          const [, line, before] = /^before-(\d+) (".*")$/.exec(node.nodeValue ?? '') ?? []
          if (before) {
            pend.before ??= []
            pend.before[Number(line) - 1] = JSON.parse(before) as string
            continue
          }
          const b = /beam-(break|join)/.exec(node.nodeValue ?? '')
          if (b) pend.beam = b[1] as 'break'
          const check = /check-(rhythm|later)/.exec(node.nodeValue ?? '')
          if (check) info.check = check[1] as 'later'
          strings.spoken = /spoken/.test(node.nodeValue ?? '')
          strings.own = Number(/string-(\d)/.exec(node.nodeValue ?? '')?.[1] ?? 0)
          const how = /play-(hammer|slide|[123])/.exec(node.nodeValue ?? '')?.[1]
          strings.play = how && /\d/.test(how) ? (Number(how) as Play) : (how as Play | undefined)
          continue
        }
        if (node.nodeType !== 1) continue
        const e = node as Element
        /** From quarters to the beats of the meter */
        const beatTempo = (q: number) => Math.round(q / tempoUnit(info.meter ?? meterAt(s, m)))
        switch (e.localName) {
          case 'attributes': {
            div = num(e, 'divisions') ?? div
            const tr = kid(e, 'transpose')
            if (tr && m === 0) {
              const oct = num(tr, 'octave-change') ?? 0
              part.transpose = { dia: (num(tr, 'diatonic') ?? Math.round(((num(tr, 'chromatic') ?? 0) * 7) / 12)) + 7 * oct, chrom: (num(tr, 'chromatic') ?? 0) + 12 * oct }
            }
            const staves = num(e, 'staves')
            if (staves) while (part.clefs.length < staves) part.clefs.push('F')
            for (const c of kids(e, 'clef')) {
              const i = Number(c.getAttribute('number') ?? 1) - 1
              if (text(c, 'sign') === 'TAB' && m === 0) tabs.set(i, [])
              const cn = clefName(c)
              if (cn === 'perc') part.percussion = true
              if (m === 0 && pos === 0) part.clefs[i] = cn
              else if (pos === 0) bar.clefs[i] = cn
              // within or at the end of a bar: it counts from the next bar on
              else nextClefs[i] = cn
            }
            for (const d of kids(e, 'staff-details')) {
              const i = Number(d.getAttribute('number') ?? 1) - 1
              if (m === 0 && d.getAttribute('print-object') === 'no') strings.hidden.add(i)
              if (!tabs.has(i)) continue
              const open = kids(d, 'staff-tuning').map((q) => midiOf({ step: (text(q, 'tuning-step') ?? 'E') as Step, alter: num(q, 'tuning-alter') ?? 0, octave: num(q, 'tuning-octave') ?? 0 }))
              const lines = num(d, 'staff-lines')
              if (m === 0) tabs.set(i, open.length ? open : (lines && Object.values(TUNED).flat().find(([, o]) => o.length === lines)?.[1]) || [])
              strings.capo ||= num(d, 'capo') ?? 0
            }
            for (const st of kids(e, 'measure-style')) {
              const sl = kid(st, 'slash')
              const no = Number(st.getAttribute('number'))
              if (sl) for (const i of no ? [no - 1] : part.clefs.keys()) slashing[i] = sl.getAttribute('type') === 'stop' ? undefined : sl.getAttribute('use-stems') === 'yes' ? 'rhythm' : 'beats'
            }
            if (first) {
              const k = kid(e, 'key')
              const f = num(k, 'fifths')
              if (f !== undefined) {
                let cf = f - (part.transpose.chrom % 12 ? modShift(part.transpose.chrom) : 0)
                while (cf < -7) cf += 12
                while (cf > 7) cf -= 12
                info.key = { fifths: cf, ...(text(k, 'mode') === 'minor' && { minor: true }) }
              }
              const t = kid(e, 'time')
              if (t && num(t, 'beats') === undefined && text(t, 'beats')) info.meter = { beats: text(t, 'beats')!.split('+').reduce((a, b) => a + (+b || 0), 0), unit: num(t, 'beat-type') ?? 4 }
              else if (t && num(t, 'beats')) info.meter = { beats: num(t, 'beats')!, unit: num(t, 'beat-type') ?? 4 }
            }
            break
          }
          case 'backup':
            pos = Math.max(0, pos - tk(num(e, 'duration') ?? 0))
            break
          case 'forward':
            pos += tk(num(e, 'duration') ?? 0)
            maxPos = Math.max(maxPos, pos)
            break
          case 'print':
            if (first && m > 0) info.break = e.getAttribute('new-page') === 'yes' ? 'page' : e.getAttribute('new-system') === 'yes' && own.size ? 'system' : undefined
            if (!info.break) delete info.break
            break
          case 'barline':
            if (first) {
              barline(e, info)
              const type = kid(e, 'ending')?.getAttribute('type')
              if (type === 'start') openVolta = info.volta
              else if (type) {
                if (openVolta) info.volta = openVolta
                openVolta = undefined
              }
            }
            break
          case 'sound':
            if (first && Number(e.getAttribute('tempo'))) info.tempo ??= beatTempo(Number(e.getAttribute('tempo')))
            break
          case 'direction': {
            const snd = kid(e, 'sound')
            for (const dt of kids(e, 'direction-type')) {
              const met = kid(dt, 'metronome')
              if (met && first && pos === 0 && num(met, 'per-minute')) {
                const unit = (PPQ * 4) / (BASE[text(met, 'beat-unit') ?? 'quarter'] ?? 4)
                const q = (num(met, 'per-minute')! * unit * (kid(met, 'beat-unit-dot') ? 1.5 : 1)) / PPQ
                info.tempo = beatTempo(q)
              }
              const reh = text(dt, 'rehearsal')
              if (reh && first) info.section = reh
              if (first && kid(dt, 'segno')) info.jump = 'segno'
              if (first && kid(dt, 'coda')) info.jump = 'coda'
              const dyn = kids(kid(dt, 'dynamics'))[0]?.localName
              pend.dyn = DYNAMICS.find((d) => d === dyn) ?? pend.dyn
              const words = kids(dt, 'words').map((w) => w.textContent ?? '').join(' ').trim()
              if (words) {
                const j = jumpFromText(words)
                if (j) {
                  if (first) info.jump = j
                } else pend.text = pend.text ? pend.text + ' ' + words : words
              }
              const wd = kid(dt, 'wedge')
              if (wd) {
                const t = wd.getAttribute('type')
                if (t !== 'stop') wedge = { kind: t === 'crescendo' ? 'cresc' : 'dim' }
                else if (wedge?.start && lastEv) {
                  part.spans.push({ id: uid('s'), kind: wedge.kind, start: wedge.start, end: lastEv.id })
                  wedge = undefined
                }
              }
            }
            if (first && snd && Number(snd.getAttribute('tempo')) && !info.tempo && pos === 0) {
              info.tempo = beatTempo(Number(snd.getAttribute('tempo')))
            }
            break
          }
          case 'harmony': {
            const c = harmony(e)
            if (c) bar.chords.push({ ...c, id: uid('c'), tick: pos + tk(num(e, 'offset') ?? 0) })
            break
          }
          case 'note': {
            const xr = kid(e, 'rest')
            const n = xr ? undefined : readNote(e, !!part.percussion, drumMap)
            // our own files mark the strings that were chosen by hand
            const string = own.size ? strings.own : (num(path(e, 'notations', 'technical'), 'string') ?? 0)
            const play = own.size ? strings.play : playOf(kid(e, 'notations'))
            strings.own = 0
            strings.play = undefined
            if (n && string) n.string = string
            if (n && play) n.play = play
            if (n && !part.percussion && (strings.spoken || /^(x|cross|circle-x)$/.test(text(e, 'notehead') ?? ''))) n.spoken = true
            strings.spoken = false
            const isChord = !!kid(e, 'chord')
            const g = kid(e, 'grace')
            const type = text(e, 'type')
            const staff = (num(e, 'staff') ?? 1) - 1
            if (g) {
              if (!n) break
              if (isChord && graces.length) graces[graces.length - 1].notes.push(n)
              else graces.push({ id: uid('g'), notes: [n], base: BASE[type ?? ''] ?? 8, slash: g.getAttribute('slash') === 'yes' })
              break
            }
            if (kid(e, 'cue')) break
            if (n) {
              const h = (bar.heads[staff] ??= { notes: 0, slashes: 0, stems: 0 })
              h.notes++
              if (text(e, 'notehead') === 'slash') h.slashes++
              if (text(e, 'stem') !== 'none') h.stems++
            }
            const ties = [...kids(e, 'tie'), ...kids(kid(e, 'notations'), 'tied')].some((t) => t.getAttribute('type') === 'start')
            if (n && ties) n.tie = true
            const nt = kid(e, 'notations')
            if (isChord && cur && n) {
              cur.ev.notes.push(n)
              cur.ev.notes.sort((a, b) => midiOf(a) - midiOf(b))
              articulate(nt, cur.ev)
              break
            }
            const d = tk(num(e, 'duration') ?? 0)
            const vkey = `${staff}:${text(e, 'voice') ?? '1'}`
            const tm = kid(e, 'time-modification')
            let dur: Dur | undefined = type && BASE[type] ? { base: BASE[type], dots: kids(e, 'dot').length } : undefined
            let tuplet: Tuplet | undefined
            if (tm) {
              const an = num(tm, 'actual-notes') ?? 3
              const nn = num(tm, 'normal-notes') ?? 2
              const marks = kids(nt, 'tuplet')
              const open = tupId[vkey]
              tuplet = open && open.num === an && open.den === nn && !marks.some((x) => x.getAttribute('type') === 'start') ? open : { id: uid('t'), num: an, den: nn }
              tupId[vkey] = marks.some((x) => x.getAttribute('type') === 'stop') ? undefined : tuplet
            } else tupId[vkey] = undefined
            dur ??= exactDur(tuplet ? (d * tuplet.num) / tuplet.den : d)
            const ev: Ev = { id: uid(), dur: dur ?? { base: 4, dots: 0 }, notes: n ? [n] : [], ...(tuplet && { tuplet }) }
            if (xr && (xr.getAttribute('measure') === 'yes' || (!type && !tuplet && pos === 0))) ev.full = true
            articulate(nt, ev)
            if (graces.length) ev.graces = graces
            graces = []
            if (pend.dyn) ev.dyn = pend.dyn
            if (pend.text) ev.text = pend.text
            if (pend.beam) ev.beam = pend.beam
            const before = pend.before ?? []
            pend = {}
            for (const ly of kids(e, 'lyric')) {
              const t = kids(ly, 'text').map((x) => x.textContent ?? '').join(' ')
              if (!t) continue
              const verse = Math.max(0, (parseInt(ly.getAttribute('number') ?? '1', 10) || 1) - 1)
              ev.lyrics ??= []
              while (ev.lyrics.length < verse) ev.lyrics.push(null)
              ev.lyrics[verse] = { text: t, syl: (text(ly, 'syllabic') as Syllable['syl']) ?? 'single' }
            }
            before.forEach((x, v) => {
              ev.lyrics ??= []
              while (ev.lyrics.length <= v) ev.lyrics.push(null)
              ev.lyrics[v] = { text: '', syl: 'single', ...ev.lyrics[v], before: x }
            })
            for (const sl of kids(nt, 'slur')) {
              const k = sl.getAttribute('number') ?? '1'
              if (sl.getAttribute('type') === 'start') slurs.set(k, ev.id)
              else if (sl.getAttribute('type') === 'stop' && slurs.has(k)) {
                part.spans.push({ id: uid('s'), kind: 'slur', start: slurs.get(k)!, end: ev.id })
                slurs.delete(k)
              }
            }
            if (wedge && !wedge.start) wedge.start = ev.id
            cur = { t: pos, d, ev }
            lastEv = ev
            const hide = e.getAttribute('print-object') === 'no' && !n
            if (!hide) {
              if (!bar.voices.has(vkey)) bar.voices.set(vkey, [])
              bar.voices.get(vkey)!.push(cur)
            }
            pos += d
            maxPos = Math.max(maxPos, pos)
            break
          }
        }
      }
      bar.slash = [...slashing]
      if (openVolta) info.volta = openVolta
      lengths[m] = Math.max(lengths[m], maxPos)
      shortest[m] = Math.min(shortest[m], maxPos)
      tupId = {}
    })
    const raised = tablature(part, bars, tabs, strings.hidden, !own.size && !strings.capo)
    const capo = strings.capo || raised
    if (capo && !own.size) s.settings.capo = capo
    raws.push({ part, bars })
  }

  // measure lengths: incomplete first/last bars become pickups, overfull bars keep all music
  s.measures[0].meter ??= { beats: 4, unit: 4 }
  s.measures[0].key ??= { fifths: 0 }
  s.measures[0].tempo ??= 100
  s.measures.forEach((info, m) => {
    const nominal = meterTicks(meterAt(s, m))
    if (lengths[m] && lengths[m] !== nominal && (lengths[m] > nominal || m === 0 || m === count - 1 || (careful && shortest[m] === lengths[m]) || kids(xmlParts[0], 'measure')[m]?.getAttribute('implicit') === 'yes')) info.length = lengths[m]
  })

  for (const { part, bars } of raws) {
    s.parts.push(part)
    for (let m = 0; m < count; m++) {
      const bar = bars[m]
      const len = measureLen(s, m)
      const pm: PartMeasure = { staves: part.clefs.map(() => [[]]), chords: (bar?.chords ?? []).filter((c) => c.tick >= 0 && c.tick < len).sort((a, b) => a.tick - b.tick).filter((c, i, all) => i === 0 || c.tick !== all[i - 1].tick) }
      if (bar?.clefs.some(Boolean)) pm.clefs = part.clefs.map((_, i) => bar.clefs[i] ?? null)
      part.clefs.forEach((_, i) => {
        // other programs may only write the heads
        const h = bar?.heads[i]
        putSlash(pm, i, bar?.slash[i] ?? (h && h.slashes === h.notes ? (h.stems ? 'rhythm' : 'beats') : undefined))
      })
      const perStaff = part.clefs.map(() => [] as Raw[][])
      for (const [key, list] of [...(bar?.voices ?? [])].sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true }))) perStaff[Math.min(part.clefs.length - 1, +key.split(':')[0])]?.push(list)
      perStaff.forEach((lists, st) => {
        // the voice with the most music comes first when none starts the bar
        const full = lists.map((l) => complete(l, len, measureOffset(s, m), meterAt(s, m))).filter((v) => v.length)
        while (full.length > 1 && full.at(-1)!.every((e) => !e.notes.length)) full.pop()
        pm.staves[st] = full.length ? full.slice(0, 4) : [[fullRest()]]
      })
      part.measures.push(pm)
    }
    const ids = new Set(part.measures.flatMap((pm) => pm.staves.flat(2).map((e) => e.id)))
    part.spans = part.spans.filter((x) => ids.has(x.start) && ids.has(x.end) && x.start !== x.end)
  }
  return renewed(s)
}
interface Bar {
  /** By staff and voice */
  voices: Map<string, Raw[]>
  chords: ChordSym[]
  clefs: (ClefName | null)[]
  slash: (Slash | undefined)[]
  heads: Heads[]
}
/** Hammer-ons, slides and bends as other programs write them */
function playOf(nt: Element | undefined): Play | undefined {
  const starts = (e: Element | undefined, ...names: string[]) => names.some((n) => kids(e, n).some((x) => x.getAttribute('type') === 'start'))
  if (starts(kid(nt, 'technical'), 'hammer-on', 'pull-off')) return 'hammer'
  if (starts(nt, 'slide', 'glissando')) return 'slide'
  const by = Math.max(0, ...kids(kid(nt, 'technical'), 'bend').map((b) => num(b, 'bend-alter') ?? 0))
  return by > 0 ? (Math.max(1, Math.min(3, Math.round(by))) as Play) : undefined
}
/** A staff with tablature repeats what the staff above says. Without one, its notes get an ordinary staff that is not shown. */
function tablature(part: Part, bars: Bar[], tabs: Map<number, number[]>, hidden: Set<number>, raised: boolean) {
  if (!tabs.size || part.percussion) return 0
  const staves = [...part.clefs.keys()]
  const { kind, open, capo } = neckOf([...tabs.values()].find((o) => o.length) ?? [], raised)
  const keep = staves.filter((i) => !tabs.has(i))
  const only = keep.every((i) => hidden.has(i))
  const all = bars.map((b) => [...b.voices].map(([key, list]) => ({ staff: +key.split(':')[0], notes: list.flatMap((r) => [...(r.ev.graces ?? []).flatMap((g) => g.notes), ...r.ev.notes]) })))
  if (!keep.length) {
    keep.push(0)
    part.clefs[0] = kind === 'bass' ? 'F' : kind === 'ukulele' || part.transpose.chrom ? 'G' : 'G8vb'
    // an x on a string is a muted note
    for (const list of all) for (const v of list) for (const n of v.notes) delete n.spoken
  } else
    for (const list of all) {
      // the strings stand in the tablature; the same note names come in the same order
      const queue = new Map<string, Note[]>()
      const key = (n: Note) => (midiOf(n) % 12) + (n.spoken ? 'x' : '')
      for (const v of list) if (tabs.has(v.staff)) for (const n of v.notes) queue.set(key(n), [...(queue.get(key(n)) ?? []), n])
      for (const v of list)
        if (!tabs.has(v.staff))
          for (const n of v.notes) {
            const twin = queue.get(key(n))?.shift()
            // an x on a string is a muted note, not a spoken one
            if (twin) delete n.spoken
            n.string ??= twin?.string
            n.play ??= twin?.play
          }
    }
  for (const list of all) for (const v of list) for (const n of v.notes) {
    if (!n.string) delete n.string
    if (!n.play) delete n.play
  }
  part.clefs = keep.map((i) => part.clefs[i])
  for (const b of bars) {
    b.voices = new Map([...b.voices].flatMap(([key, list]) => (keep.includes(+key.split(':')[0]) ? [[key.replace(/^\d+/, (i) => String(keep.indexOf(+i))), list]] : [])))
    b.clefs = keep.map((i) => (tabs.has(i) ? null : (b.clefs[i] ?? null)))
    b.slash = keep.map((i) => b.slash[i])
    b.heads = keep.map((i) => b.heads[i])
  }
  if (keep.length === 1) {
    setTab(part, kind, only)
    setTuning(part, open)
  }
  return capo
}
const modShift = (chrom: number) => {
  let f = (((-chrom * 7) % 12) + 12) % 12
  if (f > 6) f -= 12
  return f
}

/** Counts for a staff in a bar */
interface Heads {
  notes: number
  slashes: number
  stems: number
}
/** Makes a voice fill its measure exactly. */
function complete(list: Raw[], len: number, off: number, meter: { beats: number; unit: number }): Ev[] {
  const out: Ev[] = []
  let p = 0
  if (list.length === 1 && list[0].ev.full) return [list[0].ev]
  const gap = (a: number, b: number) => splitTicks(off + a, b - a, meter, { rest: true }).forEach((d) => out.push(rest(d)))
  for (const r of [...list].sort((a, b) => a.t - b.t)) {
    if (r.t > p) {
      gap(p, r.t)
      p = r.t
    } else if (r.t < p) continue
    if (r.ev.full) {
      gap(p, Math.min(len, p + r.d))
      p = Math.min(len, p + r.d)
      continue
    }
    const nominal = evTicks(r.ev, len)
    if (Math.abs(nominal - r.d) > 1 && !r.ev.tuplet) {
      // the written type disagrees with the duration: trust the duration
      const ds = splitTicks(off + p, Math.min(r.d, len - p), meter)
      ds.forEach((d, i) => out.push({ ...r.ev, id: i ? uid() : r.ev.id, dur: d, notes: r.ev.notes.map((n) => ({ ...n, id: i ? uid('n') : n.id, ...(i < ds.length - 1 && { tie: true }) })), ...(i && { lyrics: undefined }) }))
      p = Math.min(len, p + r.d)
      continue
    }
    if (p + nominal > len) break
    out.push(r.ev)
    p += nominal
  }
  // incomplete tuplets leave odd remainders
  const sum = () => out.reduce((a, e) => a + evTicks(e, len), 0)
  if (sum() < len) gap(sum(), len)
  if (sum() !== len) {
    for (const e of out) delete e.tuplet
    while (out.length && sum() > len) out.pop()
    if (sum() < len) gap(sum(), len)
  }
  return sum() === len ? out : [fullRest()]
}

function readNote(e: Element, perc: boolean, drumMap: Map<string, number>): Note | undefined {
  const p = kid(e, 'pitch')
  if (p) return note({ step: (text(p, 'step') ?? 'C') as Step, alter: Math.round(num(p, 'alter') ?? 0), octave: num(p, 'octave') ?? 4 })
  const u = kid(e, 'unpitched')
  if (!u) return
  const id = kid(e, 'instrument')?.getAttribute('id') ?? ''
  const d = perc ? DRUMS.find((x) => x.midi === drumMap.get(id)) : undefined
  if (d) return note({ step: d.step, octave: d.octave, alter: 0 })
  return note({ step: (text(u, 'display-step') ?? 'C') as Step, alter: 0, octave: num(u, 'display-octave') ?? 5 })
}
function articulate(nt: Element | undefined, ev: Ev) {
  const set = new Set<Artic>(ev.artics)
  const a = kid(nt, 'articulations')
  if (kid(a, 'staccato') || kid(a, 'staccatissimo') || kid(a, 'detached-legato') || kid(a, 'spiccato')) set.add('stacc')
  if (kid(a, 'tenuto') || kid(a, 'detached-legato')) set.add('ten')
  if (kid(a, 'accent')) set.add('acc')
  if (kid(a, 'strong-accent')) set.add('marc')
  if (kid(nt, 'fermata')) set.add('fermata')
  if (set.size) ev.artics = [...set]
}
function harmony(e: Element): Omit<ChordSym, 'id' | 'tick'> | undefined {
  const at = (n: string) => {
    const x = kid(e, n)
    const step = text(x, n + '-step')
    return step ? { step: step as Step, alter: Math.round(num(x, n + '-alter') ?? 0) } : undefined
  }
  const root = at('root')
  const k = kid(e, 'kind')
  const xml = text(k) ?? 'major'
  if (!root || xml === 'none') return
  const shown = k?.getAttribute('text') ?? undefined
  let kind = shown !== undefined ? qualityOf(shown)?.kind : undefined
  const base = qualityByXml(xml)
  if (kind === undefined || (shown === '' && xml !== 'major')) {
    // rebuild the suffix from kind + degrees
    let q = base?.kind ?? ''
    const degrees = kids(e, 'degree').map((d) => ({ v: num(d, 'degree-value') ?? 0, a: num(d, 'degree-alter') ?? 0, t: text(d, 'degree-type') }))
    if (degrees.length && base) {
      const SEMI: Record<number, number> = { 2: 2, 4: 5, 5: 7, 6: 9, 7: 10, 9: 2, 11: 5, 13: 9 }
      let tones = [...base.tones]
      for (const d of degrees) {
        const n = (((SEMI[d.v] ?? 0) + d.a) % 12 + 12) % 12
        if (d.t === 'subtract') tones = tones.filter((t) => t !== n)
        else if (d.t === 'alter') tones = tones.map((t) => (t === SEMI[d.v] ? n : t)).concat(tones.includes(SEMI[d.v]) ? [] : [n])
        else tones.push(n)
      }
      const key = [...new Set(tones)].sort((a, b) => a - b).join()
      q = QUALITIES.find((x) => [...x.tones].sort((a, b) => a - b).join() === key)?.kind ?? q
    }
    kind = q
  }
  const bass = at('bass')
  const out: Omit<ChordSym, 'id' | 'tick'> = { root, kind, ...(bass && { bass }) }
  const f = kid(e, 'frame')
  if (f && e.getAttribute('print-frame') !== 'yes') {
    const n = num(f, 'frame-strings') ?? 6
    const frets = Array<number>(n).fill(-1)
    for (const fn of kids(f, 'frame-note')) {
      const i = n - (num(fn, 'string') ?? 0)
      if (i >= 0 && i < n) frets[i] = num(fn, 'fret') ?? -1
    }
    out.voicing = { frets }
  }
  return out
}
function barline(e: Element, info: MeasureInfo) {
  const style = text(e, 'bar-style')
  const rep = kid(e, 'repeat')
  const end = kid(e, 'ending')
  if (end && end.getAttribute('type') === 'start') {
    const v = (end.getAttribute('number') ?? '1').split(/[,\s]+/).map((x) => parseInt(x, 10)).filter(Boolean)
    info.volta = v.length ? v : [1]
  } else if (end && !info.volta) info.volta = (end.getAttribute('number') ?? '1').split(/[,\s]+/).map((x) => parseInt(x, 10)).filter(Boolean)
  if (rep?.getAttribute('direction') === 'forward') info.repeatStart = true
  if (rep?.getAttribute('direction') === 'backward') info.repeatEnd = Number(rep.getAttribute('times')) || 2
  else if (e.getAttribute('location') !== 'left' && !rep) {
    if (style === 'light-heavy') info.barline = 'final'
    else if (style === 'light-light') info.barline = 'double'
  }
}
