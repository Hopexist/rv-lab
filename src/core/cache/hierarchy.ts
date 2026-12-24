import type { CacheHierarchyConfig } from '../config.ts'
import { Cache } from './cache.ts'

/**
 * L1I and L1D in front of one L2 with a single port. Methods take the current cycle and return the
 * cycle in which the access is done; the same cycle means no delay.
 *
 * Requests reach the L2 port in the order they are made, so reserving the port when a request arrives
 * is first come, first served. The pipeline asks for data before instructions in each cycle, which
 * gives the D-cache the ties.
 */
export class CacheHierarchy {
  readonly l1i: Cache
  readonly l1d: Cache
  readonly l2: Cache
  readonly lineBits: number
  private readonly config: CacheHierarchyConfig
  private portFree = 0
  /** I-misses on their way. Each fills L1I when it arrives, even if fetch has moved elsewhere. */
  private readonly pending: { line: number; ready: number }[] = []

  constructor(config: CacheHierarchyConfig) {
    this.config = config
    this.lineBits = 31 - Math.clz32(config.line)
    this.l1i = new Cache(config.l1i, config.line, config.seed)
    this.l1d = new Cache(config.l1d, config.line, config.seed + 1)
    this.l2 = new Cache(config.l2, config.line, config.seed + 2)
  }

  fetch(pc: number, cycle: number): number {
    const line = pc >>> this.lineBits
    const { pending } = this
    while (pending[0] && pending[0].ready <= cycle) {
      this.l1i.fill(pending[0].line, false)
      pending.shift()
    }
    if (this.l1i.access(line, false)) return cycle
    for (const miss of pending) if (miss.line === line) return miss.ready
    const ready = this.request(line, cycle)
    pending.push({ line, ready })
    return ready
  }

  /** One L1D lookup. An access that crosses a line needs two, one after the other. */
  data(addr: number, write: boolean, cycle: number): number {
    const line = addr >>> this.lineBits
    const writeBack = this.config.writePolicy === 'write-back'
    const hit = this.l1d.access(line, write && writeBack)
    if (write && !writeBack) {
      this.l2.absorbWrite(line)
      return cycle // the write buffer takes it, and a miss does not allocate
    }
    if (hit) return cycle
    const ready = this.request(line, cycle)
    const dirty = this.l1d.fill(line, write)
    if (dirty >= 0) this.l2.absorbWrite(dirty)
    return ready
  }

  private request(line: number, cycle: number): number {
    const start = Math.max(cycle, this.portFree)
    let latency = this.config.l2Latency
    if (!this.l2.access(line, false)) {
      latency += this.config.memoryLatency
      this.l2.fill(line, false)
    }
    this.portFree = start + latency
    return this.portFree
  }
}
