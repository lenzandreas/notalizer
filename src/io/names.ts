/** How several file formats name and write the same things. */
import type { Base, ClefName, Jump } from '../model/types'

/** The kind of a MusicXML credit that has the text after the music */
export const AFTER_TYPE = 'lyrics'
/** Note values in MusicXML, MuseScore and our importers */
export const TYPE: Record<Base, string> = { 1: 'whole', 2: 'half', 4: 'quarter', 8: 'eighth', 16: '16th', 32: '32nd', 64: '64th' }
export const BASE = Object.fromEntries(Object.entries(TYPE).map(([base, name]) => [name, Number(base)])) as Record<string, Base>
/** Clefs in MusicXML */
export const CLEF: Record<ClefName, string> = {
  G: '<sign>G</sign><line>2</line>',
  F: '<sign>F</sign><line>4</line>',
  C: '<sign>C</sign><line>3</line>',
  T: '<sign>C</sign><line>4</line>',
  G8vb: '<sign>G</sign><line>2</line><clef-octave-change>-1</clef-octave-change>',
  perc: '<sign>percussion</sign>',
}
export const JUMP_TEXT: Record<Jump, string> = {
  segno: 'Segno', coda: 'Coda', toCoda: 'To Coda', fine: 'Fine', dc: 'D.C.', ds: 'D.S.',
  dcFine: 'D.C. al Fine', dsFine: 'D.S. al Fine', dcCoda: 'D.C. al Coda', dsCoda: 'D.S. al Coda',
}
