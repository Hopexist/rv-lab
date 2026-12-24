import { describe, expect, test } from 'vitest'
import { assemble } from '../../src/core/asm/assembler.ts'
import { alu } from '../../src/core/isa/alu.ts'
import { decode, encode } from '../../src/core/isa/decode.ts'
import { disassemble } from '../../src/core/isa/disasm.ts'
import { MNEMONICS, Op, SPECS } from '../../src/core/isa/ops.ts'

const PC = 0x80000000
const hex = (word: number) => (word >>> 0).toString(16).padStart(8, '0')

// Words are worked out by hand from the field layouts in the ISA manual, not from SPECS.
// Text is what the disassembler prints at pc = 0x80000000.
const GOLDEN: [number, string][] = [
  [0x12345537, 'lui a0, 0x12345'],
  [0xfffff517, 'auipc a0, 0xfffff'],
  [0x001000ef, 'jal ra, 0x80000800'], // +2048 sets only imm[11], instruction bit 20
  [0xffdff0ef, 'jal ra, 0x7ffffffc'],
  [0x0000106f, 'jal zero, 0x80001000'], // +4096 sets only imm[12]
  [0xffc58567, 'jalr a0, -4(a1)'],
  [0xfec58ce3, 'beq a1, a2, 0x7ffffff8'],
  [0x000000e3, 'beq zero, zero, 0x80000800'], // +2048 sets only imm[11], instruction bit 7
  [0xfec59ce3, 'bne a1, a2, 0x7ffffff8'],
  [0xfec5cce3, 'blt a1, a2, 0x7ffffff8'],
  [0xfec5dce3, 'bge a1, a2, 0x7ffffff8'],
  [0xfec5ece3, 'bltu a1, a2, 0x7ffffff8'],
  [0xfec5fce3, 'bgeu a1, a2, 0x7ffffff8'],
  [0xffc58503, 'lb a0, -4(a1)'],
  [0xffc59503, 'lh a0, -4(a1)'],
  [0xffc5a503, 'lw a0, -4(a1)'],
  [0xffc5c503, 'lbu a0, -4(a1)'],
  [0xffc5d503, 'lhu a0, -4(a1)'],
  [0xfec58e23, 'sb a2, -4(a1)'],
  [0xfec59e23, 'sh a2, -4(a1)'],
  [0xfec5ae23, 'sw a2, -4(a1)'],
  [0xfff58513, 'addi a0, a1, -1'],
  [0xfff5a513, 'slti a0, a1, -1'],
  [0xfff5b513, 'sltiu a0, a1, -1'],
  [0xfff5c513, 'xori a0, a1, -1'],
  [0xfff5e513, 'ori a0, a1, -1'],
  [0xfff5f513, 'andi a0, a1, -1'],
  [0x01f59513, 'slli a0, a1, 31'],
  [0x01f5d513, 'srli a0, a1, 31'],
  [0x41f5d513, 'srai a0, a1, 31'],
  [0x00c58533, 'add a0, a1, a2'],
  [0x40c58533, 'sub a0, a1, a2'],
  [0x00c59533, 'sll a0, a1, a2'],
  [0x00c5a533, 'slt a0, a1, a2'],
  [0x00c5b533, 'sltu a0, a1, a2'],
  [0x00c5c533, 'xor a0, a1, a2'],
  [0x00c5d533, 'srl a0, a1, a2'],
  [0x40c5d533, 'sra a0, a1, a2'],
  [0x00c5e533, 'or a0, a1, a2'],
  [0x00c5f533, 'and a0, a1, a2'],
  [0x0ff0000f, 'fence iorw, iorw'],
  [0x0100000f, 'fence w, 0'],
  [0x00000073, 'ecall'],
  [0x00100073, 'ebreak'],
  [0x0000100f, 'fence.i'],
  [0x30200073, 'mret'],
  [0x30559573, 'csrrw a0, mtvec, a1'],
  [0x3055a573, 'csrrs a0, mtvec, a1'],
  [0x3055b573, 'csrrc a0, mtvec, a1'],
  [0x305fd573, 'csrrwi a0, mtvec, 31'],
  [0x305fe573, 'csrrsi a0, mtvec, 31'],
  [0x305ff573, 'csrrci a0, mtvec, 31'],
  [0xfff01073, 'csrrw zero, 0xfff, zero'], // a CSR with no name here
  [0x02c58533, 'mul a0, a1, a2'],
  [0x02c59533, 'mulh a0, a1, a2'],
  [0x02c5a533, 'mulhsu a0, a1, a2'],
  [0x02c5b533, 'mulhu a0, a1, a2'],
  [0x02c5c533, 'div a0, a1, a2'],
  [0x02c5d533, 'divu a0, a1, a2'],
  [0x02c5e533, 'rem a0, a1, a2'],
  [0x02c5f533, 'remu a0, a1, a2'],
]

const textWords = (source: string) => {
  const { data } = assemble(source).text
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  return Array.from({ length: data.length / 4 }, (_, i) => view.getUint32(i * 4, true))
}

