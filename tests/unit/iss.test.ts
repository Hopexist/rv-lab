import { describe, expect, test } from 'vitest'
import { assemble } from '../../src/core/asm/assembler.ts'
import { SPECS } from '../../src/core/isa/ops.ts'
import { Iss } from '../../src/core/iss/iss.ts'
import { Memory } from '../../src/core/memory.ts'

const BASE = 0x80000000
const BUF = 0x80100000
const MIN = -0x80000000
const MAX = 0x7fffffff

function boot(source: string, regs: Record<number, number> = {}, tohost?: number) {
  const program = assemble(source)
  const memory = new Memory()
  memory.write(program.text.base, program.text.data)
  memory.write(program.data.base, program.data.data)
  const iss = new Iss(memory, program.entry, tohost)
  for (const [r, value] of Object.entries(regs)) iss.regs[Number(r)] = value
  return iss
}

// [instruction, a1, a2, expected a0]
const COMPUTE: [string, number, number, number][] = [
  ['lui a0, 0xfffff', 0, 0, -4096],
  ['auipc a0, 0', 0, 0, BASE | 0],
  ['auipc a0, 0x80000', 0, 0, 0], // wraps past 2^32
  ['addi a0, a1, 1', MAX, 0, MIN],
  ['addi a0, a1, -2048', 0, 0, -2048],
  ['slti a0, a1, -1', -2, 0, 1],
  ['slti a0, a1, -1', -1, 0, 0],
  ['sltiu a0, a1, -1', 5, 0, 1], // immediate sign-extends, then compares unsigned
  ['sltiu a0, a1, 1', 0, 0, 1],
  ['xori a0, a1, -1', 0x0f0f0f0f, 0, 0xf0f0f0f0 | 0],
  ['ori a0, a1, -2048', 1, 0, -2047],
  ['andi a0, a1, -16', 0x12345678, 0, 0x12345670],
  ['slli a0, a1, 31', 3, 0, MIN],
  ['srli a0, a1, 31', MIN, 0, 1],
  ['srli a0, a1, 0', -1, 0, -1],
  ['srai a0, a1, 31', MIN, 0, -1],
  ['add a0, a1, a2', MAX, 1, MIN],
  ['add a0, a1, a2', -1, 1, 0],
  ['sub a0, a1, a2', MIN, 1, MAX],
  ['sll a0, a1, a2', 1, 33, 2], // only the low 5 bits of the shift amount count
  ['slt a0, a1, a2', MIN, MAX, 1],
  ['slt a0, a1, a2', 1, 1, 0],
  ['sltu a0, a1, a2', MIN, MAX, 0],
  ['sltu a0, a1, a2', 0, -1, 1],
  ['xor a0, a1, a2', 0b1100, 0b1010, 0b0110],
  ['srl a0, a1, a2', MIN, 63, 1],
  ['sra a0, a1, a2', MIN, 63, -1],
  ['or a0, a1, a2', 0b1100, 0b1010, 0b1110],
  ['and a0, a1, a2', 0b1100, 0b1010, 0b1000],
  ['mul a0, a1, a2', 0x12345678, 0x9abcdef0 | 0, 0x242d2080],
  ['mul a0, a1, a2', MIN, -1, MIN],
  ['mulh a0, a1, a2', MIN, MIN, 0x40000000],
  ['mulh a0, a1, a2', -1, 1, -1],
  ['mulhsu a0, a1, a2', -1, -1, -1], // -1 * 4294967295
  ['mulhsu a0, a1, a2', MIN, -1, MIN], // -2^31 * (2^32 - 1), high word
  ['mulhu a0, a1, a2', -1, -1, -2],
  ['div a0, a1, a2', -7, 2, -3], // rounds toward zero
  ['div a0, a1, a2', 7, 0, -1],
  ['div a0, a1, a2', MIN, -1, MIN],
  ['divu a0, a1, a2', -1, 2, MAX],
  ['divu a0, a1, a2', 7, 0, -1],
  ['rem a0, a1, a2', -7, 2, -1], // takes the sign of the dividend
  ['rem a0, a1, a2', 7, -2, 1],
  ['rem a0, a1, a2', -7, 0, -7],
  ['rem a0, a1, a2', MIN, -1, 0],
  ['remu a0, a1, a2', -1, 10, 5],
  ['remu a0, a1, a2', -7, 0, -7],
]

// [branch, a1, a2, taken]
const BRANCHES: [string, number, number, boolean][] = [
  ['beq', 5, 5, true], ['beq', 5, 6, false],
  ['bne', 5, 6, true], ['bne', 5, 5, false],
  ['blt', MIN, MAX, true], ['blt', 1, 1, false],
  ['bge', 1, 1, true], ['bge', MIN, MAX, false],
  ['bltu', MAX, MIN, true], ['bltu', MIN, MAX, false], ['bltu', 1, 1, false],
  ['bgeu', MIN, MAX, true], ['bgeu', 1, 1, true], ['bgeu', 0, -1, false],
]

