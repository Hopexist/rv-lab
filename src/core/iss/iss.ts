import { newCommit, unhandledTrap, type Halt } from '../commit.ts'
import { alu, branchTaken } from '../isa/alu.ts'
import { Cause, CsrFile } from '../isa/csr.ts'
import { decode, newDecoded } from '../isa/decode.ts'
import { Op } from '../isa/ops.ts'
import type { Memory } from '../memory.ts'

/** Functional simulator: one instruction per step, no timing. The reference the pipeline is checked against. */
export class Iss {
  readonly regs = new Int32Array(32)
  readonly csrs = new CsrFile()
  readonly memory: Memory
  /** Address of the next instruction, unsigned. */
  pc: number
  /** Retired instructions. Trapping ones are counted in `traps` instead. */
  instret = 0
  traps = 0
  halt: Halt | null = null
  /** Overwritten by every step. */
  readonly commit = newCommit()
  private readonly decoded = newDecoded()
  private readonly tohost: number | undefined

  /** A nonzero store to `tohost`, if given, ends the program: 1 is a pass, anything else a failure. */
  constructor(memory: Memory, entry: number, tohost?: number) {
    this.memory = memory
    this.pc = entry >>> 0
    this.tohost = tohost
    this.csrs.cycle = 1 // one step per cycle, unless the owner sets it
  }

  /** Runs until the program halts or `limit` more steps pass; null means the limit was reached. */
  run(limit: number): Halt | null {
    for (let i = 0; i < limit && !this.halt; i++) this.step()
    return this.halt
  }

  /**
   * Runs one instruction. A trap goes to the handler; if the program never set one, it sets `halt`
   * instead and leaves everything else alone. Does nothing once halted.
   */
  step(): void {
    if (this.halt) return
    const { regs, memory, csrs, pc } = this
    const { op, rd, rs1, rs2, imm } = decode(memory.load32(pc), this.decoded)
    const a = regs[rs1] as number
    const b = regs[rs2] as number
    let next = (pc + 4) >>> 0
    let value = 0
    let memSize = 0
    let memAddr = 0
    let memValue = 0

    switch (op) {
      case Op.ILLEGAL:
        return this.trap(Cause.ILLEGAL, next)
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
        if (csrs.hasHandler || regs[17] !== 93) {
          return this.trap(Cause.MACHINE_ECALL, next)
        }
        this.halt = { kind: 'exit', code: regs[10] as number }
        break
      case Op.EBREAK:
        return this.trap(Cause.BREAKPOINT, next)
      case Op.FENCE_I: // fetches always read memory, so there is nothing to flush
        break
      case Op.MRET:
        next = csrs.mepc >>> 0
        break
      case Op.CSRRW: case Op.CSRRS: case Op.CSRRC:
      case Op.CSRRWI: case Op.CSRRSI: case Op.CSRRCI: {
        const old = csrs.execute(this.decoded, a)
        if (old === undefined) return this.trap(Cause.ILLEGAL, next)
        value = old
        break
      }
      case Op.ADD: case Op.SUB: case Op.SLL: case Op.SLT: case Op.SLTU:
      case Op.XOR: case Op.SRL: case Op.SRA: case Op.OR: case Op.AND:
      case Op.MUL: case Op.MULH: case Op.MULHSU: case Op.MULHU:
      case Op.DIV: case Op.DIVU: case Op.REM: case Op.REMU:
        value = alu(op, a, b)
        break
      default:
        value = alu(op, a, imm)
    }

    if (next & 3) return this.trap(Cause.MISALIGNED_FETCH, next)

    if (memSize) {
      memAddr = (a + imm) >>> 0
      if (memSize === 1) memory.store8(memAddr, memValue)
      else if (memSize === 2) memory.store16(memAddr, memValue)
      else memory.store32(memAddr, memValue)
      if (memAddr === this.tohost && memValue !== 0) this.halt = { kind: 'exit', code: memValue === 1 ? 0 : memValue }
    }
    if (rd) regs[rd] = value

    this.instret++
    this.finish(next, rd, rd ? value : 0, memSize, memAddr, memValue, false)
  }

  private finish(
    next: number, rd: number, value: number, memSize: number, memAddr: number, memValue: number, trap: boolean,
  ): void {
    const { commit } = this
    commit.pc = this.pc
    commit.rd = rd
    commit.value = value
    commit.memSize = memSize
    commit.memAddr = memAddr
    commit.memValue = memValue
    commit.trap = trap
    this.pc = next
    this.csrs.cycle++
  }

  private trap(cause: Cause, target: number): void {
    if (!this.csrs.hasHandler) {
      this.halt = unhandledTrap(cause, this.pc, this.decoded, target, this.regs[17] as number)
      return
    }
    this.traps++
    this.finish(this.csrs.trap(cause, this.pc), 0, 0, 0, 0, 0, true)
  }
}
