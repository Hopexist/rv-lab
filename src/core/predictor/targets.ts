import type { Decoded } from '../isa/decode.ts'
import { Op } from '../isa/ops.ts'

/** What fetch needs to know about a control-flow instruction. */
export const Kind = { NONE: 0, BRANCH: 1, JUMP: 2, CALL: 3, RETURN: 4, SWAP: 5 } as const
export type Kind = (typeof Kind)[keyof typeof Kind]

const isLink = (register: number) => register === 1 || register === 5

/** The RISC-V manual's hints: linking to ra or t0 is a call, jumping through one is a return, both at once swap. */
export function kindOf(d: Decoded): Kind {
  if (d.op >= Op.BEQ && d.op <= Op.BGEU) return Kind.BRANCH
  if (d.op === Op.JAL) return isLink(d.rd) ? Kind.CALL : Kind.JUMP
  if (d.op !== Op.JALR) return Kind.NONE
  if (isLink(d.rd)) return isLink(d.rs1) && d.rs1 !== d.rd ? Kind.SWAP : Kind.CALL
  return isLink(d.rs1) ? Kind.RETURN : Kind.JUMP
}

/** Branch target buffer: remembers the kind and last target of taken branches and jumps. LRU within a set. */
export class Btb {
  readonly entries: number
  readonly ways: number
  /** Full instruction address of each entry, 0 with kind NONE when empty. */
  readonly tags: Int32Array
  readonly targets: Uint32Array
  readonly kinds: Uint8Array
  private readonly stamp: Float64Array
  private readonly setMask: number
  private clock = 0

  constructor(entries: number, ways: number) {
    this.entries = entries
    this.ways = ways
    this.setMask = entries / ways - 1
    this.tags = new Int32Array(entries)
    this.targets = new Uint32Array(entries)
    this.kinds = new Uint8Array(entries)
    this.stamp = new Float64Array(entries)
  }

  /** Index of the entry for `pc`, or -1. */
  find(pc: number): number {
    const base = ((pc >>> 2) & this.setMask) * this.ways
    for (let i = base; i < base + this.ways; i++) {
      if (this.tags[i] === (pc | 0) && this.kinds[i] !== Kind.NONE) {
        this.stamp[i] = ++this.clock
        return i
      }
    }
    return -1
  }

  store(pc: number, target: number, kind: Kind): void {
    let at = this.find(pc)
    if (at < 0) {
      at = ((pc >>> 2) & this.setMask) * this.ways
      for (let i = at + 1; i < at - (at % this.ways) + this.ways; i++) {
        if ((this.stamp[i] as number) < (this.stamp[at] as number)) at = i
      }
      this.tags[at] = pc | 0
      this.stamp[at] = ++this.clock
    }
    this.targets[at] = target
    this.kinds[at] = kind
  }
}

/** Return address stack. Circular: pushing onto a full stack forgets the oldest address. */
export class ReturnStack {
  readonly values: Uint32Array
  top = 0
  count = 0

  constructor(size: number) {
    this.values = new Uint32Array(size)
  }

  push(address: number): void {
    const size = this.values.length
    if (!size) return
    this.top = (this.top + 1) % size
    this.values[this.top] = address
    if (this.count < size) this.count++
  }

  /** The newest address, or -1 when empty. */
  pop(): number {
    if (!this.count) return -1
    const address = this.values[this.top] as number
    const size = this.values.length
    this.top = (this.top + size - 1) % size
    this.count--
    return address
  }

  /** Newest first. */
  list(): number[] {
    const size = this.values.length
    return Array.from({ length: this.count }, (_, i) => this.values[(this.top + size - i) % size] as number)
  }

  copyFrom(other: ReturnStack): void {
    this.values.set(other.values)
    this.top = other.top
    this.count = other.count
  }
}
