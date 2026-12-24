export const REPLACEMENTS = ['lru', 'plru', 'fifo', 'random'] as const
export type Replacement = (typeof REPLACEMENTS)[number]

export interface CacheConfig {
  /** Bytes. */
  size: number
  ways: number
  replacement: Replacement
}

export interface CacheHierarchyConfig {
  /** Line size in bytes, the same at every level. */
  line: number
  l1i: CacheConfig
  l1d: CacheConfig
  l2: CacheConfig
  /** Extra cycles for an access that reaches L2. */
  l2Latency: number
  /** Extra cycles on top of that when L2 misses. */
  memoryLatency: number
  /** `write-back` allocates on a store miss, `write-through` does not. Applies to L1D; L2 is always write-back. */
  writePolicy: 'write-back' | 'write-through'
  /** Seed for random replacement. */
  seed: number
}

/** In the order PLAN.md 3.1 lists them. `perfect` knows the future and is an upper bound, not a design. */
export const PREDICTORS = [
  'not-taken', 'btfn', 'one-bit', 'bimodal', 'local', 'gshare', 'tournament', 'perceptron', 'tage', 'perfect',
] as const
export type PredictorKind = (typeof PREDICTORS)[number]

export interface BtbConfig {
  entries: number
  ways: number
}

export interface MachineConfig {
  /** Extra fetch stages (F in the timing contract), 0 to 15. */
  frontEndDepth: number
  /** null means ideal caches: every access takes no extra time. */
  caches: CacheHierarchyConfig | null
  /** `bytes` is the storage budget of the direction predictor. */
  predictor: { kind: PredictorKind; bytes: number }
  /** null means there is none; `ideal` always knows the target. */
  btb: BtbConfig | 'ideal' | null
  /** Return address stack entries, 0 for none. */
  ras: number
  /** A run that reaches this many cycles stops without halting. */
  maxCycles: number
}

export const defaultCaches: CacheHierarchyConfig = {
  line: 64,
  l1i: { size: 16 << 10, ways: 2, replacement: 'lru' },
  l1d: { size: 16 << 10, ways: 4, replacement: 'lru' },
  l2: { size: 128 << 10, ways: 8, replacement: 'lru' },
  l2Latency: 10,
  memoryLatency: 100,
  writePolicy: 'write-back',
  seed: 1,
}

export const defaultConfig: MachineConfig = {
  frontEndDepth: 0,
  caches: null,
  predictor: { kind: 'not-taken', bytes: 4096 },
  btb: null,
  ras: 0,
  maxCycles: 100_000_000,
}

/** Throws a RangeError naming the first bad setting. */
export function validateConfig(config: MachineConfig): void {
  const whole = (name: string, value: number, min: number, max: number) => {
    if (!Number.isInteger(value) || value < min || value > max) {
      throw new RangeError(`${name} must be a whole number from ${min} to ${max}, got ${value}`)
    }
  }
  const power = (name: string, value: number, min: number, max: number) => {
    whole(name, value, min, max)
    if (value & (value - 1)) throw new RangeError(`${name} must be a power of two, got ${value}`)
  }
  whole('frontEndDepth', config.frontEndDepth, 0, 15)
  whole('maxCycles', config.maxCycles, 1, 2 ** 31 - 1)

  if (!PREDICTORS.includes(config.predictor.kind)) throw new RangeError(`predictor "${config.predictor.kind}" is unknown`)
  power('predictor budget', config.predictor.bytes, 256, 1 << 20)
  whole('ras', config.ras, 0, 64)
  if (config.btb && config.btb !== 'ideal') {
    power('btb entries', config.btb.entries, 1, 1 << 16)
    power('btb ways', config.btb.ways, 1, Math.min(32, config.btb.entries))
  }

  const { caches } = config
  if (!caches) return
  power('line', caches.line, 4, 1024)
  for (const level of ['l1i', 'l1d', 'l2'] as const) {
    const { size, ways, replacement } = caches[level]
    power(`${level} size`, size, caches.line, 16 << 20)
    power(`${level} ways`, ways, 1, Math.min(32, size / caches.line))
    if (!REPLACEMENTS.includes(replacement)) throw new RangeError(`${level} replacement "${replacement}" is unknown`)
  }
  whole('l2Latency', caches.l2Latency, 0, 10_000)
  whole('memoryLatency', caches.memoryLatency, 0, 10_000)
  whole('seed', caches.seed, -(2 ** 31), 2 ** 32 - 1)
}
