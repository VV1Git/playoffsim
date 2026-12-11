// Small, fast, seedable RNG (mulberry32) with a normal sampler.

export interface Rng {
  /** uniform in [0, 1) */
  next(): number
  /** standard normal */
  normal(): number
  /** integer in [0, n) */
  int(n: number): number
}

export function mulberry32(seed: number): Rng {
  let a = seed >>> 0
  let spare = 0
  let hasSpare = false
  const next = () => {
    a = (a + 0x6d2b79f5) | 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return {
    next,
    int: (n) => Math.floor(next() * n),
    normal() {
      if (hasSpare) {
        hasSpare = false
        return spare
      }
      let u = 0, v = 0, s = 0
      do {
        u = next() * 2 - 1
        v = next() * 2 - 1
        s = u * u + v * v
      } while (s >= 1 || s === 0)
      const m = Math.sqrt((-2 * Math.log(s)) / s)
      spare = v * m
      hasSpare = true
      return u * m
    },
  }
}

/** Stable 32-bit hash of a string (FNV-1a), handy for deriving seeds. */
export function hashString(s: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}
