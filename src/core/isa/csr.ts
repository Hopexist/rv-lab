import type { Decoded } from './decode.ts'
import { Op } from './ops.ts'

/** Every CSR the simulator accepts. Anything else is an illegal instruction. */
export const CSR = {
  stvec: 0x105,
  satp: 0x180,
  mstatus: 0x300,
  medeleg: 0x302,
  mideleg: 0x303,
  mie: 0x304,
  mtvec: 0x305,
  mepc: 0x341,
  mcause: 0x342,
  pmpcfg0: 0x3a0,
  pmpaddr0: 0x3b0,
  mnstatus: 0x744,
  cycle: 0xc00,
  mhartid: 0xf14,
} as const

export const CSR_NUMBERS: ReadonlyMap<string, number> = new Map(Object.entries(CSR))
export const CSR_NAMES: ReadonlyMap<number, string> = new Map(Object.entries(CSR).map(([name, n]) => [n, name]))

export const Cause = { MISALIGNED_FETCH: 0, ILLEGAL: 2, BREAKPOINT: 3, MACHINE_ECALL: 11 } as const
export type Cause = (typeof Cause)[keyof typeof Cause]

/** Machine-mode trap state. Values are int32. */
export class CsrFile {
  mtvec = 0
  mepc = 0
  mcause = 0
  /** What a read of the `cycle` CSR returns. The simulator that owns this keeps it up to date. */
  cycle = 0
  /** True once the program has written mtvec, which is what makes traps go to a handler. */
  hasHandler = false

  /** Whether an access is legal. The top two bits of a read-only CSR's number are both 1. */
  allows(csr: number, writes: boolean): boolean {
    return CSR_NAMES.has(csr) && !(writes && csr >> 10 === 3)
  }

  /** CSRs that exist only so the official tests can start up read as 0. */
  read(csr: number): number {
    switch (csr) {
      case CSR.mtvec: return this.mtvec
      case CSR.mepc: return this.mepc
      case CSR.mcause: return this.mcause
      case CSR.cycle: return this.cycle | 0
      default: return 0
    }
  }

  write(csr: number, value: number): void {
    switch (csr) {
      case CSR.mtvec:
        this.mtvec = value & ~3 // direct mode only
        this.hasHandler = true
        break
      case CSR.mepc:
        this.mepc = value & ~3
        break
      case CSR.mcause:
        this.mcause = value
        break
    }
  }

  /**
   * Runs a CSR instruction: writes the CSR and returns its old value, or undefined if the access is
   * illegal. `a` is the value of rs1.
   */
  execute(d: Decoded, a: number): number | undefined {
    const immediate = d.op >= Op.CSRRWI
    // Set and clear with x0 or 0 only read, which is what makes read-only CSRs readable.
    const writes = d.op === Op.CSRRW || d.op === Op.CSRRWI || (immediate ? d.imm : d.rs1) !== 0
    if (!this.allows(d.csr, writes)) return undefined
    const old = this.read(d.csr)
    if (writes) this.write(d.csr, csrUpdate(d.op, old, immediate ? d.imm : a))
    return old
  }

  /** Records a trap and returns the handler address, unsigned. */
  trap(cause: Cause, pc: number): number {
    this.mepc = pc | 0
    this.mcause = cause
    return this.mtvec >>> 0
  }
}

/** New CSR value. `source` is rs1 or the 5-bit immediate. */
function csrUpdate(op: Op, old: number, source: number): number {
  switch (op) {
    case Op.CSRRW: case Op.CSRRWI: return source
    case Op.CSRRS: case Op.CSRRSI: return old | source
    case Op.CSRRC: case Op.CSRRCI: return old & ~source
    default: throw new Error(`op ${op} is not a CSR operation`)
  }
}
