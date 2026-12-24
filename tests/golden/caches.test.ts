import { expect, test } from 'vitest'
import { defaultCaches, type CacheHierarchyConfig } from '../../src/core/config.ts'
import { load } from '../helpers.ts'

// Default caches unless noted, cold, always-not-taken, no BTB, F = 0. .text and .data are 64-byte aligned.
// An L2 hit adds 10 cycles; going to memory adds 10 + 100 = 110. 16 instructions fit in a line.
// Every program starts with one 110-cycle I-miss.
const nops = (n: number) => 'nop\n'.repeat(n)
const SP = 0x80100000

const GOLDEN: [string, string, number, { icache: number; dcache: number }, Partial<CacheHierarchyConfig>?][] = [
  ['PLAN.md 2.6: 7 addi, ecall', 'addi a1, zero, 1\n'.repeat(7) + 'ecall', 12 + 10 + 100, { icache: 110, dcache: 0 }],
  ['a load that misses everywhere', 'lw a1, 0(sp)\necall', 2 + 4 + 110 + 110, { icache: 110, dcache: 110 }],
  ['a second load from the same line hits', 'lw a1, 0(sp)\nlw a1, 60(sp)\necall', 3 + 4 + 110 + 110, { icache: 110, dcache: 110 }],
  ['a store allocates, so a later load hits', 'sw a1, 0(sp)\nlw a1, 4(sp)\necall', 3 + 4 + 110 + 110, { icache: 110, dcache: 110 }],
  ['back to a line pushed out of a one-line L1D: L2 hit', 'lw a1, 0(sp)\nlw a1, 64(sp)\nlw a1, 0(sp)\necall',
    4 + 4 + 110 + 110 + 110 + 10, { icache: 110, dcache: 230 }, { l1d: { size: 64, ways: 1, replacement: 'lru' } }],
  ['a dirty eviction costs nothing', 'sw a1, 0(sp)\nlw a1, 64(sp)\necall',
    3 + 4 + 110 + 110 + 110, { icache: 110, dcache: 220 }, { l1d: { size: 64, ways: 1, replacement: 'lru' } }],
  ['a load across two cold lines: miss, 1, miss', 'lw a1, 62(sp)\necall', 2 + 4 + 110 + 110 + 1 + 110, { icache: 110, dcache: 221 }],
  ['a load across two warm lines costs 1', 'lw a1, 62(sp)\nlw a1, 62(sp)\necall', 3 + 4 + 110 + 221 + 1, { icache: 110, dcache: 222 }],
  ['a write-through store miss does not allocate or stall', 'sw a1, 0(sp)\nlw a1, 0(sp)\necall',
    3 + 4 + 110 + 110, { icache: 110, dcache: 110 }, { writePolicy: 'write-through' }],
  // Instruction 13 reaches MEM in the cycle X that instruction 16 (a new line) reaches IF. The tie goes to the
  // D-cache: it is done at X + 110, then the I-miss runs to X + 220. 110 bubbles from each.
  ['D-miss and I-miss in the same cycle', nops(13) + 'lw a1, 0(sp)\n' + nops(2) + 'ecall', 17 + 4 + 110 + 220, { icache: 220, dcache: 110 }],
  // One later, the I-miss asks first, at X. The load asks at X + 1 but starts at X + 110 and ends at X + 220, so MEM
  // stalls for 219 cycles. Only the bubble made in cycle X is the I-cache's; after that everything is frozen.
  ['I-miss one cycle before a D-miss', nops(14) + 'lw a1, 0(sp)\n' + nops(1) + 'ecall', 17 + 4 + 110 + 220, { icache: 111, dcache: 219 }],
  // Instruction 14 is a taken branch, so instruction 16 is fetched on the wrong path in the cycle Y it resolves.
  // Its target is in the first line, which is present: the pending miss does not hold it up. N = 3, two mispredicts.
  ['wrong-path I-miss, target hits', 'beq x0, x0, A\nE: ecall\n' + nops(12) + 'A: beq x0, x0, E\n' + nops(8), 3 + 4 + 110 + 4, { icache: 110, dcache: 0 }],
  // Same, but the target is in the line being fetched: it arrives at Y + 110 and the fetch started at Y + 1.
  ['wrong-path I-miss, target in the same line', 'beq x0, x0, A\n' + nops(13) + 'A: beq x0, x0, E\n' + nops(4) + 'E: ecall', 3 + 4 + 110 + 4 + 109, { icache: 219, dcache: 0 }],
  // Same, but the target is in a third line: it waits for the port until Y + 110, then takes 110 more.
  ['wrong-path I-miss, target misses too', 'beq x0, x0, A\n' + nops(13) + 'A: beq x0, x0, E\n' + nops(20) + 'E: ecall', 3 + 4 + 110 + 4 + 219, { icache: 329, dcache: 0 }],
]

test.each(GOLDEN)('%s', (_, source, cycles, causes, caches = {}) => {
  const p = load(source, { caches: { ...defaultCaches, ...caches } }, { 17: 93, 2: SP })
  expect(p.run()).toMatchObject({ kind: 'exit' })
  expect(p.cpiStack()).toMatchObject(causes)
  expect(p.cycle).toBe(cycles)
})

test('a wrong-path I-miss fills the cache', () => {
  // As 'target hits' above, but the program stays in the first line for longer than the miss takes, then
  // moves into the second line, which must now be there.
  const p = load(
    'beq x0, x0, A\nE: li a0, 40\nloop: addi a0, a0, -1\nbnez a0, loop\nj B\n' + nops(9) + 'A: beq x0, x0, E\n' + nops(5) + 'B: ecall',
    { caches: defaultCaches }, { 17: 93 })
  p.run()
  expect(p.cpiStack().icache).toBe(110)
  expect(p.caches?.l1i.stats.misses).toBe(2)
})

test('dirty evictions are counted', () => {
  const l1d = { size: 64, ways: 1, replacement: 'lru' } as const
  const p = load('sw a1, 0(sp)\nlw a1, 64(sp)\nlw a1, 128(sp)\necall', { caches: { ...defaultCaches, l1d } }, { 17: 93, 2: SP })
  p.run()
  expect(p.caches?.l1d.stats).toMatchObject({ misses: 3, evictions: 2, writebacks: 1 })
})
