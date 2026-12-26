/**
 * Standard Music Font Layout: MuseScore, Dorico and others keep these character codes in their PDFs, so that a symbol
 * says itself what it is. '' stands for symbols that are known and not needed.
 */
const S: Record<number, string> = {
  0xe044: 'dot', 0xe047: 'segno', 0xe048: 'coda',
  0xe050: 'gclef', 0xe052: 'gclef8', 0xe05c: 'cclef', 0xe062: 'fclef', 0xe064: 'fclef8', 0xe069: 'perc', 0xe06a: 'perc', 0xe06d: 'tab', 0xe07a: 'gclef', 0xe07b: 'cclef', 0xe07c: 'fclef',
  0xe08a: 'common', 0xe08b: 'cut',
  0xe0a2: 'whole', 0xe0a3: 'half', 0xe0a4: 'black', 0xe0a7: 'x', 0xe0a8: 'x', 0xe0a9: 'x', 0xe0b3: 'x',
  0xe0d9: 'half', 0xe0db: 'black', 0xe0dd: 'half',
  0xe1e7: 'dot',
  0xe240: 'flag8u', 0xe241: 'flag8d', 0xe242: 'flag16u', 0xe243: 'flag16d', 0xe244: 'flag32u', 0xe245: 'flag32d', 0xe246: 'flag64u', 0xe247: 'flag64d',
  0xe260: 'flat', 0xe261: 'natural', 0xe262: 'sharp', 0xe263: 'dsharp', 0xe264: 'dflat',
  0xe4a0: 'accent', 0xe4a1: 'accent', 0xe4a2: 'staccato', 0xe4a3: 'staccato', 0xe4a4: 'tenuto', 0xe4a5: 'tenuto', 0xe4a6: 'staccato', 0xe4a7: 'staccato', 0xe4a8: 'staccato', 0xe4a9: 'staccato', 0xe4ac: 'marcato', 0xe4ad: 'marcato',
  0xe4c0: 'fermata', 0xe4c1: 'fermatad', 0xe4c4: 'fermata', 0xe4c5: 'fermatad', 0xe4c6: 'fermata', 0xe4c7: 'fermatad',
  0xe4e2: 'rest1', 0xe4e3: 'rest1', 0xe4e4: 'rest2', 0xe4e5: 'rest4', 0xe4e6: 'rest8', 0xe4e7: 'rest16', 0xe4e8: 'rest32', 0xe4e9: 'rest64', 0xe4f4: 'rest1', 0xe4f5: 'rest2',
  0xe510: 'ottava', 0xe511: 'ottava', 0xe512: 'ottavab', 0xe513: 'ottavab', 0xe51c: 'ottavab',
  0xe520: 'p', 0xe521: 'm', 0xe522: 'f', 0xe524: 's', 0xe525: 'z', 0xe52a: 'ppp', 0xe52b: 'pp', 0xe52c: 'mp', 0xe52d: 'mf', 0xe52f: 'ff', 0xe530: 'fff',
}
for (let i = 0; i < 10; i++) {
  S[0xe080 + i] = `d${i}`
  S[0xe880 + i] = `d${i}`
}
/** Ranges whose symbols are ornaments, playing signs, note values in text and the like */
const NEEDLESS: [number, number][] = [
  [0xe003, 0xe004],
  [0xe1d0, 0xe1ef],
  [0xe210, 0xe22f],
  [0xe4b0, 0xe4bf],
  [0xe4ce, 0xe4d6],
  [0xe560, 0xe5af],
  [0xe610, 0xe6ff],
  [0xeca0, 0xecbf],
  [0xed10, 0xed2f],
]
const FONTS = /^(mscore|musejazz|bravura|leland|petaluma|gootville|gonville|leipzig|sebastian|finale(ash|broadway|jazz|maestro|legacy)?|november2?|golden ?age)(text)?([-_ ].*)?$/i

/** The class of a symbol by its code; undefined when only its shape can tell. */
export function smuflClass(font: string, unicode: string): string | undefined {
  const u = unicode.codePointAt(0) ?? 0
  if (u < 0xe000 || u > 0xf3ff || !FONTS.test(font.replace(/^[A-Z]{6}\+/, ''))) return
  return S[u] ?? (NEEDLESS.some(([a, b]) => u >= a && u <= b) ? '' : undefined)
}
