import { Cause } from './isa/csr.ts'
import type { Decoded } from './isa/decode.ts'
import { hex32 } from './isa/disasm.ts'

/** What both simulators report, so they can be compared. */

export type Halt = { kind: 'exit'; code: number } | { kind: 'error'; pc: number; reason: string }

/**
 * What the last instruction to finish did. `rd` is 0 when no register was written, `memSize` is 0
 * when nothing was stored. `trap` marks an instruction that went to the trap handler: it wrote nothing
 * and is not retired.
 */
export interface Commit {
  pc: number
  rd: number
  value: number
  memSize: number
  memAddr: number
  memValue: number
  trap: boolean
}

export const newCommit = (): Commit =>
  ({ pc: 0, rd: 0, value: 0, memSize: 0, memAddr: 0, memValue: 0, trap: false })

/** Why a run stopped, for a trap in a program that never set a handler. */
export function unhandledTrap(cause: Cause, pc: number, d: Decoded, target: number, a7: number): Halt {
  const reason =
    cause === Cause.ILLEGAL ? `illegal instruction ${hex32(d.word)}`
    : cause === Cause.MISALIGNED_FETCH ? `jump to misaligned address ${hex32(target)}`
    : cause === Cause.BREAKPOINT ? 'EBREAK, and no trap handler is set'
    : `ECALL with a7 = ${a7}, and no trap handler is set`
  return { kind: 'error', pc, reason }
}
