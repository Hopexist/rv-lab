import { describe, expect, test } from 'vitest'
import { AssemblerError, DATA_BASE, TEXT_BASE, assemble } from '../../src/core/asm/assembler.ts'
import { disassemble } from '../../src/core/isa/disasm.ts'

const listing = (source: string) => {
  const { base, data } = assemble(source).text
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  return Array.from({ length: data.length / 4 }, (_, i) => disassemble(view.getUint32(i * 4, true), base + i * 4))
}
const errors = (source: string) => {
  try {
    assemble(source)
  } catch (e) {
    if (e instanceof AssemblerError) return e.diagnostics
    throw e
  }
  return []
}

test('labels resolve forwards and backwards, with comments and several labels per line', () => {
  expect(
    listing(`
    start: again:  # two labels, one address
      beq a0, a1, end   // forward
      j again
    end:
      jal start`),
  ).toEqual(['beq a0, a1, 0x80000008', 'jal zero, 0x80000000', 'jal ra, 0x80000000'])
})

test('registers accept x-names, ABI names and fp; mnemonics ignore case', () => {
  expect(listing('ADD x10, fp, x31')).toEqual(['add a0, s0, t6'])
})

test('data directives', () => {
  const { data, symbols } = assemble(`
    .data
    bytes: .byte 1, -1, 0xff, 0b101
           .align 3
    words: .word 0x89abcdef, -2, after+4, bytes
           .space 3
    after: .byte 9`)
  expect(symbols.get('words')).toBe(DATA_BASE + 8)
  expect(symbols.get('after')).toBe(DATA_BASE + 27)
  // bytes + pad to 8, then 0x89abcdef, -2, 0x8010001f, 0x80100000, 3 zeros, 9
  expect([...data.data]).toEqual([
    1, 0xff, 0xff, 5, 0, 0, 0, 0, 0xef, 0xcd, 0xab, 0x89, 0xfe, 0xff, 0xff, 0xff,
    0x1f, 0, 0x10, 0x80, 0, 0, 0x10, 0x80, 0, 0, 0, 9,
  ])
})

test('sections keep their own position when a program switches between them', () => {
  const { symbols } = assemble('.data\na: .word 1\n.text\nb: nop\n.data\nc: .word 2\n.text\nd: nop')
  expect(Object.fromEntries(symbols)).toEqual({ a: DATA_BASE, b: TEXT_BASE, c: DATA_BASE + 4, d: TEXT_BASE + 4 })
})

test('.align in .text pads with nops', () => {
  expect(listing('ecall\n.align 4\necall')).toEqual([
    'ecall', 'addi zero, zero, 0', 'addi zero, zero, 0', 'addi zero, zero, 0', 'ecall',
  ])
})

test('%hi and %lo recombine to the full value, including when the low half is negative', () => {
  expect(listing('lui a0, %hi(0x12345fff)\naddi a0, a0, %lo(0x12345fff)')).toEqual([
    'lui a0, 0x12346', 'addi a0, a0, -1',
  ])
  expect(listing('lui a0, %hi(v)\nlw a1, %lo(v)(a0)\nsw a1, %lo(v+4)(a0)\n.data\n.space 2044\nv: .word 0')).toEqual([
    'lui a0, 0x80100', 'lw a1, 2044(a0)', 'sw a1, -2048(a0)',
  ])
})

