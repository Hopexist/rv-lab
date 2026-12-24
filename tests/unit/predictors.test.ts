import { describe, expect, test } from 'vitest'
import { PREDICTORS, type PredictorKind } from '../../src/core/config.ts'
import { createPredictor, fold } from '../../src/core/predictor/directions.ts'
import { Rng } from '../../src/core/rng.ts'

const KIB = 1024

/** Runs one branch through `outcomes` and returns which predictions were wrong. History is updated in order. */
function wrong(kind: PredictorKind, outcomes: boolean[], backward = true, bytes = 4 * KIB, pc = 0x80000040) {
  const p = createPredictor(kind, bytes)
  let [lo, hi] = [0, 0]
  return outcomes.map((taken) => {
    const miss = p.predict(pc, lo, hi, backward) !== taken
    p.update(pc, lo, hi, taken)
    hi = (hi << 1) | (lo >>> 31)
    lo = (lo << 1) | (taken ? 1 : 0)
    return miss
  })
}
const count = (list: boolean[]) => list.filter(Boolean).length
const repeat = (pattern: string, times: number) => [...pattern.repeat(times)].map((c) => c === 'T')

describe('a loop of 10 iterations, visited 200 times, counted over the last 100 visits', () => {
  const settled = (kind: PredictorKind, backward = true) =>
    count(wrong(kind, repeat('TTTTTTTTTN', 200), backward).slice(1000)) / 100
  test.each<[PredictorKind, number]>([
    ['not-taken', 9], ['btfn', 1], ['one-bit', 2], ['bimodal', 1], ['local', 0], ['gshare', 0], ['perceptron', 0], ['tage', 0],
    ['tournament', 0],
  ])('%s settles at %d mispredicts per visit', (kind, expected) => {
    expect(settled(kind)).toBe(expected)
  })
  test('BTFN predicts a forward branch not taken', () => {
    expect(settled('btfn', false)).toBe(9)
  })
})

test('what each history can learn', () => {
  const late = (kind: PredictorKind, pattern: string) => count(wrong(kind, repeat(pattern, 400)).slice(-pattern.length * 50))
  // Alternating: one bit is always wrong, a two-bit counter is wrong half the time or always, history learns it.
  expect(late('one-bit', 'TN')).toBe(100)
  expect(late('local', 'TN')).toBe(0)
  expect(late('gshare', 'TN')).toBe(0)
  // Period 40 with a single exit is longer than gshare's 14 bits can see, but inside TAGE's longest history.
  const long = 'T'.repeat(39) + 'N'
  expect(late('gshare', long)).toBe(50)
  expect(late('tage', long)).toBe(0)
})

test('a perceptron learns AND but not XOR of two history bits; gshare learns both', () => {
  // Two random branches, then one that depends on them. All share a history register.
  const run = (kind: PredictorKind, f: (a: boolean, b: boolean) => boolean) => {
    const p = createPredictor(kind, 4 * KIB)
    let [state, lo, hi, misses] = [12345, 0, 0, 0]
    const step = (pc: number, taken: boolean) => {
      const miss = p.predict(pc, lo, hi, false) !== taken
      p.update(pc, lo, hi, taken)
      hi = (hi << 1) | (lo >>> 31)
      lo = (lo << 1) | (taken ? 1 : 0)
      return miss
    }
    for (let i = 0; i < 40_000; i++) {
      state = (Math.imul(state, 1103515245) + 12345) | 0
      const [a, b] = [(state & 0x10000) !== 0, (state & 0x400000) !== 0]
      step(0x100, a)
      step(0x104, b)
      if (step(0x108, f(a, b)) && i >= 30_000) misses++
    }
    return misses / 10_000
  }
  expect(run('perceptron', (a, b) => a && b)).toBeLessThan(0.03)
  expect(run('perceptron', (a, b) => a !== b)).toBeGreaterThan(0.3)
  expect(run('gshare', (a, b) => a !== b)).toBeLessThan(0.1)
})

