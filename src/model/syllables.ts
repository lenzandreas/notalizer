/**
 * Splits words into sung syllables. Vowel groups decide how many there are, consonant clusters where they part.
 * Measured against the lyrics of real scores this is more accurate than the hyphenation patterns of typesetting programs,
 * which leave out breaks that look bad in print.
 */
export type Lang = 'en' | 'de' | 'fr' | 'es' | 'it' | 'la' | 'other'
export const LANGS: [Lang, string][] = [
  ['en', 'English'],
  ['de', 'German'],
  ['fr', 'French'],
  ['es', 'Spanish'],
  ['it', 'Italian'],
  ['la', 'Latin'],
  ['other', 'Other'],
]
const set = (s: string) => new Set(s.split(' '))
/** Vowels that sound as one */
const GROUPS: Record<Lang, Set<string>> = {
  en: set('ai au aw ay ea ee ei eu ew ey ie oa oe oi oo ou ow oy ue ui uy eau eou ieu iew aye eye oye you yea ya ye yo'),
  de: set('aa ai au ay ee ei eu ey ie oi oo ou äu oy'),
  fr: set('ai au aou eau eai ei eu eui ie ieu ia io iau oi oe oeu oeui oei ou oui oue ouai ui ue uei uie ay ey oy uy ya ye yeu yo yau iai oie aie uai ée iée iez ieue eue'),
  es: set('ai au ei eu oi ou ia ie io iu ua ue ui uo ay ey oy uy ya ye yo yu uay uey iai iei uai uei'),
  it: set('ai au ei eu oi ia ie io iu ua ue ui uo uoi iei iuo iai iao iau uai uie'),
  la: set('ae oe au ay'),
  other: set('ai au ay ei eu ey ie oi ou oy ui ia io iu ua ue uo ya ye yo yu aa ee oo'),
}
/** Consonants that a syllable can begin with together */
const ONSETS: Record<Lang, Set<string>> = {
  en: set('bl br ch cl cr dr dw fl fr gl gr ph pl pr qu sc sh sk sl sm sn sp st sw th tr tw wh shr thr str spr scr spl'),
  de: set('bl br ch ck cl cr dr fl fr gl gr kl kn kr pf ph pl pr qu sch schl schm schn schr schw sp spr spl st str th tr zw ß chr phr'),
  fr: set('bl br ch cl cr dr fl fr gl gr gn ph pl pr qu th tr vr chr phr'),
  es: set('bl br ch cl cr dr fl fr gl gr ll pl pr qu rr tr'),
  it: set('bl br ch cl cr dr fl fr gh gl gn gr pl pr qu sb sc sch scr sd sf sg sl sm sn sp spr sq st str sv tr vr'),
  la: set('bl br ch chr cl cr dr fl fr gl gr gn ph pl pr qu sc sp spr st str th tr'),
  other: set('bl br ch cl cr dr fl fr gl gr kl kr pl pr ph qu sh sk sp st sv th tr vl vr zh'),
}
/** English words whose spelling does not tell */
const ENGLISH = new Map(
  `ev-er ev-ery ev-ery-thing ev-ery-one ev-ery-where ev-ery-bod-y nev-er for-ev-er man-y an-y an-y-thing an-y-one bod-y heav-en heav-en-ly riv-er peo-ple sav-ior sav-iour be-lov-ed
  bless-ed na-ked wick-ed sa-cred wom-an wom-en cit-y pit-y nev-er-more ev-er-more ev-er-last-ing how-ev-er what-ev-er when-ev-er who-ev-er who-so-ev-er wher-ev-er fa-vor-ite dif-ferent
  Je-sus ho-san-na Ma-ri-a i-de-a a-re-a re-al re-al-ly cre-ate cre-at-ed cre-a-tion cre-a-tor cre-a-ture be-ing see-ing eve-ning some-one some-where here-in there-in there-of
  sci-ence qui-et qui-et-ly di-et po-et po-em po-et-ry cru-el du-el fu-el gi-ant li-on vi-o-let vi-o-lets vi-o-lin tri-al di-al de-ni-al be-yond can-yon lone-some whole-some hand-some awe-some
  sep-a-rate gen-er-al mem-o-ry his-to-ry vic-to-ry glo-ri-ous vic-to-ri-ous won-der-ful beau-ti-ful to-geth-er an-oth-er oth-er moth-er broth-er fa-ther wheth-er weath-er feath-er gath-er
  ru-in ru-ins flu-id su-i-cide in-tu-i-tion ge-nius on-ion un-ion mil-lion bil-lion com-pan-ion re-bel-lion o-pin-ion sol-dier hal-le-lu-jah al-le-lu-ia al-le-lu-ya mo-ment-a-ry
  busi-ness ev-i-dent choc-o-late cam-er-a di-a-mond di-a-monds o-a-sis cha-os stu-di-o ra-di-o pi-an-o ro-de-o vid-e-o Le-o Ro-me-o ne-on the-a-ter re-act the-o-ry muse-um
  rhythm prism al-oe rec-i-pe ca-fe a-pos-tro-phe ka-ra-o-ke fi-an-ce an-te-lope el-e-ment el-e-ments cel-e-brate de-light some-bod-y no-bod-y home-land grace-ful pave-ment base-ball
  love-ly love-lier love-li-est lone-li-ness for-give-ness more-o-ver o-ver-come with-out with-in her-e-tic id-i-ot pa-tri-ot char-i-ot cham-pi-on scor-pi-on me-di-um pre-mi-um`
    .split(/\s+/)
    .map((w) => [w.replaceAll('-', '').toLowerCase(), w.toLowerCase().split('-')]),
)
/** Parts of compounds after which or before which a silent e stays silent */
const AFTER_E = /^(ly|less|ness|ful|fully|fore|ments?|things?|times?|wards?|well|some|by|where|how|one|body|like|land|line|light|man|men|stead|side|self|selves|tale|bird|birds|boat|ground|house|work|town|yard|fire|shine|day|days|lace|wood|woods|cloth|ling|lings|friend|friends|room|port|horse|scape)$/