describe('encoding', () => {
  test('the golden table covers all 56 supported instructions', () => {
    const covered = new Set(GOLDEN.map(([, text]) => text.split(' ')[0]))
    expect(SPECS).toHaveLength(56)
    expect([...covered].sort()).toEqual(SPECS.map((s) => s.name).sort())
  })

  test.each(GOLDEN.map(([word, text]) => [hex(word), text, word] as const))('%s %s', (_, text, word) => {
    expect(disassemble(word, PC)).toBe(text)
    expect(textWords(text).map(hex)).toEqual([hex(word)])
    const d = decode(word)
    expect(MNEMONICS[d.op]).toBe(text.split(' ')[0])
    expect(hex(encode(d.op, d.rd, d.rs1, d.rs2, d.imm, d.csr))).toBe(hex(word))
  })

  test('decodes fields and sign-extends immediates', () => {
    expect(decode(0xfec5ae23)).toEqual({ op: Op.SW, rd: 0, rs1: 11, rs2: 12, imm: -4, csr: 0, word: 0xfec5ae23 | 0 })
    expect(decode(0xfffff517)).toMatchObject({ op: Op.AUIPC, rd: 10, imm: -4096 })
    // Fields a format does not have read as 0, so hazard logic sees no false dependency.
    expect(decode(0x12345537)).toMatchObject({ rs1: 0, rs2: 0 })
    expect(decode(0xfff58513)).toMatchObject({ rs2: 0 })
    expect(decode(0x3055a573)).toMatchObject({ op: Op.CSRRS, rd: 10, rs1: 11, imm: 0, csr: 0x305 })
    // The rs1 field of an immediate CSR instruction is a number, not a register.
    expect(decode(0x305fe573)).toMatchObject({ op: Op.CSRRSI, rd: 10, rs1: 0, imm: 31, csr: 0x305 })
  })

  test.each([
    ['all zeros', 0x00000000],
    ['all ones', 0xffffffff],
    ['compressed encoding', 0x00004501],
    ['unused branch funct3', 0x00002063],
    ['ld is RV64 only', 0x00003003],
    ['slli with shamt bit 5', 0x02059513],
    ['unknown funct7', 0x04c58533],
    ['jalr funct3 1', 0x00001067],
    ['ecall with rd set', 0x000000f3],
    ['system funct3 4', 0x00004073],
    ['mret with rd set', 0x302000f3],
    ['sret', 0x10200073],
  ])('%s is illegal', (_, word) => {
    expect(decode(word).op).toBe(Op.ILLEGAL)
    expect(disassemble(word)).toBe(`.word 0x${hex(word)}`)
  })

  test('FENCE.I ignores its reserved fields and prints as .word when they are set', () => {
    expect(decode(0xffff970f)).toMatchObject({ op: Op.FENCE_I, rd: 0, rs1: 0 })
    expect(disassemble(0xffff970f)).toBe('.word 0xffff970f')
  })

  test('FENCE without standard syntax still decodes but prints as .word', () => {
    for (const word of [0x8330000f, 0x0ff0008f, 0x0ff0800f]) {
      expect(decode(word).op).toBe(Op.FENCE)
      expect(disassemble(word)).toBe(`.word 0x${hex(word)}`)
    }
  })

  test.each(SPECS.map((s) => [s.name, s] as const))('%s: 2,000 random words survive disassemble then assemble', (_, spec) => {
    let state = 0x12345678
    const words = Array.from({ length: 2000 }, () => {
      state ^= state << 13
      state ^= state >>> 17
      state ^= state << 5
      return ((state & ~spec.mask) | spec.match) >>> 0
    })
    const source = words.map((word, i) => disassemble(word, PC + i * 4)).join('\n')
    expect(textWords(source)).toEqual(words)
  })
})

describe('multiply and divide against BigInt', () => {
  const EDGES = [0, 1, -1, 2, -2, 3, 7, -7, 0xffff, 0x10000, 0x10001, -0x10000, 0x7fffffff, -0x80000000, -0x7fffffff, 0x12345678, -0x12345678]
  const s = (x: number) => BigInt(x)
  const u = (x: number) => BigInt(x >>> 0)
  const low = (x: bigint) => Number(BigInt.asIntN(32, x))
  const cases: [string, Op, (a: number, b: number) => number][] = [
    ['mul', Op.MUL, (a, b) => low(s(a) * s(b))],
    ['mulh', Op.MULH, (a, b) => low((s(a) * s(b)) >> 32n)],
    ['mulhsu', Op.MULHSU, (a, b) => low((s(a) * u(b)) >> 32n)],
    ['mulhu', Op.MULHU, (a, b) => low((u(a) * u(b)) >> 32n)],
    ['div', Op.DIV, (a, b) => (b === 0 ? -1 : low(s(a) / s(b)))],
    ['divu', Op.DIVU, (a, b) => (b === 0 ? -1 : low(u(a) / u(b)))],
    ['rem', Op.REM, (a, b) => (b === 0 ? a : low(s(a) % s(b)))],
    ['remu', Op.REMU, (a, b) => (b === 0 ? a : low(u(a) % u(b)))],
  ]
  test.each(cases)('%s', (_, op, expected) => {
    for (const a of EDGES) for (const b of EDGES) expect([a, b, alu(op, a, b)]).toEqual([a, b, expected(a, b)])
  })
})
