/** Small helpers for numbers. */
export const median = (a: number[]) => {
  const s = [...a].sort((x, y) => x - y)
  return s.length ? s[s.length >> 1] : 0
}
export const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a)