describe('pseudo-instructions', () => {
  test.each([
    ['nop', ['addi zero, zero, 0']],
    ['li a0, -2048', ['addi a0, zero, -2048']],
    ['li a0, 2047', ['addi a0, zero, 2047']],
    ['li a0, 2048', ['lui a0, 0x1', 'addi a0, a0, -2048']],
    ['li a0, 0x12345000', ['lui a0, 0x12345']],
    ['li a0, 0xffffffff', ['addi a0, zero, -1']],
    ['li a0, 0x7fffffff', ['lui a0, 0x80000', 'addi a0, a0, -1']],
    ['li a0, -2147483648', ['lui a0, 0x80000']],
    ['x: la a0, x+4', ['lui a0, 0x80000', 'addi a0, a0, 4']],
    ['mv a0, a1', ['addi a0, a1, 0']],
    ['not a0, a1', ['xori a0, a1, -1']],
    ['neg a0, a1', ['sub a0, zero, a1']],
    ['seqz a0, a1', ['sltiu a0, a1, 1']],
    ['snez a0, a1', ['sltu a0, zero, a1']],
    ['sltz a0, a1', ['slt a0, a1, zero']],
    ['sgtz a0, a1', ['slt a0, zero, a1']],
    ['x: beqz a0, x', ['beq a0, zero, 0x80000000']],
    ['x: bnez a0, x', ['bne a0, zero, 0x80000000']],
    ['x: blez a0, x', ['bge zero, a0, 0x80000000']],
    ['x: bgez a0, x', ['bge a0, zero, 0x80000000']],
    ['x: bltz a0, x', ['blt a0, zero, 0x80000000']],
    ['x: bgtz a0, x', ['blt zero, a0, 0x80000000']],
    ['x: bgt a0, a1, x', ['blt a1, a0, 0x80000000']],
    ['x: ble a0, a1, x', ['bge a1, a0, 0x80000000']],
    ['x: bgtu a0, a1, x', ['bltu a1, a0, 0x80000000']],
    ['x: bleu a0, a1, x', ['bgeu a1, a0, 0x80000000']],
    ['x: j x', ['jal zero, 0x80000000']],
    ['x: jal x', ['jal ra, 0x80000000']],
    ['x: call x', ['jal ra, 0x80000000']],
    ['x: tail x', ['jal zero, 0x80000000']],
    ['jr a0', ['jalr zero, 0(a0)']],
    ['jalr a0', ['jalr ra, 0(a0)']],
    ['jalr a0, a1, 4', ['jalr a0, 4(a1)']],
    ['ret', ['jalr zero, 0(ra)']],
    ['fence', ['fence iorw, iorw']],
    ['csrr a0, mcause', ['csrrs a0, mcause, zero']],
    ['rdcycle a0', ['csrrs a0, cycle, zero']],
    ['csrw mtvec, a0', ['csrrw zero, mtvec, a0']],
    ['csrs mstatus, a0', ['csrrs zero, mstatus, a0']],
    ['csrc 0x300, a0', ['csrrc zero, mstatus, a0']],
    ['csrwi mie, 0', ['csrrwi zero, mie, 0']],
    ['csrsi mie, 31', ['csrrsi zero, mie, 31']],
    ['csrci mie, 1', ['csrrci zero, mie, 1']],
    ['lw a0, (sp)', ['lw a0, 0(sp)']],
  ])('%s', (source, expected) => {
    expect(listing(source)).toEqual(expected)
  })
})

describe('errors carry line and column', () => {
  test.each([
    ['nop\n  frob a0', 2, 3, /unknown instruction "frob"/],
    ['.half 1', 1, 1, /unknown directive/],
    ['add a0, a1', 1, 1, /add takes 3 operands, got 2/],
    ['ret a0', 1, 1, /ret takes 0 operands, got 1/],
    ['add a0, a9, a1', 1, 9, /unknown register "a9"/],
    ['addi a0, a1, 2048', 1, 14, /out of range/],
    ['addi a0, a1, -2049', 1, 14, /out of range/],
    ['slli a0, a1, 32', 1, 14, /out of range/],
    ['lui a0, 0x100000', 1, 9, /out of range/],
    ['li a0, 0x100000000', 1, 8, /out of range/],
    ['.byte 256', 1, 7, /out of range/],
    ['.space -1', 1, 8, /out of range/],
    ['.space 0x7fffffff', 1, 1, /too large/],
    ['j nowhere', 1, 3, /undefined symbol "nowhere"/],
    ['la a0, nowhere', 1, 8, /undefined symbol/], // two instructions, one report
    ['a: nop\na: nop', 2, 1, /"a" is already defined/],
    ['lw a0, 4[sp]', 1, 8, /expected offset\(register\)/],
    ['addi a0, a0, 12abc', 1, 14, /invalid expression/],
    ['addi a0, a0, 010', 1, 14, /invalid expression/],
    ['add a0,, a1', 1, 8, /missing operand/],
    ['.data\nnop', 2, 1, /only allowed in .text/],
    ['.byte 1\nnop', 2, 1, /not 4-byte aligned/],
    ['x: .space 4096\nbeq a0, a1, x+1', 2, 13, /odd/],
    ['x: .space 4100\nbeq a0, a1, x', 2, 13, /out of range/],
    ['fence rw, xy', 1, 11, /fence set/],
    ['csrr a0, mfoo', 1, 10, /unknown CSR "mfoo"/],
    ['csrr a0, 0x1000', 1, 10, /out of range/],
    ['csrwi mie, 32', 1, 12, /out of range/],
  ])('%j', (source, line, column, message) => {
    expect(errors(source)).toEqual([{ line, column, message: expect.stringMatching(message) }])
  })

  test('every bad line is reported, with the first one in the message', () => {
    expect(errors('frob\nnop\nblah').map((e) => e.line)).toEqual([1, 3])
    expect(() => assemble('frob\nblah')).toThrow(/^1:1: unknown instruction "frob"/)
  })
})

test('branch and jump ranges are accepted right up to their limits', () => {
  expect(listing(`x: .space 4096\nbeq a0, a1, x`).at(-1)).toBe('beq a0, a1, 0x80000000')
  expect(listing(`beq a0, a1, x\n.space 4088\nx: nop`)[0]).toBe('beq a0, a1, 0x80000ffc')
  expect(errors(`beq a0, a1, x\n.space 4092\nx: nop`)).toHaveLength(1) // +4096
})

test('every instruction word knows its source line', () => {
  // `li` with a large value becomes two words.
  expect(assemble('# comment\nnop\n\nli t0, 0x12345678\nret').lines).toEqual([2, 4, 4, 5])
})
