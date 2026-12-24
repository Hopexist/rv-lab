import { expect, test } from 'vitest'
import { assemble } from '../../src/core/asm/assembler.ts'
import type { MachineConfig } from '../../src/core/config.ts'
import { createPipeline } from '../../src/core/machine.ts'
import { defaultConfig } from '../../src/core/config.ts'
import { imageOf } from '../helpers.ts'

const btb = { entries: 64, ways: 2 }
const run = (source: string, config: Partial<MachineConfig>) => {
  const p = createPipeline(imageOf(assemble(source)), { ...defaultConfig, maxCycles: 100_000, ...config })
  expect(p.run()).toMatchObject({ kind: 'exit' })
  return p
}

// N = li, li, then 3 x (addi, bnez), ecall = 9. Without bubbles: 9 + 4 + F.
const loop = 'li a7, 93\nli a0, 3\nL: addi a0, a0, -1\nbnez a0, L\necall'
const predictor = (kind: MachineConfig['predictor']['kind']) => ({ kind, bytes: 1024 })

test.each<[string, Partial<MachineConfig>, number]>([
  ['not taken: two mispredicts', { predictor: predictor('not-taken') }, 9 + 4 + 2 * 2],
  ['perfect: no bubbles', { predictor: predictor('perfect') }, 9 + 4],
  ['perfect, F = 9', { predictor: predictor('perfect'), frontEndDepth: 9 }, 9 + 4 + 9],
  // Without a BTB, ID redirects each time (1 + F). The last one is wrong, and costs 2 + F in all.
  ['BTFN without a BTB', { predictor: predictor('btfn') }, 9 + 4 + 2 * 1 + 2],
  ['BTFN without a BTB, F = 3', { predictor: predictor('btfn'), frontEndDepth: 3 }, 9 + 4 + 3 + 2 * 4 + 5],
  // The first branch misses the BTB (1), the second hits (0), the third is wrong (2).
  ['BTFN with a BTB', { predictor: predictor('btfn'), btb }, 9 + 4 + 1 + 0 + 2],
  ['BTFN with an ideal BTB', { predictor: predictor('btfn'), btb: 'ideal' }, 9 + 4 + 2],
])('%s', (_, config, cycles) => {
  expect(run(loop, config).cycle).toBe(cycles)
})

test('JAL costs 1 + F until it is in the BTB, then nothing', () => {
  // N = li, li, 3 x (addi, beqz, j) minus the last j, ecall = 11. beqz: not taken twice, then taken (2 + F).
  const source = 'li a7, 93\nli a0, 3\nL: addi a0, a0, -1\nbeqz a0, E\nj L\nE: ecall'
  expect(run(source, { btb: null }).cycle).toBe(11 + 4 + 1 + 1 + 2)
  expect(run(source, { btb }).cycle).toBe(11 + 4 + 1 + 0 + 2)
  expect(run(source, { btb: 'ideal', frontEndDepth: 2 }).cycle).toBe(11 + 4 + 2 + 4)
})

test('a branch enters the BTB when it is first taken, not before', () => {
  // N = li, j, addi, slti, beqz (not taken), j, addi, slti, beqz (taken), ecall = 10.
  // BTFN: j misses the BTB (1); the first beqz is guessed taken from ID and is wrong (2); the second j misses (1);
  // the second beqz still misses the BTB, and ID redirects it correctly (1).
  const source = 'li a7, 93\nj S\nX: ecall\nS: addi a1, a1, 1\nslti t1, a1, 2\nbeqz t1, X\nj S'
  expect(run(source, { predictor: predictor('btfn'), btb }).cycle).toBe(10 + 4 + 1 + 2 + 1 + 1)
})

// Called twice from different places, so the last target in the BTB is always wrong for the return.
const calls = 'li a7, 93\ncall f\ncall f\ncall f\necall\nf: ret'

test('returns: 2 + F without a RAS, 1 + F from ID, nothing once the BTB knows it is a return', () => {
  // N = 1 + 3 calls + 3 rets + ecall = 8. Each call is a different JAL, so each misses the BTB: 3 x 1.
  expect(run(calls, { btb: null, ras: 0 }).cycle).toBe(8 + 4 + 3 + 3 * 2)
  expect(run(calls, { btb: null, ras: 16 }).cycle).toBe(8 + 4 + 3 + 3 * 1)
  expect(run(calls, { btb, ras: 16 }).cycle).toBe(8 + 4 + 3 + 1 + 0 + 0)
  // A BTB alone predicts the previous return address: wrong every time.
  expect(run(calls, { btb, ras: 0 }).cycle).toBe(8 + 4 + 3 + 3 * 2)
  expect(run(calls, { btb: 'ideal', ras: 0 }).cycle).toBe(8 + 4)
})

test('10-iteration loop revisited in the pipeline: 1-bit costs 2 per visit, 2-bit 1, local none', () => {
  const visits = (n: number) =>
    `li a7, 93\nli s0, ${n}\nO: li a0, 10\nL: addi a0, a0, -1\nbnez a0, L\naddi s0, s0, -1\nbnez s0, O\necall`
  for (const frontEndDepth of [0, 10]) {
    const perVisit = (kind: MachineConfig['predictor']['kind']) => {
      const misses = (n: number) =>
        run(visits(n), { predictor: { kind, bytes: 4096 }, btb: 'ideal', frontEndDepth, maxCycles: 1_000_000 }).stats.branchMispredicts
      return (misses(400) - misses(300)) / 100 // steady state only
    }
    expect([perVisit('one-bit'), perVisit('bimodal'), perVisit('local'), perVisit('perfect')]).toEqual([2, 1, 0, 0])
  }
})
