/** Which score is open in which window: two of them would save over each other. */
const lock = (id: string) => 'notalizer-score-' + id
let leave = () => {}

export function occupy(id: string) {
  leave()
  const until = new Promise<void>((ok) => (leave = ok))
  void navigator.locks?.request(lock(id), { mode: 'shared' }, () => until).catch(() => {})
}
/** Whether another window has it open. The window that is just being loaded again may still be on the list itself. */
export async function openElsewhere(id: string): Promise<boolean> {
  const [now] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[]
  if (now?.type === 'reload' || !navigator.locks) return false
  return !!(await navigator.locks.query()).held?.some((l) => l.name === lock(id))
}
