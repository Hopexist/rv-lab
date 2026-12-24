/** Seeded xorshift32. The only source of randomness allowed in the simulator. */
export class Rng {
  private state: number

  constructor(seed: number) {
    // Spreads nearby seeds apart, and avoids 0, where xorshift would stay forever.
    this.state = Math.imul(seed ^ 0x5bd1e995, 0x9e3779b1) || 1
  }

  /** Next int32. */
  next(): number {
    let x = this.state
    x ^= x << 13
    x ^= x >>> 17
    x ^= x << 5
    return (this.state = x)
  }

  /** Integer from 0 to n - 1. */
  below(n: number): number {
    return (this.next() >>> 0) % n
  }
}
