import { expect, test } from 'vitest'
import { defaultCaches, type Replacement } from '../../src/core/config.ts'
import { tinyCaches } from '../helpers.ts'
import { fuzz } from './run.ts'

const POLICIES: Replacement[] = ['lru', 'plru', 'fifo', 'random']

test('4,000 random programs match the ISS with write-through caches of every policy and size', { timeout: 300_000 }, () => {
  const totals = fuzz(20_001, 4_000, (seed) => {
    const base = seed % 3 === 0 ? defaultCaches : tinyCaches
    const replacement = POLICIES[seed % 4] as Replacement
    const { l1i, l1d, l2 } = base
    return {
      frontEndDepth: [0, 3, 10][(seed >> 2) % 3] as number,
      caches: {
        ...base, seed, writePolicy: 'write-through',
        l1i: { ...l1i, replacement }, l1d: { ...l1d, replacement }, l2: { ...l2, replacement },
      },
    }
  })
  expect(totals.programs).toBe(4_000)
})
