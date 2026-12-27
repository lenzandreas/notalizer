// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { fromMuseScore } from '../src/io/musescore'
import { toMuseScore } from '../src/io/musescore-write'
import { toMei } from '../src/io/mei'
import { fromMusicXml } from '../src/io/musicxml-read'
import { toMusicXml } from '../src/io/musicxml-write'
import { slashBars } from '../src/model/blocks'
import { midiOf } from '../src/model/pitch'
import { note, validate } from '../src/model/score'
import { diagramStrings, FRETTED, guessKind, keepShapes, neckOf, placesOf, setString, setTab, setTuning, stringNames, tabOf, TUNED, setPlay, landings, tuningText } from '../src/model/tab'
import { tinyScore } from '../src/model/tiny'
import { buildTimeline } from '../src/model/timeline'
import { fromMidi, toMidi } from '../src/io/midi'
import type { Ev, Fretted, Play, Score } from '../src/model/types'
import { dump, richScore } from './helpers'

const song = (kind: Fretted | undefined, ...voices: string[]) => {
  const s = tinyScore({ title: 'T', voices })
  setTab(s.parts[0], kind)
  return s
}
const events = (s: Score): Ev[] => s.parts[0].measures.flatMap((pm) => pm.staves[0][0])
/** string:fret of every note, "." for one without a number */
const frets = (s: Score) => {
  const t = tabOf(s, 0)!
  return events(s).flatMap((e) => e.notes.map((n) => (t.held.has(n.id) || !t.frets.has(n.id) ? '.' : `${t.frets.get(n.id)!.string}:${t.frets.get(n.id)!.fret}`))).join(' ')
}
const all = (e: Element | Document, n: string) => [...e.getElementsByTagName(n)]
const parse = (x: string) => new DOMParser().parseFromString(x, 'text/xml')

