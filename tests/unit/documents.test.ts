import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { DOCUMENTS, fill } from '../../bench/tables.ts'

test.each(DOCUMENTS)('the tables in %s match bench/results', (url) => {
  const text = readFileSync(url, 'utf8').replaceAll('\r\n', '\n')
  expect(text).toMatch(/<!-- table:/)
  expect(fill(text)).toBe(text)
})
