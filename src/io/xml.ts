export const parseXml = (text: string): Document => {
  const doc = new DOMParser().parseFromString(text.replace(/^\uFEFF/, ''), 'application/xml')
  if (doc.getElementsByTagName('parsererror').length) throw new Error('The file is not valid XML.')
  return doc
}
export const kids = (e: Element | null | undefined, name?: string): Element[] => (e ? [...e.children].filter((c) => !name || c.localName === name) : [])
export const kid = (e: Element | null | undefined, name: string): Element | undefined => kids(e, name)[0]
export const text = (e: Element | null | undefined, name?: string): string | undefined => (name ? kid(e, name) : e)?.textContent?.trim()
export const num = (e: Element | null | undefined, name?: string): number | undefined => {
  const t = text(e, name)
  const n = t === undefined || t === '' ? NaN : Number(t)
  return Number.isFinite(n) ? n : undefined
}
/** Descends through a path of child names. */
export const path = (e: Element | null | undefined, ...names: string[]) => names.reduce<Element | undefined>((x, n) => kid(x, n), e ?? undefined)
