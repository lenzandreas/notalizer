/** Pages cut into the pieces they consist of, so that the screen only draws anew what has changed. */
import type { Engraving } from './engrave'

export interface Sheet {
  /** Everything around the blocks */
  open: string
  close: string
  /** Sizes of the page, outer and inner */
  boxes: string[]
  /** Musical signs used on the page, by their code */
  signs: Record<string, string>
  /** Heading, lines of music, further verses, footer */
  blocks: string[]
}
export interface Drawing extends Omit<Engraving, 'pages'> {
  sheets: Sheet[]
}
/** Lines of music that take the place of those that are there */
export interface Patch {
  lines: { page: number; block: number; svg: string }[]
  signs: Record<string, string>
}

const SIGN = /<path id="(E[0-9A-F]{3,4})"[^>]*\/>/g
export const signsIn = (svg: string): Record<string, string> => Object.fromEntries([...(/<defs>([\s\S]*?)<\/defs>/.exec(svg)?.[1] ?? '').matchAll(SIGN)].map((m) => [m[1], m[0]]))

/** The elements directly below the margin of a page, from where to where */
export function blocksIn(svg: string): [number, number][] {
  const margin = svg.indexOf('class="page-margin"')
  const tag = /<g\b[^>]*?(\/?)>|<\/g>/g
  tag.lastIndex = svg.indexOf('>', margin) + 1
  const out: [number, number][] = []
  let [depth, from] = [0, 0]
  for (let m = tag.exec(svg); m; m = tag.exec(svg)) {
    if (m[0] === '</g>') {
      if (!depth) break
      if (!--depth) out.push([from, tag.lastIndex])
    } else {
      if (!depth) from = m.index
      if (!m[1]) depth++
      else if (!depth) out.push([from, tag.lastIndex])
    }
  }
  return out
}
export function cut(svg: string): Sheet {
  svg = svg.replace(/^<\?xml[^>]*>\s*/, '')
  const at = blocksIn(svg)
  const signs = signsIn(svg)
  const boxes: string[] = []
  const frame = (s: string) =>
    s.replace(/<defs>[\s\S]*?<\/defs>/, '<defs></defs>').replace(/ viewBox="([^"]*)"/g, (_all, b: string) => {
      boxes.push(b)
      return ` viewBox=""`
    })
  const first = at[0]?.[0] ?? svg.length
  const last = at[at.length - 1]?.[1] ?? svg.length
  return { open: frame(svg.slice(0, first)), close: svg.slice(last), boxes, signs, blocks: at.map(([a, b]) => svg.slice(a, b)) }
}
export function whole(s: Sheet): string {
  let i = 0
  return s.open.replace('<defs></defs>', () => `<defs>${Object.values(s.signs).join('')}</defs>`).replace(/ viewBox=""/g, () => ` viewBox="${s.boxes[i++]}"`) + s.blocks.join('') + s.close
}
export function patched(d: Drawing, p: Patch): Drawing {
  const sheets = [...d.sheets]
  for (const { page, block, svg } of p.lines) {
    const old = sheets[page]
    sheets[page] = { ...old, signs: { ...old.signs, ...p.signs }, blocks: old.blocks.map((b, i) => (i === block ? svg : b)) }
  }
  return { ...d, sheets }
}

/** Brings a page on the screen up to date. What is the same stays the same element. */
export function show(el: HTMLElement, now: Sheet, old: Sheet | undefined) {
  if (!old || old.open !== now.open || old.close !== now.close) return void (el.innerHTML = whole(now))
  if (old === now) return
  const outer = el.querySelector('svg')!
  now.boxes.forEach((b, i) => old.boxes[i] !== b && [outer, outer.querySelector('svg')!][i].setAttribute('viewBox', b))
  // signs that are not used any more do no harm
  const defs = outer.querySelector('defs')!
  const more = Object.keys(now.signs).filter((k) => !defs.querySelector(`[id="${k}"]`))
  for (const k of more) defs.append(element(now.signs[k]))
  const margin = outer.querySelector('.page-margin')!
  while (margin.children.length > now.blocks.length) margin.lastElementChild!.remove()
  now.blocks.forEach((b, i) => {
    const there = margin.children[i]
    if (!there) margin.append(element(b))
    else if (old.blocks[i] !== b) there.replaceWith(element(b))
  })
}
function element(svg: string): Element {
  const holder = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  holder.innerHTML = svg
  return holder.firstElementChild!
}
