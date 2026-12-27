/** How the score is shown; kept for the next visit. */
import { keep, set } from './state'

export function setZoom(z: number) {
  const zoom = Math.min(3, Math.max(0.4, z))
  set({ zoom })
  keep('zoom', String(zoom))
}
export function setFlow(flow: boolean) {
  set({ flow })
  keep('flow', flow)
}
export function setDark(dark: boolean) {
  set({ dark })
  keep('dark', dark)
}
export function setCompare(compare: boolean) {
  set({ compare })
  keep('compare', compare)
}
export function setBeside(beside: boolean) {
  set({ beside })
  keep('beside', beside)
}
