// The one table of instruction encodings. The decoder, disassembler and assembler all read it.

export const Op = {
  ILLEGAL: 0,
  LUI: 1, AUIPC: 2, JAL: 3, JALR: 4,
  BEQ: 5, BNE: 6, BLT: 7, BGE: 8, BLTU: 9, BGEU: 10,
  LB: 11, LH: 12, LW: 13, LBU: 14, LHU: 15,
  SB: 16, SH: 17, SW: 18,
  ADDI: 19, SLTI: 20, SLTIU: 21, XORI: 22, ORI: 23, ANDI: 24, SLLI: 25, SRLI: 26, SRAI: 27,
  ADD: 28, SUB: 29, SLL: 30, SLT: 31, SLTU: 32, XOR: 33, SRL: 34, SRA: 35, OR: 36, AND: 37,
  FENCE: 38, ECALL: 39, EBREAK: 40,
  MUL: 41, MULH: 42, MULHSU: 43, MULHU: 44, DIV: 45, DIVU: 46, REM: 47, REMU: 48,
  FENCE_I: 49, MRET: 50,
  CSRRW: 51, CSRRS: 52, CSRRC: 53, CSRRWI: 54, CSRRSI: 55, CSRRCI: 56,
} as const
export type Op = (typeof Op)[keyof typeof Op]

/** Operand layout. `shift` is I-type with a 5-bit immediate; `csri` is a CSR instruction with one; `none` has no operands. */
export type Format = 'R' | 'I' | 'shift' | 'load' | 'S' | 'B' | 'U' | 'J' | 'fence' | 'csr' | 'csri' | 'none'

export interface Spec {
  name: string
  op: Op
  format: Format
  /** A word is this instruction when `(word & mask) === match`. Both are int32. */
  match: number
  mask: number
}

const spec = (op: keyof typeof Op, format: Format, opcode: number, funct3 = 0, funct7 = 0): Spec => ({
  name: op.toLowerCase().replace('_', '.'),
  op: Op[op],
  format,
  match: opcode | (funct3 << 12) | (funct7 << 25),
  mask:
    format === 'none' ? -1
    : format === 'U' || format === 'J' ? 0x7f
    : format === 'R' || format === 'shift' ? 0xfe00707f | 0
    : 0x707f,
})

export const SPECS: readonly Spec[] = [
  spec('LUI', 'U', 0x37),
  spec('AUIPC', 'U', 0x17),
  spec('JAL', 'J', 0x6f),
  spec('JALR', 'load', 0x67),
  spec('BEQ', 'B', 0x63, 0),
  spec('BNE', 'B', 0x63, 1),
  spec('BLT', 'B', 0x63, 4),
  spec('BGE', 'B', 0x63, 5),
  spec('BLTU', 'B', 0x63, 6),
  spec('BGEU', 'B', 0x63, 7),
  spec('LB', 'load', 0x03, 0),
  spec('LH', 'load', 0x03, 1),
  spec('LW', 'load', 0x03, 2),
  spec('LBU', 'load', 0x03, 4),
  spec('LHU', 'load', 0x03, 5),
  spec('SB', 'S', 0x23, 0),
  spec('SH', 'S', 0x23, 1),
  spec('SW', 'S', 0x23, 2),
  spec('ADDI', 'I', 0x13, 0),
  spec('SLTI', 'I', 0x13, 2),
  spec('SLTIU', 'I', 0x13, 3),
  spec('XORI', 'I', 0x13, 4),
  spec('ORI', 'I', 0x13, 6),
  spec('ANDI', 'I', 0x13, 7),
  spec('SLLI', 'shift', 0x13, 1),
  spec('SRLI', 'shift', 0x13, 5),
  spec('SRAI', 'shift', 0x13, 5, 0x20),
  spec('ADD', 'R', 0x33, 0),
  spec('SUB', 'R', 0x33, 0, 0x20),
  spec('SLL', 'R', 0x33, 1),
  spec('SLT', 'R', 0x33, 2),
  spec('SLTU', 'R', 0x33, 3),
  spec('XOR', 'R', 0x33, 4),
  spec('SRL', 'R', 0x33, 5),
  spec('SRA', 'R', 0x33, 5, 0x20),
  spec('OR', 'R', 0x33, 6),
  spec('AND', 'R', 0x33, 7),
  spec('FENCE', 'fence', 0x0f),
  spec('ECALL', 'none', 0x73),
  { ...spec('EBREAK', 'none', 0x73), match: 0x00100073 },
  spec('MUL', 'R', 0x33, 0, 1),
  spec('MULH', 'R', 0x33, 1, 1),
  spec('MULHSU', 'R', 0x33, 2, 1),
  spec('MULHU', 'R', 0x33, 3, 1),
  spec('DIV', 'R', 0x33, 4, 1),
  spec('DIVU', 'R', 0x33, 5, 1),
  spec('REM', 'R', 0x33, 6, 1),
  spec('REMU', 'R', 0x33, 7, 1),
  { ...spec('FENCE_I', 'none', 0x0f, 1), mask: 0x707f }, // its other fields are reserved and ignored
  { ...spec('MRET', 'none', 0x73), match: 0x30200073 },
  spec('CSRRW', 'csr', 0x73, 1),
  spec('CSRRS', 'csr', 0x73, 2),
  spec('CSRRC', 'csr', 0x73, 3),
  spec('CSRRWI', 'csri', 0x73, 5),
  spec('CSRRSI', 'csri', 0x73, 6),
  spec('CSRRCI', 'csri', 0x73, 7),
]

/** Mnemonic by Op. */
export const MNEMONICS: readonly string[] = ['illegal', ...SPECS.map((s) => s.name)]

export const SPEC_BY_NAME: ReadonlyMap<string, Spec> = new Map(SPECS.map((s) => [s.name, s]))

/** ABI register names by number. */
export const REGISTERS = (
  'zero ra sp gp tp t0 t1 t2 s0 s1 a0 a1 a2 a3 a4 a5 a6 a7 ' +
  's2 s3 s4 s5 s6 s7 s8 s9 s10 s11 t3 t4 t5 t6'
).split(' ')
