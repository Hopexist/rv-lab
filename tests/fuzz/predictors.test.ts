import { expect, test } from 'vitest'
import { defaultCaches, PREDICTORS, type PredictorKind } from '../../src/core/config.ts'
import { tinyCaches } from '../helpers.ts'
import { fuzz } from './run.ts'

test('6,000 random programs match the ISS under every predictor, BTB, RAS, depth and cache', { timeout: 300_000 }, () => {
  const pick = <T>(list: readonly T[], n: number) => list[n % list.length] as T
  const totals = fuzz(40_001, 6_000, (seed) => ({
    predictor: { kind: pick<PredictorKind>(PREDICTORS, seed), bytes: 1024 },
    frontEndDepth: pick([0, 3, 15], seed >> 1),
    btb: pick([null, 'ideal', { entries: 4, ways: 1 }, { entries: 64, ways: 4 }] as const, seed >> 2),
    ras: pick([0, 1, 2, 16], seed >> 3),
    caches: pick([null, defaultCaches, tinyCaches], seed >> 4),
  }))
  expect(totals.programs).toBe(6_000)
})
