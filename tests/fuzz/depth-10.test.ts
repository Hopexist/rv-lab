import { expect, test } from 'vitest'
import { fuzz } from './run.ts'

test('10,000 random programs match the ISS at F = 10', { timeout: 300_000 }, () => {
  const totals = fuzz(1, 10_000, () => ({ frontEndDepth: 10 }))
  expect(totals.programs).toBe(10_000)
  expect(totals.retired).toBeGreaterThan(500_000)
  expect(totals.traps).toBeGreaterThan(5_000)
})
