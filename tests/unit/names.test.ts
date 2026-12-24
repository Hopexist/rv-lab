import { expect, test } from 'vitest'
import { percent } from '../../src/ui/names.ts'

test('a percentage never rounds up to all or down to none', () => {
  expect([percent(1, 2), percent(7, 7), percent(0, 7), percent(0, 0)]).toEqual(['50.0%', '100.0%', '0.0%', '–'])
  expect([percent(197_864, 197_871), percent(1, 1_000_000)]).toEqual(['>99.9%', '<0.1%'])
})
