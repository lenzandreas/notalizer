/** Opening and exporting files. Heavy modules load on demand. */
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate'
import type { Score } from '../model/types'
import type { Place } from '../omr/page'
import { engraveAsync, textToMei } from '../render/client'
import { abcWords, fromMei } from './foreign'
import { fromMuseScore } from './musescore'
import { toMscz } from './musescore-write'
import { fromMidi, toMidi } from './midi'
import { fromMusicXml } from './musicxml-read'
import { toMusicXml } from './musicxml-write'
import { toChordPro } from './text'
import { toMei } from './mei'

export const SCORE_TYPES = '.musicxml,.xml,.mxl,.mid,.midi,.kar,.mscz,.mscx,.gp,.gp3,.gp4,.gp5,.gpx,.mei,.abc,.krn,.pdf,.png,.jpg,.jpeg,.webp'
export const AUDIO_TYPES = 'audio/*,video/*,.mp3,.m4a,.wav,.ogg,.flac'
export const isAudio = (f: File) => (/^(audio|video)\//.test(f.type) && !/midi?$/.test(f.type) && !/\.midi?$/i.test(f.name)) || /\.(mp3|m4a|aac|wav|ogg|opus|flac|mp4|m4v|mov|mkv|webm)$/i.test(f.name)

export interface Opened {
  score: Score
  /** Shown to the user, e.g. how reliable a recognised PDF is */
  note?: string
  /** Where the bars stand in the file, by their ids, if it is a picture of the score */
  places?: Record<string, Place>
}
export async function openFile(f: File, progress: (x: number, text: string) => void, signal: AbortSignal): Promise<Opened> {
  const ext = f.name.split('.').pop()?.toLowerCase() ?? ''
  const data = new Uint8Array(await f.arrayBuffer())
  const text = () => {
    if (data[0] === 0xff && data[1] === 0xfe) return new TextDecoder('utf-16le').decode(data)
    if (data[0] === 0xfe && data[1] === 0xff) return new TextDecoder('utf-16be').decode(data)
    return new TextDecoder().decode(data)
  }
  const name = f.name.replace(/\.[^.]+$/, '')
  const titled = (o: Opened): Opened => {
    if (!o.score.title) o.score.title = name
    return o
  }
  // gp7 and later are archives, gp6 starts with BCF, older ones with their name
  if (/^(gp|gp[3-8x]|gpx)$/.test(ext) || /^(BCF[SZ]|.FICHIER GUITAR PRO)/.test(strFromU8(data.subarray(0, 20), true))) {
    const { fromGuitarPro } = await import('./guitarpro')
    return titled({ score: fromGuitarPro(data), note: 'Imported from Guitar Pro. Fingerings, hammer-ons, slides and bends are kept, other techniques are left out.' })
  }
  if (data[0] === 0x50 && data[1] === 0x4b) {
    const files = unzipSync(data, { filter: (x) => /\.(xml|musicxml|mscx)$/i.test(x.name) })
    const ms = Object.keys(files).find((k) => k.endsWith('.mscx') && !k.includes('/')) ?? Object.keys(files).find((k) => k.endsWith('.mscx'))
    if (ms) return titled({ score: fromMuseScore(strFromU8(files[ms])) })
    const root = files['META-INF/container.xml'] && /full-path="([^"]+)"/.exec(strFromU8(files['META-INF/container.xml']))?.[1]
    const xml = (root && files[root]) || files[Object.keys(files).find((k) => !k.startsWith('META-INF')) ?? '']
    if (!xml) throw new Error('This archive contains no score.')
    return titled({ score: fromMusicXml(strFromU8(xml)) })
  }
  if (strFromU8(data.subarray(0, 4)) === 'MThd' || ext === 'mid' || ext === 'midi') return titled({ score: fromMidi(data), note: 'Imported from MIDI. Note values were rounded to a readable grid.' })
  if (strFromU8(data.subarray(0, 1024)).includes('%PDF')) {
    const { readPdf } = await import('../omr/pdf')
    return titled(await readPdf(data, progress, signal))
  }
  if (/^(png|jpe?g|webp)$/.test(ext) || f.type.startsWith('image/')) {
    const { readImage } = await import('../omr/pdf')
    return titled(await readImage(f, progress, signal))
  }
  const t = text()
  if (t.includes('<museScore')) return titled({ score: fromMuseScore(t) })
  if (t.includes('<score-partwise') || t.includes('<score-timewise')) return titled({ score: fromMusicXml(t) })
  if (/<(mei|music)[\s>]/.test(t)) return titled({ score: fromMei(t) })
  if (/^X:\s*\d/m.test(t) || ext === 'abc' || ext === 'krn' || t.includes('**kern')) {
    const score = fromMei(await textToMei(t))
    const after = abcWords(t)
    return titled({ score: after ? { ...score, after } : score })
  }
  throw new Error(`Files of type ".${ext}" cannot be opened. Try MusicXML, MIDI, MuseScore, Guitar Pro, ABC or PDF.`)
}

const safe = (s: Score) => (s.title || 'Untitled').replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 80) || 'Untitled'
export function download(data: BlobPart, name: string, type: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([data], { type }))
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 30_000)
}

