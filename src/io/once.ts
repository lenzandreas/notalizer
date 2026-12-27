/** Loads something the first time it is needed; after a failure the next call tries again. */
export function once<A extends unknown[], T>(load: (...a: A) => Promise<T>): (...a: A) => Promise<T> {
  let got: Promise<T> | undefined
  return (...a) =>
    (got ??= load(...a).catch((e) => {
      got = undefined
      throw e
    }))
}