describe('tablature', () => {
  it('stays in the lowest position', () => {
    const v = 'C4:4 D4:4 E4:4 F4:4 | G4:4 A4:4 B4:4 C5:4'
    expect(frets(song('guitar', v))).toBe('5:3 4:0 4:2 4:3 3:0 3:2 2:0 2:1')
    expect(frets(song('ukulele', v))).toBe('3:0 3:2 2:0 2:1 2:3 1:0 1:2 1:3')
    expect(frets(song('bass', v))).toBe('3:3 2:0 2:2 2:3 1:0 1:2 1:4 1:5')
  })
  it('sounds as written, apart from octaves', () => {
    for (const kind of ['guitar', 'bass', 'ukulele'] as const) {
      const s = song(kind, 'D4+G4+B4:2 A4:4 r:4 | F4:2 E5+G4:2')
      s.settings.capo = 2
      const t = tabOf(s, 0)!
      expect(t.outside.size).toBe(0)
      for (const e of events(s)) {
        for (const n of e.notes) expect(t.open[t.open.length - t.frets.get(n.id)!.string] + t.frets.get(n.id)!.fret).toBe(midiOf(n) + t.shift)
        expect(new Set(e.notes.map((n) => t.frets.get(n.id)!.string)).size).toBe(e.notes.length)
      }
      expect(Math.abs(t.shift) % 12).toBe(0)
    }
  })
  it('counts from the capo, which a bass does not have', () => {
    const s = song('guitar', 'A4:1')
    s.settings.capo = 2
    expect(frets(s)).toBe('3:0')
    const b = song('bass', 'G4:1')
    b.settings.capo = 2
    expect(frets(b)).toBe('1:0')
  })
  it('keeps the octave of a guitar clef and leaves out what cannot be reached', () => {
    const s = song('guitar', 'E2:1 | C2:1 | E4:4 E4:4 E4:4 E4:4 | E4:4 E4:4 E4:4 E4:4')
    s.parts[0].clefs = ['G8vb']
    expect(frets(s)).toBe('6:0 .' + ' 1:0'.repeat(8))
    expect(tabOf(s, 0)!.outside.size).toBe(1)
  })
  it('does not repeat tied notes and notes two voices share', () => {
    const s = song('guitar', 'G4:1~ | G4:2 A4:2')
    s.parts[0].measures[1].staves[0][1] = [{ id: 'x', dur: { base: 1, dots: 0 }, notes: [note({ step: 'G', alter: 0, octave: 4 })] }]
    expect(frets(s)).toBe('3:0 . 3:2')
    const mei = parse(toMei(s))
    expect(all(mei, 'tabGrp')).toHaveLength(2 + 1)
  })
  it('plays a note on the chosen string and lets the others make way', () => {
    const s = song('guitar', 'G4:4 B4:4 D5:4 B4:4 | C4+E4+G4:1')
    const [, b, , , c] = events(s)
    setString(s, 0, b.notes[0].id, 3)
    expect(frets(s).split(' ')[1]).toBe('3:4')
    const t = tabOf(s, 0)!
    const [low, mid] = c.notes
    expect(t.frets.get(low.id)!.string).toBe(5)
    setString(s, 0, mid.id, 5)
    const u = tabOf(s, 0)!
    expect([low, mid].map((n) => u.frets.get(n.id)!.string)).toEqual([6, 5])
    // taking the string of a note that was put there gives that note back to the program
    setString(s, 0, low.id, 5)
    expect(mid.string).toBeUndefined()
    setString(s, 0, low.id, undefined)
    setString(s, 0, b.notes[0].id, undefined)
    expect(events(s).some((e) => e.notes.some((n) => 'string' in n))).toBe(false)
    expect(placesOf(s, 0, tabOf(s, 0)!, b.notes[0])).toEqual([{ string: 2, fret: 0 }, { string: 3, fret: 4 }, { string: 4, fret: 9 }, { string: 5, fret: 14 }, { string: 6, fret: 19 }])
  })
  it('chooses the string of a held note at its start', () => {
    const s = song('guitar', 'B4:1~ | B4:1')
    setString(s, 0, events(s)[1].notes[0].id, 3)
    expect(events(s).map((e) => e.notes[0].string)).toEqual([3, undefined])
    expect(tabOf(s, 0)!.frets.get(events(s)[1].notes[0].id)).toEqual({ string: 3, fret: 4 })
  })
  it('is empty under slashes, and for drums and piano', () => {
    const s = song('guitar', 'G4:1 | A4:1')
    slashBars(s, { from: 0, to: 0, top: 0, bottom: 0 }, 'beats')
    expect(frets(s)).toBe('. 3:2')
    s.parts[0].percussion = true
    expect(tabOf(s, 0)).toBeUndefined()
    expect(all(parse(toMei(s)), 'staffDef')).toHaveLength(1)
  })
  it('forgets chosen strings on another instrument', () => {
    const s = song('guitar', 'B4:1')
    setString(s, 0, events(s)[0].notes[0].id, 3)
    setTab(s.parts[0], undefined)
    setTab(s.parts[0], 'guitar')
    expect(frets(s)).toBe('3:4')
    setTab(s.parts[0], 'ukulele')
    expect(events(s)[0].notes[0].string).toBeUndefined()
  })
  it('knows the instruments by their strings', () => {
    expect(neckOf([42, 47, 52, 57, 61, 66], true)).toEqual({ kind: 'guitar', open: FRETTED.guitar.open, capo: 2 })
    expect(neckOf([42, 47, 52, 57, 61, 66])).toMatchObject({ kind: 'guitar', capo: 0 })
    expect(neckOf([40, 47, 52, 57, 61, 66], true)).toMatchObject({ kind: 'guitar', open: [38, 45, 50, 55, 59, 64], capo: 2 })
    expect(neckOf([]).kind).toBe('guitar')
    // every known tuning, and every string of it tuned otherwise, belongs to its instrument
    for (const [kind, list] of Object.entries(TUNED))
      for (const [name, open] of list) {
        expect([name, neckOf(open).kind]).toEqual([name, kind])
        for (const by of [-7, 7]) open.forEach((_, i) => expect(neckOf(open.map((o, k) => (k === i ? o + by : o))).kind).toBe(kind))
      }
  })
  it('follows the tuning', () => {
    // D2 below the low E string
    const low = 'D2:4 E2:4 G2:4 A2:4'
    const s = song('guitar', low)
    s.parts[0].clefs = ['G8vb']
    expect(tabOf(s, 0)!.outside.size + Math.abs(tabOf(s, 0)!.shift)).toBeGreaterThan(0)
    setTuning(s.parts[0], [38, 45, 50, 55, 59, 64])
    expect(frets(s)).toBe('6:0 6:2 6:5 5:0')
    expect(tuningText(s.parts[0])).toBe('Drop D: D A D G B E')
    const c = song('guitar', 'E2:1')
    c.parts[0].clefs = ['G8vb']
    c.settings.capo = 2
    setTuning(c.parts[0], [38, 45, 50, 55, 59, 64])
    expect(frets(c)).toBe('6:0')
    setTuning(s.parts[0], FRETTED.guitar.open)
    expect('tuning' in s.parts[0]).toBe(false)
    expect(tuningText(s.parts[0])).toBeUndefined()

    const b = tinyScore({ title: '', instruments: ['Bass Guitar'], voices: ['C2:4 E2:4 G2:4 C3:4'] })
    setTab(b.parts[0], 'bass')
    setTuning(b.parts[0], [23, 28, 33, 38, 43])
    expect(tabOf(b, 0)!.outside.size).toBe(0)
    expect(frets(b)).toBe('5:1 4:0 4:3 3:3')
  })
  it('stands alone with rests, words and stems', () => {
    const s = song('guitar', 'G4:4 r:4 D5:2~ | D5:2 C5:2')
    events(s)[0].lyrics = [{ text: 'Oh', syl: 'single' }]
    setTab(s.parts[0], 'guitar', true)
    const doc = parse(toMei(s))
    expect(all(doc, 'staffDef')).toHaveLength(1)
    expect([all(doc, 'tabDurSym'), all(doc, 'rest'), all(doc, 'syl'), all(doc, 'note')].map((l) => l.length)).toEqual([4, 1, 1, 3])
    setTab(s.parts[0], undefined)
    expect('tabOnly' in s.parts[0]).toBe(false)
  })
  it('names strings with flats when they are tuned down', () => {
    expect(TUNED.guitar.map(([n, o]) => `${n} ${stringNames(o).join('')}`)).toEqual(['Standard EADGBE', 'Drop D DADGBE', 'Half step down E♭A♭D♭G♭B♭E♭', 'Whole step down DGCFAD', 'Drop C CGCFAD', 'DADGAD DADGAD', 'Open D DADF♯AD', 'Open G DGDGBD', '7 strings BEADGBE'])
  })
  it('tunes the chord diagrams along', () => {
    const s = song('guitar', 'B4:1')
    const p = s.parts[0]
    const chord = (id: string, frets: number[]) => ({ id, tick: 0, root: { step: 'G' as const, alter: 0 }, kind: '', voicing: { frets } })
    p.measures[0].chords = [chord('a', [3, 2, 0, 0, 0, 3]), chord('b', [-1, -1, 0, 0, 0, 3])]
    keepShapes(s, () => setTuning(p, [38, 45, 50, 55, 59, 64]))
    expect(diagramStrings(s)[0]).toBe(38)
    // the first shape uses the string that is tuned down
    expect(p.measures[0].chords.map((c) => !!c.voicing)).toEqual([false, true])
    setTab(p, undefined)
    expect(diagramStrings(s)).toBe(FRETTED.guitar.open)
  })
  it('keeps the tuning while the tablature is off, but not on another instrument', () => {
    const s = song('guitar', 'B4:1')
    const p = s.parts[0]
    setTuning(p, [38, 45, 50, 55, 59, 64])
    setTab(p, undefined)
    setTab(p, guessKind(s, p))
    expect(p).toMatchObject({ tab: 'guitar', tuning: [38, 45, 50, 55, 59, 64] })
    setTab(p, undefined)
    setTab(p, 'bass')
    expect(p.tuning).toBeUndefined()
  })
})

