import { describe, expect, test } from 'vitest'
import { Cache } from '../../src/core/cache/cache.ts'
import type { Replacement } from '../../src/core/config.ts'

/** Plays a trace of line numbers on a cache of `sets` x `ways` lines. Returns a letter per access: h, m, or the evicted line. */
function play(replacement: Replacement, sets: number, ways: number, trace: number[]) {
  const cache = new Cache({ size: sets * ways * 64, ways, replacement }, 64, 1)
  const log = trace.map((line) => {
    if (cache.access(line, false)) return 'h'
    const before = cache.stats.evictions
    cache.fill(line, false)
    return cache.stats.evictions > before ? `m-${cache.lastEvicted}` : 'm'
  })
  return { cache, log }
}

describe('replacement, worked by hand on one 4-way set', () => {
  // Fill A=0 B=1 C=2 D=3 into ways 0..3, touch A, then miss on E=4 and F=5, then ask for A again.
  const trace = [0, 1, 2, 3, 0, 4, 5, 0]
  test('LRU evicts B, then C', () => {
    // Oldest use first: after touching A the order is B C D A; E evicts B; order C D A E; F evicts C.
    expect(play('lru', 1, 4, trace).log).toEqual(['m', 'm', 'm', 'm', 'h', 'm-1', 'm-2', 'h'])
  })
  test('FIFO evicts A although it was just used, then B', () => {
    // Fill order A B C D; E evicts A; F evicts B; A is gone, so it misses and evicts C.
    expect(play('fifo', 1, 4, trace).log).toEqual(['m', 'm', 'm', 'm', 'h', 'm-0', 'm-1', 'm-2'])
  })
  test('tree-PLRU evicts C, then B', () => {
    // Each node points away from the last use. After D the right node points at C (way 2); touching A turns the
    // root right and the left node at B. E evicts right, C, in way 2: root now left, right node at D.
    // F evicts left, B, in way 1: root now right, left node at A. A is still there.
    expect(play('plru', 1, 4, trace).log).toEqual(['m', 'm', 'm', 'm', 'h', 'm-2', 'm-1', 'h'])
  })
  test('random is repeatable, and only evicts lines that are present', () => {
    const long = Array.from({ length: 200 }, (_, i) => (i * 7) % 13)
    const a = play('random', 1, 4, long)
    expect(play('random', 1, 4, long).log).toEqual(a.log)
    const present = new Set<number>()
    long.forEach((line, i) => {
      const entry = a.log[i] as string
      expect(entry === 'h').toBe(present.has(line))
      if (entry.startsWith('m-')) expect(present.delete(Number(entry.slice(2)))).toBe(true)
      present.add(line)
      expect(present.size).toBeLessThanOrEqual(4)
    })
  })
})

test('lines map to sets by their low bits', () => {
  // 4 sets, direct-mapped: lines 1 and 5 share set 1, line 2 does not.
  expect(play('lru', 4, 1, [1, 2, 5, 2, 1]).log).toEqual(['m', 'm', 'm-1', 'h', 'm-5'])
})

test('misses split into compulsory, capacity and conflict', () => {
  // Direct-mapped, 2 sets: 0 and 2 fight over set 0, though a fully associative cache would hold both.
  expect(play('lru', 2, 1, [0, 2, 0, 2]).cache.stats).toMatchObject({ hits: 0, misses: 4, compulsory: 2, capacity: 0, conflict: 2 })
  // Fully associative, 2 lines: coming back to 0 after 1 and 2 cannot fit, whatever the mapping.
  expect(play('lru', 1, 2, [0, 1, 2, 0]).cache.stats).toMatchObject({ misses: 4, compulsory: 3, capacity: 1, conflict: 0 })
})

test('dirty lines are written back once, clean ones are not', () => {
  const cache = new Cache({ size: 64, ways: 1, replacement: 'lru' }, 64, 1)
  expect(cache.access(0, true)).toBe(false)
  expect(cache.fill(0, true)).toBe(-1)
  expect(cache.fill(1, false)).toBe(0) // returns the dirty line it pushed out
  expect(cache.fill(2, false)).toBe(-1)
  expect(cache.access(2, true)).toBe(true) // a write hit makes it dirty
  expect(cache.fill(3, false)).toBe(2)
  expect(cache.stats).toMatchObject({ evictions: 3, writebacks: 2 })
})