export type Format = 'pdf' | 'musicxml' | 'mxl' | 'mscz' | 'midi' | 'mp3' | 'wav' | 'svg' | 'png' | 'chordpro' | 'mei'
/** `group` is the heading they stand under in the export dialog */
export const FORMATS: { id: Format; group: 'Pages' | 'Notes' | 'Sound'; name: string; about: string; parts?: boolean }[] = [
  { id: 'pdf', group: 'Pages', name: 'PDF', about: 'To share or print later. Opens again here without loss.', parts: true },
  { id: 'png', group: 'Pages', name: 'PNG', about: 'One picture per page.', parts: true },
  { id: 'svg', group: 'Pages', name: 'SVG', about: 'Vector pictures for web and layout.', parts: true },
  { id: 'musicxml', group: 'Notes', name: 'MusicXML', about: 'The full score, for Sibelius, Finale, Dorico and others.' },
  { id: 'mxl', group: 'Notes', name: 'Compressed MusicXML', about: 'The same content in a smaller file.' },
  { id: 'mscz', group: 'Notes', name: 'MuseScore', about: 'Opens directly in MuseScore 3 and 4.' },
  { id: 'midi', group: 'Notes', name: 'MIDI', about: 'Notes for music software and keyboards.' },
  { id: 'chordpro', group: 'Notes', name: 'ChordPro', about: 'Lyrics with chords, for songbook apps.' },
  { id: 'mei', group: 'Notes', name: 'MEI', about: 'For music research tools.' },
  { id: 'mp3', group: 'Sound', name: 'MP3', about: 'A recording with your mixer settings.' },
  { id: 'wav', group: 'Sound', name: 'WAV', about: 'The recording in full quality.' },
]
const zipOr = (files: Record<string, Uint8Array>, base: string, type: string) => {
  const names = Object.keys(files)
  if (names.length === 1) download(files[names[0]] as BlobPart, names[0], type)
  else download(zipSync(files) as BlobPart, `${base}.zip`, 'application/zip')
}

export async function exportScore(s: Score, format: Format, o: { parts?: number[]; range?: [number, number] } = {}, progress: (x: number) => void = () => {}) {
  const base = safe(s) + (o.parts?.length === 1 && s.parts.length > 1 ? ` - ${s.parts[o.parts[0]].name}` : '')
  switch (format) {
    case 'musicxml':
      return download(toMusicXml(s), `${base}.musicxml`, 'application/vnd.recordare.musicxml+xml')
    case 'mxl': {
      const container = `<?xml version="1.0" encoding="UTF-8"?><container><rootfiles><rootfile full-path="score.musicxml" media-type="application/vnd.recordare.musicxml+xml"/></rootfiles></container>`
      return download(zipSync({ mimetype: [strToU8('application/vnd.recordare.musicxml'), { level: 0 }], 'META-INF/container.xml': strToU8(container), 'score.musicxml': strToU8(toMusicXml(s)) }) as BlobPart, `${base}.mxl`, 'application/vnd.recordare.musicxml')
    }
    case 'mscz':
      return download(toMscz(s) as BlobPart, `${base}.mscz`, 'application/x-musescore')
    case 'midi':
      return download(toMidi(s) as BlobPart, `${base}.mid`, 'audio/midi')
    case 'chordpro':
      return download(toChordPro(s), `${base}.cho`, 'text/plain')
    case 'mei':
      return download(toMei(s), `${base}.mei`, 'application/xml')
    case 'pdf': {
      const { toPdf } = await import('./pdf-write')
      return download((await toPdf(s, o.parts, progress)) as BlobPart, `${base}.pdf`, 'application/pdf')
    }
    case 'svg':
    case 'png': {
      const e = await engraveAsync(s, { parts: o.parts, forExport: true })
      const { embedFonts } = await import('./pdf-write')
      const files: Record<string, Uint8Array> = {}
      for (let i = 0; i < e.pages.length; i++) {
        const svg = await embedFonts(e.pages[i], e.width, e.height)
        const n = `${base}${e.pages.length > 1 ? ` ${i + 1}` : ''}.${format}`
        files[n] = format === 'svg' ? strToU8(svg) : await rasterise(svg, e.width, e.height)
        progress((i + 1) / e.pages.length)
      }
      return zipOr(files, base, format === 'svg' ? 'image/svg+xml' : 'image/png')
    }
    case 'mp3':
    case 'wav': {
      const { audioFile } = await import('../audio/export')
      return download((await audioFile(s, format, progress)) as BlobPart, `${base}.${format}`, format === 'mp3' ? 'audio/mpeg' : 'audio/wav')
    }
  }
}
async function rasterise(svg: string, w: number, h: number): Promise<Uint8Array> {
  const img = new Image()
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
  try {
    img.src = url
    await img.decode()
    const c = document.createElement('canvas')
    const k = 200 / 25.4
    c.width = Math.round(w * k)
    c.height = Math.round(h * k)
    const g = c.getContext('2d')!
    g.fillStyle = '#fff'
    g.fillRect(0, 0, c.width, c.height)
    g.drawImage(img, 0, 0, c.width, c.height)
    const b = await new Promise<Blob>((ok, no) => c.toBlob((x) => (x ? ok(x) : no(new Error('The picture could not be created.'))), 'image/png'))
    return new Uint8Array(await b.arrayBuffer())
  } finally {
    URL.revokeObjectURL(url)
  }
}