describe('tablature in files', () => {
  const rich = () => {
    const s = richScore()
    setTab(s.parts[0], 'guitar')
    slashBars(s, { from: 8, to: 9, top: 0, bottom: 0 }, 'rhythm')
    return s
  }
  it('comes back from MusicXML with the chosen strings only', () => {
    const s = rich()
    const before = tabOf(s, 0)!
    const ids = [...before.frets.keys()].filter((i) => !before.held.has(i))
    setString(s, 0, ids[3], 4)
    setString(s, 0, 'gx', 5)
    const back = fromMusicXml(toMusicXml(s))
    expect(validate(back)).toEqual([])
    expect(dump(back)).toBe(dump(s))
    expect(back.parts.map((p) => p.tab)).toEqual(['guitar', undefined, undefined, undefined, undefined])
    const strings = (x: Score) => events(x).flatMap((e) => e.notes.map((n) => n.string ?? 0)).join('')
    expect(strings(back)).toBe(strings(s))
    expect(strings(back)).toContain('4')
    expect(frets(back)).toBe(frets(s))
  })
  it('is a second staff for other programs', () => {
    const s = song('guitar', 'C4:4 E4:4 r:2 | G4+B4+D5:1~ | G4+B4+D5:1')
    s.settings.capo = 2
    const x = parse(toMusicXml(s))
    expect(all(x, 'staves')[0].textContent).toBe('2')
    expect(all(x, 'sign').map((e) => e.textContent)).toEqual(['G', 'TAB'])
    expect(all(x, 'tuning-step').map((e) => e.textContent).join('')).toBe('EADGBE')
    expect(all(x, 'capo')[0].textContent).toBe('2')
    const second = all(x, 'note').filter((n) => all(n, 'staff')[0]?.textContent === '2')
    expect(second.filter((n) => all(n, 'fret').length)).toHaveLength(8)
    // without our own marks the strings of the file are kept
    const foreign = toMusicXml(s).replace(/<miscellaneous>.*?<\/miscellaneous>/s, '')
    const back = fromMusicXml(foreign)
    expect(back.parts[0]).toMatchObject({ clefs: ['G'], tab: 'guitar' })
    expect(back.settings.capo).toBe(2)
    expect(frets(back)).toBe(frets(s))
    expect(events(back)[0].notes[0].string).toBeDefined()
  })
  it('is read when it stands alone', () => {
    const n = (step: string, octave: number, string: number, fret: number) => `<note><pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>2</duration><voice>1</voice><type>half</type><notations><technical><string>${string}</string><fret>${fret}</fret></technical></notations></note>`
    const file = (tuning: string) => `<score-partwise><part-list><score-part id="P1"><part-name>Guitar</part-name></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>TAB</sign><line>5</line></clef>${tuning}</attributes>${n('E', 4, 2, 5)}${n('G', 3, 3, 0)}</measure></part></score-partwise>`
    const s = fromMusicXml(file(''))
    expect(s.parts[0]).toMatchObject({ clefs: ['G8vb'], tab: 'guitar' })
    expect(frets(s)).toBe('2:5 3:0')
    // the same strings sound otherwise in open G
    const d = fromMusicXml(file(`<staff-details><staff-lines>6</staff-lines>${['D2', 'A2', 'D3', 'G3', 'B3', 'D4'].map((t, i) => `<staff-tuning line="${i + 1}"><tuning-step>${t[0]}</tuning-step><tuning-octave>${t[1]}</tuning-octave></staff-tuning>`).join('')}</staff-details>`))
    expect(d.parts[0]).toMatchObject({ tab: 'guitar', tuning: [38, 45, 50, 55, 59, 62] })
    expect(events(d)[0].notes[0].string).toBe(2)
    // without tuning the number of lines tells the instrument
    expect(fromMusicXml(file('<staff-details><staff-lines>5</staff-lines></staff-details>')).parts[0]).toMatchObject({ tab: 'bass', tuning: [23, 28, 33, 38, 43] })
  })
  it('comes back from MuseScore files', () => {
    const s = rich()
    const x = toMuseScore(s)
    const back = fromMuseScore(x)
    expect(validate(back)).toEqual([])
    expect(back.parts.map((p) => [p.name, p.clefs.length, p.tab])).toEqual(s.parts.map((p) => [p.name, p.clefs.length, p.tab]))
    expect(back.settings.capo).toBe(2)
    expect(frets(back)).toBe(frets(s))
    // the notes are heard once
    const doc = parse(x)
    const second = all(doc, 'Staff').filter((e) => e.getAttribute('id') === '2')[1]
    expect(all(second, 'Note').every((n) => all(n, 'play')[0]?.textContent === '0')).toBe(true)
  })
  it('comes back when it stands alone', () => {
    const s = song('guitar', 'G4:4 { A4:8 B4:8 C5:8 } D5:4 r:4 | D5:2~ D5:4 C5:4 | E4:4 G4:4 B4:2')
    const p = s.parts[0]
    setTab(p, 'guitar', true)
    setTuning(p, [38, 45, 50, 55, 59, 64])
    events(s)[0].lyrics = [{ text: 'Oh', syl: 'single' }]
    events(s)[1].text = 'dolce'
    p.measures[1].chords = [{ id: 'ch', tick: 0, root: { step: 'D', alter: 0 }, kind: '' }]
    const xml = toMusicXml(s)
    expect(all(parse(xml), 'staff-details').map((e) => e.getAttribute('print-object'))).toEqual(['no', null])
    // MuseScore gets one staff with everything on it
    const ms = toMuseScore(s)
    expect(all(parse(ms), 'StaffType').map((e) => e.getAttribute('group'))).toEqual(['tablature'])
    for (const back of [fromMusicXml(xml), fromMusicXml(xml.replace(/<miscellaneous>.*?<\/miscellaneous>/s, '')), fromMuseScore(ms)]) {
      expect(validate(back)).toEqual([])
      expect(back.parts[0]).toMatchObject({ tab: 'guitar', tabOnly: true, tuning: p.tuning })
      expect(frets(back)).toBe(frets(s))
      expect(events(back).map((e) => [e.dur, e.lyrics?.[0]?.text, e.text])).toEqual(events(s).map((e) => [e.dur, e.lyrics?.[0]?.text, e.text]))
      expect(back.parts[0].measures[1].chords).toHaveLength(1)
    }
  })
  it('keep any tuning', () => {
    for (const [kind, list] of Object.entries(TUNED))
      for (const open of [...list.map(([, o]) => o), list[0][1].map((o, i) => o - i)]) {
        const s = song(kind as Fretted, 'G4:4 A4:4 B4:4 C5:4')
        setTuning(s.parts[0], open)
        s.settings.capo = 1
        setString(s, 0, events(s)[1].notes[0].id, 2)
        const plain = toMusicXml(s).replace(/<miscellaneous>.*?<\/miscellaneous>/s, '')
        for (const back of [fromMusicXml(toMusicXml(s)), fromMusicXml(plain), fromMuseScore(toMuseScore(s))]) {
          expect(back.parts[0].tab).toBe(kind)
          expect(frets(back)).toBe(frets(s))
          // the line about the tuning is not a text of the melody
          expect(events(back).some((e) => e.text)).toBe(false)
        }
        expect(fromMusicXml(toMusicXml(s)).parts[0].tuning).toEqual(s.parts[0].tuning)
        expect(fromMusicXml(plain).parts[0].tuning).toEqual(s.parts[0].tuning)
      }
  })
})