// [load, expected a0] from the bytes 80 ff 7f 01 at BUF
const LOADS: [string, number][] = [
  ['lb a0, 0(a1)', -128], ['lb a0, 2(a1)', 127],
  ['lbu a0, 0(a1)', 128],
  ['lh a0, 0(a1)', -128], ['lh a0, 2(a1)', 0x017f],
  ['lhu a0, 0(a1)', 0xff80], ['lhu a0, 1(a1)', 0x7fff],
  ['lw a0, 0(a1)', 0x017fff80], ['lw a0, -1(a1)', 0x7fff8000],
]

// [store, resulting word at BUF, bytes written, value recorded] starting from 0x11223344 with a2 = 0x89abcdef
const STORES: [string, number, number, number][] = [
  ['sb a2, 1(a1)', 0x1122ef44, 1, 0xef],
  ['sh a2, 2(a1)', 0xcdef3344, 2, 0xcdef],
  ['sw a2, 0(a1)', 0x89abcdef, 4, 0x89abcdef | 0],
]

// [instruction, a1, expected a0, expected mcause afterwards] starting from mcause = 0b1100
const CSR_TESTS: [string, number, number, number][] = [
  ['csrrw a0, mcause, a1', -1, 0b1100, -1],
  ['csrrs a0, mcause, a1', 0b1010, 0b1100, 0b1110],
  ['csrrc a0, mcause, a1', 0b1010, 0b1100, 0b0100],
  ['csrrwi a0, mcause, 31', 0, 0b1100, 31],
  ['csrrsi a0, mcause, 3', 0, 0b1100, 0b1111],
  ['csrrci a0, mcause, 4', 0, 0b1100, 0b1000],
]

test.each(CSR_TESTS)('%s', (source, a1, a0, mcause) => {
  const iss = boot(source, { 11: a1 })
  iss.csrs.mcause = 0b1100
  iss.step()
  expect(iss.halt).toBeNull()
  expect([iss.regs[10], iss.csrs.mcause]).toEqual([a0, mcause])
  expect(iss.commit).toMatchObject({ rd: 10, value: a0 })
})

test('csrrw with the same source and destination swaps', () => {
  const iss = boot('csrrw a1, mcause, a1', { 11: 5 })
  iss.csrs.mcause = 9
  iss.step()
  expect([iss.regs[11], iss.csrs.mcause]).toEqual([9, 5])
})

test('mtvec and mepc drop their low two bits', () => {
  const iss = boot('csrw mepc, a1\ncsrw mtvec, a1', { 11: 0x1007 })
  iss.run(2)
  expect([iss.csrs.mepc, iss.csrs.mtvec]).toEqual([0x1004, 0x1004])
})

test('the other startup CSRs accept writes, ignore them and read 0', () => {
  const names = ['mstatus', 'mie', 'medeleg', 'mideleg', 'satp', 'stvec', 'pmpcfg0', 'pmpaddr0', '0x744']
  for (const name of names) {
    const iss = boot(`csrw ${name}, a1\ncsrr a0, ${name}`, { 10: 7, 11: -1 })
    expect([name, iss.run(2), iss.regs[10]]).toEqual([name, null, 0])
  }
})

test('cycle counts one per step on its own, is read-only, and can be set from outside', () => {
  const iss = boot('nop\nrdcycle a0\nrdcycle a1\ncsrw cycle, zero')
  iss.run(2)
  expect(iss.regs[10]).toBe(2)
  iss.csrs.cycle = 1000
  iss.step()
  expect(iss.regs[11]).toBe(1000)
  expect(iss.run(1)).toMatchObject({ kind: 'error', reason: expect.stringMatching(/illegal instruction/) })
})

test('mhartid reads 0, and only writes to it are illegal', () => {
  const read = boot('csrr a0, mhartid\ncsrrsi a0, mhartid, 0\ncsrrci a0, mhartid, 0', { 10: 7 })
  expect([read.run(3), read.regs[10]]).toEqual([null, 0])
  for (const source of ['csrw mhartid, zero', 'csrs mhartid, a1', 'csrwi mhartid, 0', 'csrsi mhartid, 1']) {
    expect(boot(source).run(1)).toMatchObject({ kind: 'error', reason: expect.stringMatching(/illegal instruction/) })
  }
})

