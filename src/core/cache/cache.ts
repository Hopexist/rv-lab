import type { CacheConfig } from '../config.ts'
import { Rng } from '../rng.ts'

export interface CacheStats {
  hits: number
  misses: number
  evictions: number
  writebacks: number
  /** The first three add up to `misses`. Compulsory: the line was never used before. */
  compulsory: number
  /** A fully associative LRU cache of the same size would have missed too. */
  capacity: number
  conflict: number
}

export const LineState = { INVALID: 0, CLEAN: 1, DIRTY: 2 } as const

/**
 * One set-associative cache. It tracks tags and state only: data always lives in main memory, so a
 * cache can change timing but never results. Addresses are line numbers (address / line size).
 */
export class Cache {
  readonly sets: number
  readonly ways: number
  /** Line number held by each way, set by set. Meaningful only where `state` is not INVALID. */
  readonly lines: Int32Array
  readonly state: Uint8Array
  readonly stats: CacheStats = {
    hits: 0, misses: 0, evictions: 0, writebacks: 0, compulsory: 0, capacity: 0, conflict: 0,
  }
  /** Where the last access or fill landed, and what the last fill pushed out (-1 for nothing). For the UI and tests. */
  lastWay = -1
  lastEvicted = -1
  /** The line last accessed, and whether it was there. */
  lastLine = -1
  lastHit = false

  private readonly policy: CacheConfig['replacement']
  private readonly setMask: number
  /** Time of last use (LRU) or of the fill (FIFO). */
  private readonly stamp: Float64Array
  private clock = 0
  /** Tree-PLRU bits per set. Node 1 is the root and node n has children 2n and 2n+1; a set bit points right. */
  private readonly tree: Int32Array
  private readonly rng: Rng

  /** Lines ever used, and a fully associative LRU cache kept as a Map in order of use. */
  private readonly seen = new Set<number>()
  private readonly shadow = new Map<number, true>()

  constructor(config: CacheConfig, lineSize: number, seed: number) {
    this.ways = config.ways
    this.sets = config.size / lineSize / config.ways
    this.policy = config.replacement
    this.setMask = this.sets - 1
    const count = this.sets * this.ways
    this.lines = new Int32Array(count)
    this.state = new Uint8Array(count)
    this.stamp = new Float64Array(count)
    this.tree = new Int32Array(this.sets)
    this.rng = new Rng(seed)
  }

  /** Looks a line up and updates statistics and replacement state. `dirty` marks it modified on a hit. */
  access(line: number, dirty: boolean): boolean {
    const way = this.find(line)
    if (way >= 0) {
      this.stats.hits++
      this.use(line, way)
      if (dirty) this.state[(line & this.setMask) * this.ways + way] = LineState.DIRTY
    } else {
      this.classifyMiss(line)
    }
    this.lastWay = way
    this.lastHit = way >= 0
    this.trackUse(line)
    return way >= 0
  }

  /** Brings a line in. Returns the dirty line it pushed out, or -1. */
  fill(line: number, dirty: boolean): number {
    const set = line & this.setMask
    const base = set * this.ways
    let way = 0
    while (way < this.ways && this.state[base + way] !== LineState.INVALID) way++
    let writeBack = -1
    this.lastEvicted = -1
    if (way === this.ways) {
      way = this.victim(set)
      this.lastEvicted = this.lines[base + way] as number
      this.stats.evictions++
      if (this.state[base + way] === LineState.DIRTY) {
        this.stats.writebacks++
        writeBack = this.lastEvicted
      }
    }
    this.lines[base + way] = line
    this.state[base + way] = dirty ? LineState.DIRTY : LineState.CLEAN
    this.stamp[base + way] = ++this.clock
    this.use(line, way)
    this.lastWay = way
    return writeBack
  }

  /** Marks a line dirty if it is present, without counting an access. For writes arriving from the level above. */
  absorbWrite(line: number): void {
    const way = this.find(line)
    if (way >= 0) this.state[(line & this.setMask) * this.ways + way] = LineState.DIRTY
  }

  private find(line: number): number {
    const base = (line & this.setMask) * this.ways
    for (let way = 0; way < this.ways; way++) {
      if (this.lines[base + way] === line && this.state[base + way] !== LineState.INVALID) return way
    }
    return -1
  }

  private use(line: number, way: number): void {
    const set = line & this.setMask
    if (this.policy === 'lru') this.stamp[set * this.ways + way] = ++this.clock
    if (this.policy !== 'plru') return
    let bits = this.tree[set] as number
    // Walk from the way's leaf to the root, pointing every node at the other child.
    for (let node = way + this.ways; node > 1; node >>= 1) {
      const parent = 1 << (node >> 1)
      bits = node & 1 ? bits & ~parent : bits | parent
    }
    this.tree[set] = bits
  }

  private victim(set: number): number {
    if (this.policy === 'random') return this.rng.below(this.ways)
    if (this.policy === 'plru') {
      const bits = this.tree[set] as number
      let node = 1
      while (node < this.ways) node = node * 2 + ((bits >>> node) & 1)
      return node - this.ways
    }
    const base = set * this.ways
    let oldest = 0
    for (let way = 1; way < this.ways; way++) {
      if ((this.stamp[base + way] as number) < (this.stamp[base + oldest] as number)) oldest = way
    }
    return oldest
  }

  private classifyMiss(line: number): void {
    this.stats.misses++
    if (!this.seen.has(line)) this.stats.compulsory++
    else if (this.shadow.has(line)) this.stats.conflict++
    else this.stats.capacity++
  }

  private trackUse(line: number): void {
    if (line === this.lastLine) return
    this.lastLine = line
    this.seen.add(line)
    this.shadow.delete(line)
    this.shadow.set(line, true)
    if (this.shadow.size > this.sets * this.ways) this.shadow.delete(this.shadow.keys().next().value as number)
  }
}
