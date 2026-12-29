/** The example songs. */
import { tinyScore } from './tiny'
import { PPQ, type Score } from './types'

/** Traditional songs in the public domain. */
export function amazingGrace(): Score {
  const s = tinyScore({
    title: 'Amazing Grace',
    composer: 'Traditional',
    meter: { beats: 3, unit: 4 },
    fifths: 1,
    tempo: 84,
    pickup: PPQ,
    voices: [
      `D4:4 | [G] G4:2 { B4:8 A4:8 G4:8 } | [G7] B4:2 A4:4 | [C] G4:2 E4:4 | [G] D4:2 D4:4 | [G] G4:2 { B4:8 A4:8 G4:8 } | [Em] B4:2 A4:4 | [D] D5:2.~ | [D7] D5:2 B4:4 |
       [G] D5:4. B4:8 { D5:8 B4:8 G4:8 } | [G7] B4:2 A4:4 | [C] G4:2 E4:4 | [G] D4:2 D4:4 | [Em] G4:2 { B4:8 A4:8 G4:8 } | [D] B4:2 A4:4 | [G] G4:2.~ | [G] G4:2`,
    ],
    lyrics: ['A-maz-ing _ _ grace! How sweet the sound, That saved a _ _ wretch like me! I once _ was _ _ lost, but now am found, Was blind, but _ _ now I see.'],
  })
  s.lyricist = 'John Newton'
  return s
}