test('the tournament follows whichever half is right for each branch', () => {
  // Branch 1 repeats TTTN while random branches fill the global history: only local history predicts it well.
  // Branch 2 is the opposite of the random branch just before it: only global history predicts it. (If it copied that
  // branch, both would have the same local history, and the first would teach the shared counters about the second.)
  const run = (kind: PredictorKind) => {
    const p = createPredictor(kind, 4 * KIB)
    const rng = new Rng(777)
    let [lo, hi] = [0, 0]
    const misses = [0, 0]
    const step = (pc: number, taken: boolean) => {
      const miss = p.predict(pc, lo, hi, false) !== taken
      p.update(pc, lo, hi, taken)
      hi = (hi << 1) | (lo >>> 31)
      lo = (lo << 1) | (taken ? 1 : 0)
      return miss
    }
    const random = () => rng.below(2) === 1
    for (let i = 0; i < 40_000; i++) {
      for (let k = 0; k < 6; k++) step(0x200 + k * 4, random())
      const local = step(0x300, i % 4 !== 3)
      const coin = random()
      step(0x304, coin)
      const global = step(0x308, !coin)
      if (i >= 30_000) misses.splice(0, 2, (misses[0] as number) + Number(local), (misses[1] as number) + Number(global))
    }
    return misses.map((n) => n / 10_000) as [number, number]
  }
  const [local, gshare, both] = [run('local'), run('gshare'), run('tournament')]
  expect(local[0]).toBeLessThan(0.02)
  expect(local[1]).toBeGreaterThan(0.4)
  expect(gshare[0]).toBeGreaterThan(0.1)
  expect(gshare[1]).toBeLessThan(0.3)
  expect(both[0]).toBeLessThan(0.02)
  expect(both[1]).toBeLessThan(0.35)
})

test('TAGE branches that clash in one table spread out to longer histories', () => {
  // Loops of 3, 5 and 7 iterations. The exits of the first and last share an entry of the 5-branch table at 4 KiB.
  const p = createPredictor('tage', 4 * KIB)
  let [lo, hi, misses] = [0, 0, 0]
  const step = (pc: number, taken: boolean, count: boolean) => {
    if (p.predict(pc, lo, hi, true) !== taken && count) misses++
    p.update(pc, lo, hi, taken)
    hi = (hi << 1) | (lo >>> 31)
    lo = (lo << 1) | (taken ? 1 : 0)
  }
  for (let visit = 0; visit < 2_500; visit++) {
    for (const [pc, n] of [[0x80000018, 3], [0x80000028, 5], [0x80000038, 7]] as const) {
      for (let i = 1; i <= n; i++) step(pc, i < n, visit >= 2_000)
    }
    step(0x8000003c, true, visit >= 2_000)
  }
  expect(misses).toBeLessThan(25) // 1,500 exits
})

describe('storage', () => {
  test.each<[PredictorKind, number, number]>([
    // kind, budget in KiB, bits worked out by hand
    ['not-taken', 4, 0],
    ['btfn', 4, 0],
    ['perfect', 4, 0],
    ['one-bit', 4, 32768],
    ['bimodal', 4, 16384 * 2],
    ['local', 1, 256 * 11 + 2048 * 2],
    ['local', 4, 1024 * 13 + 8192 * 2],
    ['gshare', 1, 4096 * 2 + 12],
    ['gshare', 4, 16384 * 2 + 14],
    // gshare 8192 x 2 + 13, chooser 2048 x 2, local built for 8192 bits (256 x 11 + 2048 x 2)
    ['tournament', 4, 16384 + 13 + 4096 + 2816 + 4096],
    // 124 rows of 33 eight-bit weights, 32 history bits
    ['perceptron', 4, 124 * 33 * 8 + 32],
    // base 8192 x 2, 4 tables of 256 x (3 + 2 + 9), 64 history bits, 18-bit ageing timer
    ['tage', 4, 16384 + 4 * 256 * 14 + 64 + 18],
    ['tage', 1, 4096 + 4 * 64 * 14 + 64 + 18],
  ])('%s at %d KiB uses %d bits', (kind, kib, bits) => {
    expect(createPredictor(kind, kib * KIB).storageBits).toBe(bits)
  })

  test('tables stay within budget and use most of it', () => {
    for (const kind of PREDICTORS.filter((k) => !['not-taken', 'btfn', 'perfect'].includes(k))) {
      for (const kib of [1, 4, 16, 64]) {
        const { storageBits } = createPredictor(kind, kib * KIB)
        const budget = kib * KIB * 8
        // Registers that do not scale (global history, a timer) may sit on top of a full table: at most 82 bits.
        expect([kind, kib, storageBits <= budget + 82, storageBits > budget * 0.75]).toEqual([kind, kib, true, true])
      }
    }
  })
})

test('fold xors a history of any length down to a few bits', () => {
  expect(fold(0b1011_0110, 0, 8, 4)).toBe(0b1011 ^ 0b0110)
  expect(fold(-1, -1, 5, 8)).toBe(0b11111) // only the newest 5 bits count
  expect(fold(0, 1, 33, 8)).toBe(1) // bit 32 lands on bit 0 of the fifth byte
  expect(fold(-1, -1, 32, 8)).toBe(0) // four equal bytes cancel
  expect(fold(-1, -1, 64, 10)).toBe(0b0000001111) // 6 full groups cancel, 4 bits are left
})