describe('playing signs', () => {
  const signed = (v: string, plays: Record<number, Play>, only = false) => {
    const s = song('guitar', v)
    if (only) setTab(s.parts[0], 'guitar', true)
    for (const [i, p] of Object.entries(plays)) setPlay(s, 0, events(s)[+i].notes[0].id, p)
    return s
  }
  const kinds = (s: Score) => tabOf(s, 0)!.signs.map((x) => x.kind).join(' ')
  const V = 'E4:4 F4:4 E4:4 G4:4 | A4:4 r:4 B4:2~ | B4:2 C5:4 A4:4 | G4:4 r:4 C4:4 D4:4'
  const P: Record<number, Play> = { 0: 'hammer', 1: 'hammer', 3: 'slide', 6: 'slide', 8: 2, 9: 1, 10: 3 }

  it('lead to the next note on the same string', () => {
    const s = signed(V, P)
    expect(kinds(s)).toBe('H P S S 2 1 3')
    const t = tabOf(s, 0)!
    for (const x of t.signs) if (x.to) expect(t.frets.get(x.to)!.string).toBe(t.frets.get(x.id)!.string)
    // a tie is passed over, a rest is not
    const e = events(s)
    expect(landings(s, 0).get(e[6].notes[0].id)).toBe(e[8].notes[0])
    setPlay(s, 0, e[4].notes[0].id, 'hammer')
    expect(kinds(s)).toBe('H P S S 2 1 3')
  })
  it('make both notes share a string, unless one was chosen by hand', () => {
    const v = 'D4:4 E4:4 F4:4 r:4'
    expect(frets(song('guitar', v))).toBe('4:0 4:2 4:3')
    const w = 'A4:4 B4:4 r:2'
    expect(frets(song('guitar', w))).toBe('3:2 2:0')
    const s = signed(w, { 0: 'hammer' })
    expect(frets(s)).toBe('3:2 3:4')
    expect(kinds(s)).toBe('H')
    setString(s, 0, events(s)[0].notes[0].id, 3)
    setString(s, 0, events(s)[1].notes[0].id, 2)
    expect(kinds(s)).toBe('')
  })
  it('belong to the start of a tied note and go when taken away', () => {
    const s = signed('G4:2~ G4:2 | A4:1', {})
    setPlay(s, 0, events(s)[1].notes[0].id, 2)
    expect(events(s).map((e) => e.notes[0].play)).toEqual([2, undefined, undefined])
    setPlay(s, 0, events(s)[0].notes[0].id, undefined)
    expect('play' in events(s)[0].notes[0]).toBe(false)
  })
  it('are heard', () => {
    const plain = buildTimeline(song('guitar', V))
    expect(plain.wheel).toEqual([])
    const s = signed('G4:4 A4:4 C5:4 D5:4', { 0: 'slide', 1: 'hammer', 2: 3 })
    const tl = buildTimeline(s)
    expect(tl.notes.map((n) => n.midi)).toEqual([67, 69, 72, 74])
    // the note after a hammer-on is not plucked
    expect(tl.notes[2].vel).toBeLessThan(tl.notes[3].vel)
    const at = (t: number) => tl.wheel.findLast((w) => w.t <= t + 1e-6)?.by ?? 0
    expect(at(tl.notes[1].t - 0.01)).toBeCloseTo(2)
    expect(at(tl.notes[1].t)).toBe(0)
    expect(at(tl.notes[2].t + 0.4)).toBeCloseTo(3)
    expect(at(tl.notes[3].t)).toBe(0)
    // other notes of the part would bend along
    expect(buildTimeline(signed('G4+B4:2 A4:2', { 0: 2 })).wheel).toEqual([])
    // no signs without tablature
    setTab(s.parts[0], undefined)
    expect(buildTimeline(s).wheel).toEqual([])
    setTab(s.parts[0], 'guitar')
    expect(fromMidi(toMidi(s)).parts[0].measures[0].staves[0][0].map((e) => midiOf(e.notes[0]))).toEqual([67, 69, 72, 74])
  })
  it('come back from files', () => {
    for (const only of [false, true]) {
      const s = signed(V, P, only)
      s.parts[0].spans = [{ id: 'sl', kind: 'slur', start: events(s)[8].id, end: events(s)[10].id }]
      const xml = toMusicXml(s)
      const doc = parse(xml)
      expect(all(doc, 'hammer-on').map((e) => e.getAttribute('type'))).toEqual(['start', 'stop'])
      expect(all(doc, 'pull-off').map((e) => e.getAttribute('type'))).toEqual(['start', 'stop'])
      expect(all(doc, 'slide')).toHaveLength(4)
      expect(all(doc, 'bend-alter').map((e) => e.textContent)).toEqual(['2', '1', '3'])
      for (const back of [fromMusicXml(xml), fromMusicXml(xml.replace(/<miscellaneous>.*?<\/miscellaneous>/s, '')), fromMuseScore(toMuseScore(s))]) {
        expect(validate(back)).toEqual([])
        expect(kinds(back)).toBe(kinds(s))
        expect(frets(back)).toBe(frets(s))
        expect(events(back).map((e) => e.notes[0]?.play)).toEqual(events(s).map((e) => e.notes[0]?.play))
        expect(back.parts[0].spans).toHaveLength(1)
      }
    }
  })
})
