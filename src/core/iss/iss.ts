import { alu, branchTaken } from '../isa/alu.ts'
import { decode, newDecoded } from '../isa/decode.ts'
import { hex32 } from '../isa/disasm.ts'
import { Op } from '../isa/ops.ts'
import type { Memory } from '../memory.ts'

export type Halt = { kind: 'exit'; code: number } | { kind: 'error'; pc: number; reason: string }

/** What the last committed instruction did. `rd` is 0 when no register was written, `memSize` when no store happened. */
export interface Commit {
  pc: number
  rd: number
  value: number
  memSize: number
  memAddr: number
  memValue: number
}

/** Functional simulator: one instruction per step, no timing. The reference the pipeline is checked against. */
export class Iss {
  readonly regs = new Int32Array(32)
  readonly memory: Memory
  /** Address of the next instruction, unsigned. */
  pc: number
  /** Committed instructions. */
  instret = 0
  halt: Halt | null = null
  /** Overwritten by every step. */
  readonly commit: Commit = { pc: 0, rd: 0, value: 0, memSize: 0, memAddr: 0, memValue: 0 }
  private readonly decoded = newDecoded()

  constructor(memory: Memory, entry: number) {
    this.memory = memory
    this.pc = entry >>> 0
  }

  /** Runs until the program halts or `limit` more instructions commit; null means the limit was reached. */
  run(limit: number): Halt | null {
    for (let i = 0; i < limit && !this.halt; i++) this.step()
    return this.halt
  }

  /** Commits one instruction, or sets `halt` without committing if it traps. Does nothing once halted. */
  step(): void {
    if (this.halt) return
    const { regs, memory, pc } = this
    const { op, rd, rs1, rs2, imm, word } = decode(memory.load32(pc), this.decoded)
    const a = regs[rs1] as number
    const b = regs[rs2] as number
    let next = (pc + 4) >>> 0
    let value = 0
    let memSize = 0
    let memAddr = 0
    let memValue = 0

    switch (op) {
      case Op.ILLEGAL:
        return this.fail(`illegal instruction ${hex32(word)}`)
      case Op.LUI:
        value = imm
        break
      case Op.AUIPC:
        value = (pc + imm) | 0
        break
      case Op.JAL:
        value = next | 0
        next = (pc + imm) >>> 0
        break
      case Op.JALR:
        value = next | 0
        next = ((a + imm) & ~1) >>> 0
        break
      case Op.BEQ: case Op.BNE: case Op.BLT: case Op.BGE: case Op.BLTU: case Op.BGEU:
        if (branchTaken(op, a, b)) next = (pc + imm) >>> 0
        break
      case Op.LB:
        value = (memory.load8(a + imm) << 24) >> 24
        break
      case Op.LH:
        value = (memory.load16(a + imm) << 16) >> 16
        break
      case Op.LW:
        value = memory.load32(a + imm)
        break
      case Op.LBU:
        value = memory.load8(a + imm)
        break
      case Op.LHU:
        value = memory.load16(a + imm)
        break
      case Op.SB:
        memSize = 1
        memValue = b & 0xff
        break
      case Op.SH:
        memSize = 2
        memValue = b & 0xffff
        break
      case Op.SW:
        memSize = 4
        memValue = b
        break
      case Op.FENCE:
        break
      case Op.ECALL:
        if (regs[17] !== 93) return this.fail(`ECALL with a7 = ${regs[17]}, and no trap handler is set`)
        this.halt = { kind: 'exit', code: regs[10] as number }
        break
      case Op.EBREAK:
        return this.fail('EBREAK, and no trap handler is set')
      case Op.ADD: case Op.SUB: case Op.SLL: case Op.SLT: case Op.SLTU:
      case Op.XOR: case Op.SRL: case Op.SRA: case Op.OR: case Op.AND:
      case Op.MUL: case Op.MULH: case Op.MULHSU: case Op.MULHU:
      case Op.DIV: case Op.DIVU: case Op.REM: case Op.REMU:
        value = alu(op, a, b)
        break
      default:
        value = alu(op, a, imm)
    }

    if (next & 3) return this.fail(`jump to misaligned address ${hex32(next)}`)

    if (memSize) {
      memAddr = (a + imm) >>> 0
      if (memSize === 1) memory.store8(memAddr, memValue)
      else if (memSize === 2) memory.store16(memAddr, memValue)
      else memory.store32(memAddr, memValue)
    }
    if (rd) regs[rd] = value

    const { commit } = this
    commit.pc = pc
    commit.rd = rd
    commit.value = rd ? value : 0
    commit.memSize = memSize
    commit.memAddr = memAddr
    commit.memValue = memValue
    this.pc = next
    this.instret++
  }

  private fail(reason: string): void {
    this.halt = { kind: 'error', pc: this.pc, reason }
  }
}
