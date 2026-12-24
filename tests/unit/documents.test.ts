import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { DOCUMENTS, fill } from '../../bench/tables.ts'

test.each(DOCUMENTS)('the tables in %s match bench/results', (url) => {
  const text = readFileSync(url, 'utf8').replaceAll('\r\n', '\n')
  expect(text).toMatch(/<!-- table:/)
  expect(fill(text)).toBe(text)
})

test('what the findings say about winners is still true', () => {
  const { rows } = JSON.parse(readFileSync(new URL('../../bench/results/accuracy.json', import.meta.url), 'utf8')) as
    { rows: { kernel: string; predictor: string; mpki: number }[] }
  const mpki = (kernel: string, predictor: string) => rows.find((r) => r.kernel === kernel && r.predictor === predictor)?.mpki as number
  const kernels = [...new Set(rows.map((r) => r.kernel))]
  const mean = (predictor: string) => kernels.reduce((sum, k) => sum + mpki(k, predictor), 0)
  const order = ['tage', 'tournament', 'perceptron', 'gshare', 'local', 'bimodal', 'one-bit', 'btfn', 'not-taken']
  expect([...order].sort((a, b) => mean(a) - mean(b))).toEqual(order)
  for (const kernel of ['lfsr', 'binary-search', 'quicksort-random']) {
    for (const p of order) expect(mpki(kernel, p), `${p} on ${kernel}`).toBeGreaterThan(0.9 * mpki(kernel, 'bimodal'))
  }
  for (const kernel of ['crc32', 'binary-search']) expect(mpki(kernel, 'perceptron')).toBeLessThan(mpki(kernel, 'tage'))
  expect(kernels.filter((k) => mpki(k, 'bimodal') < mpki(k, 'tage'))).toEqual(expect.arrayContaining(['crc32', 'binary-search', 'sieve', 'interpreter']))
  expect(mpki('interpreter', 'bimodal')).toBeLessThan(mpki('interpreter', 'perceptron'))
  expect(mpki('correlated', 'perceptron')).toBeGreaterThanOrEqual(mpki('correlated', 'bimodal'))
})

test.each(DOCUMENTS)('%s says what the speedup is measured against', (url) => {
  const paragraphs = readFileSync(url, 'utf8').replaceAll('\r\n', '\n').split('\n\n')
  for (const p of paragraphs.filter((text) => text.includes('<!-- =speedup'))) {
    expect(p).toMatch(/not.taken/)
    expect(p).toContain('<!-- =stages -->')
    expect(p).toContain('<!-- =programs -->')
  }
  expect(paragraphs.join('\n')).not.toMatch(/no prediction/)
})