test('an unknown CSR is an illegal instruction and changes nothing', () => {
  const iss = boot('csrr a0, 0x123', { 10: 7 })
  expect(iss.run(1)).toMatchObject({ kind: 'error', reason: expect.stringMatching(/illegal instruction/) })
  expect(iss.regs[10]).toBe(7)
})

describe('traps once mtvec is written', () => {
  test.each([
    ['ecall', 11],
    ['li a7, 93\necall', 11], // the exit call is only special without a handler
    ['ebreak', 3],
    ['.word 0', 2],
    ['csrr a0, 0x123', 2],
    ['jal a0, 0x80000006', 0],
    ['jalr a0, 2(zero)', 0],
    ['beq zero, zero, 0x80000006', 0],
  ])('%j goes to the handler with cause %i, and mret resumes', (source, cause) => {
    const iss = boot(`
      la t0, handler
      csrw mtvec, t0
      ${source}
      j done
    handler:
      csrr s1, mcause
      csrr s2, mepc
      addi t1, s2, 4
      csrw mepc, t1
      mret
    done:
      j done`)
    const trapPc = BASE + (source.includes('\n') ? 16 : 12)
    const before = (trapPc - BASE) / 4
    iss.run(before)
    expect(iss.pc).toBe(trapPc)
    iss.step()
    // The trapping instruction writes nothing and is not retired.
    expect(iss.commit).toEqual({ pc: trapPc, rd: 0, value: 0, memSize: 0, memAddr: 0, memValue: 0, trap: true })
    expect([iss.instret, iss.traps, iss.pc]).toEqual([before, 1, trapPc + 8])
    iss.run(5)
    expect([iss.halt, iss.regs[9], iss.regs[18], iss.regs[10]]).toEqual([null, cause, trapPc | 0, 0])
    expect(iss.pc).toBe(trapPc + 4)
  })
})

test('stores are visible to later fetches after fence.i', () => {
  const iss = boot(`
      la   t0, patch
      li   t1, 0x00700513   # addi a0, zero, 7
      sw   t1, 0(t0)
      fence.i
    patch:
      li   a0, 1
      li   a7, 93
      ecall`)
  expect(iss.run(20)).toEqual({ kind: 'exit', code: 7 })
})

describe('tohost', () => {
  const run = (source: string) => boot(source, { 11: BUF, 12: 1, 13: 0x53b }, BUF).run(10)
  test('1 is a pass, any other nonzero value is a failure code', () => {
    expect(run('sw a2, 0(a1)')).toEqual({ kind: 'exit', code: 0 })
    expect(run('sw a3, 0(a1)')).toEqual({ kind: 'exit', code: 0x53b })
  })
  test('zero and neighbouring addresses do not halt', () => {
    expect(run('sw zero, 0(a1)\nsw a2, 4(a1)\nx: j x')).toBeNull()
  })
  test('without a tohost address the same store is ordinary', () => {
    expect(boot('sw a2, 0(a1)\nx: j x', { 11: BUF, 12: 1 }).run(10)).toBeNull()
  })
})

test('the execution tests cover all 56 supported instructions', () => {
  const elsewhere = ['jal', 'jalr', 'fence', 'fence.i', 'ecall', 'ebreak', 'mret', ...CSR_TESTS.map(([s]) => s.split(' ')[0])]
  const covered = [COMPUTE, BRANCHES, LOADS, STORES].flat().map((row) => String(row[0]).split(' ')[0])
  expect([...new Set([...covered, ...elsewhere])].sort()).toEqual(SPECS.map((s) => s.name).sort())
})

test.each(COMPUTE)('%s with a1=%i a2=%i gives %i', (source, a1, a2, expected) => {
  const iss = boot(source, { 10: 0x5a5a5a5a, 11: a1, 12: a2 })
  iss.step()
  expect(iss.halt).toBeNull()
  expect(iss.regs[10]).toBe(expected)
  expect(iss.pc).toBe(BASE + 4)
  expect(iss.commit).toEqual({ pc: BASE, rd: 10, value: expected, memSize: 0, memAddr: 0, memValue: 0, trap: false })
})

test.each(BRANCHES)('%s a1=%i a2=%i taken=%s', (name, a1, a2, taken) => {
  const iss = boot(`${name} a1, a2, target\nnop\nnop\ntarget: nop`, { 11: a1, 12: a2 })
  iss.step()
  expect(iss.pc).toBe(BASE + (taken ? 12 : 4))
  expect(iss.commit.rd).toBe(0)
})

test.each(LOADS)('%s', (source, expected) => {
  const iss = boot(`${source}\n.data\n.byte 0x80, 0xff, 0x7f, 0x01`, { 11: BUF })
  iss.step()
  expect(iss.regs[10]).toBe(expected)
})

