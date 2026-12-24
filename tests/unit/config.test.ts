import { expect, test } from 'vitest'
import { defaultCaches, defaultConfig, validateConfig, type MachineConfig } from '../../src/core/config.ts'

const config = (over: Partial<MachineConfig>): MachineConfig => ({ ...defaultConfig, ...over })

test('the defaults are valid, with and without caches', () => {
  expect(() => { validateConfig(defaultConfig) }).not.toThrow()
  expect(() => { validateConfig(config({ caches: defaultCaches })) }).not.toThrow()
})

test.each<[string, Partial<MachineConfig>, RegExp]>([
  ['depth above 15', { frontEndDepth: 16 }, /frontEndDepth/],
  ['fractional depth', { frontEndDepth: 1.5 }, /frontEndDepth/],
  ['zero cycles', { maxCycles: 0 }, /maxCycles/],
  ['line of 48 bytes', { caches: { ...defaultCaches, line: 48 } }, /line/],
  ['size not a power of two', { caches: { ...defaultCaches, l1d: { ...defaultCaches.l1d, size: 3000 } } }, /l1d size/],
  ['more ways than lines', { caches: { ...defaultCaches, l1i: { size: 64, ways: 2, replacement: 'lru' } } }, /l1i/],
  ['unknown policy', { caches: { ...defaultCaches, l2: { ...defaultCaches.l2, replacement: 'mru' as never } } }, /l2 replacement/],
  ['unknown predictor', { predictor: { kind: 'oracle' as never, bytes: 1024 } }, /predictor/],
  ['predictor budget not a power of two', { predictor: { kind: 'gshare', bytes: 3000 } }, /predictor budget/],
  ['BTB with more ways than entries', { btb: { entries: 4, ways: 8 } }, /btb ways/],
  ['huge RAS', { ras: 1000 }, /ras/],
  ['negative latency', { caches: { ...defaultCaches, memoryLatency: -1 } }, /memoryLatency/],
])('rejects %s', (_, over, message) => {
  expect(() => { validateConfig(config(over)) }).toThrow(message)
})
