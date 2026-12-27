/** Does some work, but stops waiting for it as soon as the user cancels. */
export function unlessCancelled<T>(signal: AbortSignal, work: () => Promise<T>): Promise<T> {
  return new Promise((ok, no) => {
    signal.throwIfAborted()
    signal.addEventListener('abort', () => no(signal.reason), { once: true })
    work().then(ok, no)
  })
}
