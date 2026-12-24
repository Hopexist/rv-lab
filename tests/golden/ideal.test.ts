import { expect, test } from 'vitest'
import { load } from '../helpers.ts'

// Ideal caches, always-not-taken, no BTB. a7 is preset to 93, so `ecall` is the halting kind.
// cycles = N + T + 4 + F + bubbles (PLAN.md 2.1). T, the number of trapped instructions, is 0 unless noted.
const addis = 'addi a1, zero, 1\naddi a2, zero, 2\naddi a3, zero, 3\naddi a4, zero, 4\naddi a5, zero, 5\naddi a6, zero, 6\naddi t0, zero, 7\necall'

const GOLDEN: [string, string, number, number][] = [
  // PLAN.md 2.6
  ['7 independent addi, ecall', addis, 0, 8 + 4],
  ['load-use', 'lw a1, 0(sp)\nadd a2, a1, a1\necall', 0, 3 + 4 + 1],
  ['taken beq over one', 'beq x0, x0, L\nnop\nL: ecall', 0, 2 + 4 + 2],
  ['taken beq over one, F = 3', 'beq x0, x0, L\nnop\nL: ecall', 3, 2 + 4 + 3 + 5],
  ['jal over one', 'jal L\nnop\nL: ecall', 0, 2 + 4 + 1],
  ['mul', 'mul a1, a2, a3\necall', 0, 2 + 4 + 2],
  ['div', 'div a1, a2, a3\necall', 0, 2 + 4 + 31],
  // The rest of the table in 2.1
  ['ALU result used at once', 'addi a1, zero, 1\nadd a2, a1, a1\nadd a3, a2, a1\necall', 0, 4 + 4],
  ['load used as store data costs 1', 'lw a1, 0(sp)\nsw a1, 4(sp)\necall', 0, 3 + 4 + 1],
  ['load used as store address costs 1', 'lw a1, 0(sp)\nsw a2, 4(a1)\necall', 0, 3 + 4 + 1],
  ['load used one later costs 0', 'lw a1, 0(sp)\nnop\nadd a2, a1, a1\necall', 0, 4 + 4],
  ['load into x0 creates no hazard', 'lw x0, 0(sp)\nadd a2, x0, x0\necall', 0, 3 + 4],
  ['lui after a load has no source to wait for', 'lw a1, 0(sp)\nlui a2, 0x58\necall', 0, 3 + 4],
  ['not-taken branch', 'bne x0, x0, L\nL: ecall', 0, 2 + 4],
  ['jal, F = 3', 'jal L\nnop\nL: ecall', 3, 2 + 4 + 3 + 4],
  ['jalr resolves in EX', 'la t0, L\njr t0\nnop\nL: ecall', 0, 4 + 4 + 2],
  ['mul result forwarded', 'mul a1, a2, a3\nadd a4, a1, a1\necall', 0, 3 + 4 + 2],
  ['two muls do not overlap', 'mul a1, a2, a3\nmul a4, a1, a1\necall', 0, 3 + 4 + 4],
  ['load, mul: 1 load-use + 2 muldiv', 'lw a1, 0(sp)\nmul a2, a1, a1\necall', 0, 3 + 4 + 1 + 2],
  ['load, dependent taken branch: 1 + 2', 'lw a1, 0(sp)\nbeq a1, x0, L\nnop\nL: ecall', 0, 3 + 4 + 1 + 2],
  ['fence is a nop', 'fence\necall', 0, 2 + 4],
  ['fence.i serializes', 'fence.i\necall', 0, 2 + 4 + 4],
  ['csr serializes, F = 3', 'csrr a1, mcause\necall', 3, 2 + 4 + 3 + 7],
  ['front-end depth only adds to startup', addis, 15, 8 + 4 + 15],
]

test.each(GOLDEN)('%s', (_, source, frontEndDepth, cycles) => {
  const p = load(source, { frontEndDepth }, { 17: 93, 2: 0x80100000 })
  expect(p.run()).toMatchObject({ kind: 'exit' })
  expect(p.cycle).toBe(cycles)
})

test('a trapping instruction costs 4 + F, takes a slot and is not retired', () => {
  // Retired (N = 8): la (2), csrw, then in the handler csrr, addi, csrw, mret, and finally the store to tohost.
  // Trapped (T = 1): ebreak. Serializing: csrw, ebreak, csrr, csrw, mret = 5 * (4 + F). The csrr result is used
  // by addi, which was refetched after it, so there is no further stall.
  const source = `
      la   t0, handler
      csrw mtvec, t0
      ebreak
      sw   a0, 0(sp)
    handler:
      csrr t1, mepc
      addi t1, t1, 4
      csrw mepc, t1
      mret`
  for (const F of [0, 3]) {
    const p = load(source, { frontEndDepth: F }, { 2: 0x80100000, 10: 1 }, 0x80100000)
    expect(p.run()).toEqual({ kind: 'exit', code: 0 })
    expect([p.retired, p.traps]).toEqual([8, 1])
    expect(p.cycle).toBe(8 + 1 + 4 + F + 5 * (4 + F))
    // The trapping instruction's own slot is charged to serialize too.
    expect(p.cpiStack()).toMatchObject({ base: 8, startup: 4 + F, serialize: 1 + 5 * (4 + F) })
  }
})

test('the cycle CSR reads the cycle in which it commits', () => {
  // csrr commits in cycle 5; after the 4-cycle flush the second one commits in cycle 10; the difference is 5.
  const p = load('rdcycle a1\nrdcycle a2\nsub a0, a2, a1\necall', {}, { 17: 93 })
  expect(p.run()).toEqual({ kind: 'exit', code: 5 })
  expect([p.regs[11], p.regs[12]]).toEqual([5, 10])
})

test('each cause is charged what the contract says', () => {
  const p = load(
    'lw a1, 0(sp)\nadd a1, a1, a1\nmul a2, a1, a1\nbeq x0, x0, A\nnop\nA: jal B\nnop\nB: fence.i\necall',
    { frontEndDepth: 2 }, { 17: 93, 2: 0x80100000 })
  p.run()
  // N = lw, add, mul, beq, jal, fence.i, ecall
  expect(p.cpiStack()).toEqual({
    base: 7, startup: 6, 'load-use': 1, muldiv: 2, mispredict: 4, 'id-redirect': 3, icache: 0, dcache: 0, serialize: 6,
  })
  expect(p.cycle).toBe(29)
})