test.each(STORES)('%s', (source, word, memSize, memValue) => {
  const iss = boot(`${source}\n.data\n.word 0x11223344, 0x55667788`, { 11: BUF, 12: 0x89abcdef })
  iss.step()
  expect(iss.memory.load32(BUF)).toBe(word | 0)
  expect(iss.memory.load32(BUF + 4)).toBe(0x55667788)
  const offset = Number(source.split(' ')[2]?.[0])
  expect(iss.commit).toEqual({ pc: BASE, rd: 0, value: 0, memSize, memAddr: BUF + offset, memValue, trap: false })
})

describe('jumps', () => {
  test('jal links and jumps both ways', () => {
    const iss = boot('jal a0, f\nnop\nf: jal a1, 0x80000004')
    iss.step()
    expect([iss.pc, iss.regs[10]]).toEqual([BASE + 8, (BASE + 4) | 0])
    iss.step()
    expect([iss.pc, iss.regs[11]]).toEqual([BASE + 4, (BASE + 12) | 0])
  })
  test('jalr clears bit 0 of the target', () => {
    const iss = boot('jalr a0, 1(a1)', { 11: BASE + 8 })
    iss.step()
    expect([iss.pc, iss.regs[10]]).toEqual([BASE + 8, (BASE + 4) | 0])
  })
  test('jalr reads its base before writing the link when they are the same register', () => {
    const iss = boot('jalr a1, 0(a1)', { 11: BASE + 16 })
    iss.step()
    expect([iss.pc, iss.regs[11]]).toEqual([BASE + 16, (BASE + 4) | 0])
  })
})

test('x0 stays zero', () => {
  const iss = boot('addi zero, zero, 5\njal zero, next\nnext: lw zero, 0(a1)\n.data\n.word 7', { 11: BUF })
  for (let i = 0; i < 3; i++) {
    iss.step()
    expect(iss.regs[0]).toBe(0)
    expect(iss.commit.rd).toBe(0)
  }
})

test('fence does nothing', () => {
  const iss = boot('fence\n.word 0x8330000f\n.word 0x0ff0808f')
  for (let i = 1; i <= 3; i++) {
    iss.step()
    expect([iss.halt, iss.pc, iss.regs.every((r) => r === 0)]).toEqual([null, BASE + 4 * i, true])
  }
})

describe('halting', () => {
  test('ecall with a7 = 93 exits with a0 and commits', () => {
    const iss = boot('li a0, 3\nli a7, 93\necall\nli a0, 9')
    expect(iss.run(100)).toEqual({ kind: 'exit', code: 3 })
    expect(iss.instret).toBe(3)
    iss.step()
    expect([iss.instret, iss.regs[10]]).toEqual([3, 3])
  })

  test.each([
    ['ebreak', 0, /EBREAK/],
    ['ecall', 0, /ECALL with a7 = 0/],
    ['.word 0', 0, /illegal instruction 0x00000000/],
    ['jal a0, 0x80000006', 0, /misaligned address 0x80000006/],
    ['jalr a0, 2(zero)', 0, /misaligned address 0x00000002/],
    ['beq zero, zero, 0x80000006', 0, /misaligned address 0x80000006/],
    ['nop\nbne zero, zero, 0x80000006', 8, /illegal/], // not taken: runs on into empty memory
  ])('%s stops with an error and does not commit', (source, offset, reason) => {
    const iss = boot(source)
    expect(iss.run(100)).toEqual({ kind: 'error', pc: BASE + offset, reason: expect.stringMatching(reason) })
    expect(iss.pc).toBe(BASE + offset)
    expect(iss.instret).toBe(offset / 4)
    expect(iss.regs[10]).toBe(0)
  })

  test('an infinite loop reaches the limit instead of hanging', () => {
    const iss = boot('x: j x')
    expect(iss.run(1000)).toBeNull()
    expect(iss.instret).toBe(1000)
  })
})

test('runs a real program: recursive fib(15) with a stack', () => {
  const iss = boot(`
      la   sp, stack_top
      li   a0, 15
      call fib
      li   a7, 93
      ecall
    fib:
      li   t0, 2
      blt  a0, t0, done
      addi sp, sp, -12
      sw   ra, 0(sp)
      sw   s0, 4(sp)
      sw   a0, 8(sp)
      addi a0, a0, -1
      call fib
      mv   s0, a0
      lw   a0, 8(sp)
      addi a0, a0, -2
      call fib
      add  a0, a0, s0
      lw   ra, 0(sp)
      lw   s0, 4(sp)
      addi sp, sp, 12
    done:
      ret
    .data
      .space 1024
    stack_top:`)
  expect(iss.run(1_000_000)).toEqual({ kind: 'exit', code: 610 })
})
