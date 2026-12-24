import { Op } from './ops.ts'

/** High 32 bits of the unsigned product. Every partial sum below stays under 2^32, so doubles are exact. */
function mulhu(a: number, b: number): number {
  const al = a & 0xffff
  const ah = a >>> 16
  const bl = b & 0xffff
  const bh = b >>> 16
  const mid1 = ah * bl + ((al * bl) >>> 16)
  const mid2 = al * bh + (mid1 & 0xffff)
  return (ah * bh + (mid1 >>> 16) + (mid2 >>> 16)) | 0
}

/** Result of a register-register or register-immediate operation. `b` is rs2 or the immediate. */
export function alu(op: Op, a: number, b: number): number {
  switch (op) {
    case Op.ADD: case Op.ADDI: return (a + b) | 0
    case Op.SUB: return (a - b) | 0
    case Op.SLL: case Op.SLLI: return a << b // JS shifts use the low 5 bits, as RISC-V does
    case Op.SRL: case Op.SRLI: return (a >>> b) | 0
    case Op.SRA: case Op.SRAI: return a >> b
    case Op.SLT: case Op.SLTI: return a < b ? 1 : 0
    case Op.SLTU: case Op.SLTIU: return a >>> 0 < b >>> 0 ? 1 : 0
    case Op.XOR: case Op.XORI: return a ^ b
    case Op.OR: case Op.ORI: return a | b
    case Op.AND: case Op.ANDI: return a & b
    case Op.MUL: return Math.imul(a, b)
    case Op.MULH: return (mulhu(a, b) - (a < 0 ? b : 0) - (b < 0 ? a : 0)) | 0
    case Op.MULHSU: return (mulhu(a, b) - (a < 0 ? b : 0)) | 0
    case Op.MULHU: return mulhu(a, b)
    // `| 0` also wraps INT_MIN / -1 back to INT_MIN and turns -0 into 0.
    case Op.DIV: return b === 0 ? -1 : (a / b) | 0
    case Op.DIVU: return b === 0 ? -1 : ((a >>> 0) / (b >>> 0)) | 0
    case Op.REM: return b === 0 ? a : (a % b) | 0
    case Op.REMU: return b === 0 ? a : ((a >>> 0) % (b >>> 0)) | 0
    default: throw new Error(`op ${op} is not an ALU operation`)
  }
}

export function branchTaken(op: Op, a: number, b: number): boolean {
  switch (op) {
    case Op.BEQ: return a === b
    case Op.BNE: return a !== b
    case Op.BLT: return a < b
    case Op.BGE: return a >= b
    case Op.BLTU: return a >>> 0 < b >>> 0
    case Op.BGEU: return a >>> 0 >= b >>> 0
    default: throw new Error(`op ${op} is not a branch`)
  }
}