const plain = (c: string) => c.normalize('NFD').replace(/\p{M}/gu, '')
/** Lower case, accents only where they matter; as long as the word. */
function sound(word: string, lang: Lang): { low: string; apart: boolean[] } {
  let low = ''
  const apart: boolean[] = []
  for (const c of word.toLowerCase()) {
    const p = plain(c)
    // the dots of Noël and naïve, or an accent on a weak vowel (día), begin a syllable of their own
    apart.push(lang !== 'de' && (/[ëïÿ]/.test(c) || (lang === 'en' && /[èé]/.test(c)) || (/[íúìù]/.test(c) && (lang === 'es' || lang === 'it'))))
    low += lang === 'de' && /[äöü]/.test(c) ? c : c === 'æ' || c === 'œ' ? c : p.length === 1 ? p : c.length === 1 ? c : '?'
  }
  return { low, apart }
}
const VOWEL = /[aeiouyäöüæœøåıаеёиоуыэюяіїєαεηιουω]/

export function syllables(word: string, lang: Lang): string[] {
  // letters outside the basic plane or combining accents would shift the positions
  word = word.normalize('NFC')
  if (word.length < 2 || [...word].length !== word.length) return [word]
  const { low, apart } = sound(word, lang)
  const at = (i: number) => low[i] ?? ''
  const letters = low.replace(/[^\p{L}]/gu, '')
  if (lang === 'en') {
    const known = ENGLISH.get(low.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, ''))
    if (known) {
      const lead = /^[^\p{L}]*/u.exec(low)![0].length
      const out: string[] = []
      let p = 0
      known.forEach((k, i) => {
        const end = i === known.length - 1 ? word.length : p + k.length + (i ? 0 : lead)
        out.push(word.slice(p, end))
        p = end
      })
      return out
    }
  }
  const vowel = (i: number): boolean => {
    const c = at(i)
    if (!c || !VOWEL.test(c)) return false
    const next = VOWEL.test(at(i + 1))
    if (c === 'u' && at(i - 1) === 'q' && next) return false
    if (c === 'u' && at(i - 1) === 'g' && next && !apart[i + 1]) {
      if ((lang === 'it' || lang === 'es' || lang === 'fr' || lang === 'other') && /[eiy]/.test(at(i + 1)) && !apart[i]) return false
      if (lang === 'en' && !(at(i + 1) === 'e' && i + 2 === low.length && at(i - 2) !== 'n' && /[aeiou]r$/.test(low.slice(0, i - 1)))) return false
      if (lang === 'la' && at(i - 2) === 'n') return false
    }
    if (c === 'y' && next && (i === 0 || !/\p{L}/u.test(at(i - 1))) && lang !== 'de') return false
    // between vowels y, and in Latin i, is a consonant
    if (c === 'y' && next && i && VOWEL.test(at(i - 1)) && lang !== 'en' && lang !== 'de') return false
    if (lang === 'la' && c === 'i' && next && (i === 0 || (VOWEL.test(at(i - 1)) && !(at(i - 1) === 'u' && at(i - 2) === 'q')))) return false
    return true
  }
  // vowel groups as [from, to)
  let cores: [number, number][] = []
  for (let i = 0; i < low.length; ) {
    if (!vowel(i)) {
      i++
      continue
    }
    let j = i + 1
    for (let k = i + 2; k <= i + 4 && k <= low.length && vowel(k - 1) && !apart[k - 1] && !apart[i]; k++) if (GROUPS[lang].has(low.slice(i, k).replace(/œ/g, 'oe').replace(/æ/g, 'ae'))) j = k
    if (lang === 'fr' && /^œ[ui]/.test(low.slice(i))) j = Math.max(j, /^œui/.test(low.slice(i)) ? i + 3 : i + 2)
    // o'er, de'al: the apostrophe joins its vowels
    while (/['’]/.test(at(j)) && vowel(j + 1) && low.length > 2) {
      j += 2
      while (vowel(j) && GROUPS[lang].has(low.slice(j - 1, j + 1))) j++
    }
    // Micha-el, No-el; French pri-ère, cru-el
    if ((/^[ao]el$/.test(low.slice(i)) && j === i + 2) || (lang === 'fr' && j > i + 1 && /[bcdfgptv][rl]$/.test(low.slice(0, i)) && /^(i[aeo]|u[ea])/.test(low.slice(i)) && !/^ieu/.test(low.slice(i)))) {
      cores.push([i, i + 1])
      i++
      continue
    }
    cores.push([i, j])
    i = j
  }
  if (lang === 'en') cores = english(low, cores, apart)
  if (!cores.length || !letters) return [word]
  // did-n't, was-n't
  const not = lang === 'en' ? /[dsz]n['’]t[^\p{L}]*$/u.exec(low) : null
  if (not) cores.push([not.index + 2, not.index + 2])
  if (cores.length < 2) return [word]
  const cuts: number[] = []
  for (let k = 1; k < cores.length; k++) {
    const [a, b] = [cores[k - 1][1], cores[k][0]]
    const mid = low.slice(a, b)
    let from = mid.length
    if (mid.length) {
      const l = mid.length
      from = l - 1
      // l, r … take their partners along
      for (const n of [2, 3, 4]) if (n <= l && ONSETS[lang].has(mid.slice(l - n))) from = l - n
      // lit-tle, can-dle, twin-kle, but pick-le
      if (lang === 'en' && /[dktz]l$/.test(mid) && !/ckl$/.test(mid) && /^e[sd]?(\P{L}|$)/u.test(low.slice(b))) from = l - 2
      const mark = mid.search(/['’]/)
      if (mark >= 0 && mark >= from) from = mark + 1
    }
    cuts.push(not && k === cores.length - 1 ? not.index + 1 : a + from)
  }
  const out: string[] = []
  let p = 0
  for (const c of cuts) {
    out.push(word.slice(p, c))
    p = c
  }
  out.push(word.slice(p))
  return out
}
function english(low: string, cores: [number, number][], apart: boolean[]): [number, number][] {
  const out: [number, number][] = []
  for (const [a, b] of cores) {
    const g = low.slice(a, b)
    const after = low.slice(b)
    // go-ing, cry-ing, do-ing
    if (/^oi$/.test(g) && /^ng/.test(after)) out.push([a, a + 1], [a + 1, b])
    // in-flu-ence
    else if (g === 'ue' && /^n(ce|t)/.test(after)) out.push([a, a + 1], [a + 1, b])
    // tongue
    else if (g === 'ue' && /ng$/.test(low.slice(0, a)) && !/\p{L}/u.test(after.replace(/^[sd]/, '')) && out.length) continue
    // na-tion, gra-cious, spe-cial
    else if (out.length && /^[aeou]/.test(g) && out[out.length - 1][1] === a && low[a - 1] === 'i' && a - out[out.length - 1][0] === 1 && (/[tscx]i$/.test(low.slice(0, a)) || /gi$/.test(low.slice(0, a))) && /^(on|ou|a[ln]|e[nd])/.test(low.slice(a)) && out.length > 1) out[out.length - 1][1] = b
    else out.push([a, b])
  }
  const silent = (k: number) => {
    const [a, b] = out[k]
    if (k === 0 || b !== a + 1 || low[a] !== 'e' || apart[a]) return false
    const before = low.slice(0, a)
    const rest = low.slice(b).replace(/[^\p{L}]/gu, '')
    if (/[aeiouy]$/.test(before)) return false
    const le = /[^aeiouyrlw]l$/.test(before)
    if (rest === '') return !le
    if (rest === 's') return !le && !/(s|z|x|c|g|ch|sh)$/.test(before)
    if (rest === 'd') return !/[td]$/.test(before) && !/[^aeiouyr]r$/.test(before)
    return !le && (AFTER_E.test(rest) || /^['’](ll|re|ve)$/.test(low.slice(b))) && before.length > 1
  }
  return out.filter((_, k) => !silent(k))
}

/** Frequent words and tell-tale letters of each language */
const COMMON: [Lang, RegExp, RegExp][] = [
  ['en', /^(the|and|you|my|of|with|is|that|for|your|i'm|to|we|are|it|be|this|what|when|on|all|have|but|a|i|me|he|she|his|her|they|was|from|there|don't|oh|love|down|let|can|will|just|know|like|never|now|thy|thou|lord|out|up|how|who|or|by|our|as|at|if|so)$/, /^(wh|kn)|ght|[^s]th|^th|ing$|ow$|oo|n't$/],
  ['de', /^(und|der|die|das|ich|nicht|ist|ein|eine|einen|mein|meine|mit|du|wir|zu|den|dem|sich|auf|es|dich|mich|dir|mir|so|wie|im|am|vom|von|zum|er|sie|sind|war|noch|nur|wenn|wo|was|ihr|bei|aus|dein|alles|in|o|doch|an|nun|da|hat|kein|keine)$/, /[äöüß]|sch|cht|^ge|ck|ei[nst]|tz|z[ue]|^k/],
  ['fr', /^(le|les|des|et|je|est|une|dans|vous|qui|pas|tu|ne|pour|que|mon|ma|mes|moi|nous|sur|un|la|de|du|au|aux|en|il|elle|on|ce|se|sa|son|ses|ton|ta|tes|toi|sont|comme|tout|plus|a|à|où|si|mais)$/, /^(l|d|j|qu|n|s|c|m|t)'|[çœêâîûè]|eux$|oi|ez$|eau|ou[rs]/],
  ['es', /^(el|los|que|y|con|por|una|las|del|mi|es|yo|te|un|en|no|para|tu|la|de|se|su|lo|me|al|como|más|si|sin|qué|muy|a|cuando|está|soy|eres|hay|ya|o)$/, /[ñ¿¡]|[áíóú]|ción$|ll|os$|as$|ue[^il]/],
  ['it', /^(il|che|di|non|per|e|la|mio|mia|gli|del|della|un|una|sono|ti|mi|è|con|io|tu|più|nel|lo|le|se|si|da|al|ma|a|in|o|ho|hai|ha|come|quando|cuore|i)$/, /[ìò]|gli|zz|tt[aeio]|ss[aeio]|cch|cc[hi]|zion/],
  ['la', /^(et|in|est|qui|domine|dei|nobis|deus|te|cum|sanctus|ave|pater|filius|spiritus|nostra|nostri|ora|pro|agnus|gloria|kyrie|eleison|dominus|mater|sancta|sancte|non|ad|ex|sicut|noster|amen|alleluia|gratia)$/, /(us|um|ae|orum|arum|ibus|tis|que)$/],
]
/** The language a text seems to be in */
export function languageOf(text: string): Lang | undefined {
  const words = text.toLowerCase().normalize('NFC').replaceAll('’', "'").match(/[\p{L}']+/gu) ?? []
  const [best, next] = COMMON.map(([l, r, q]) => ({ l, n: words.reduce((a, w) => a + (r.test(w) ? 1 : q.test(w) ? 0.6 : 0), 0) })).sort((a, b) => b.n - a.n)
  if (best.n >= Math.max(0.6, words.length * 0.12) && best.n > next.n) return best.l
}
