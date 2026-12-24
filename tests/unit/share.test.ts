import { expect, test } from 'vitest'
import { defaultCaches } from '../../src/core/config.ts'
import { decodeShare, encodeShare, SITE_MAX_CYCLES, siteConfig } from '../../src/ui/share.ts'

const shared = { source: 'li a0, 1 # é 漢 🙂', config: { ...siteConfig, caches: defaultCaches } }

test('a link carries the program and settings', () => {
  const link = encodeShare(shared)
  expect(link).toMatch(/^[\w-]+$/)
  expect(decodeShare(link)).toEqual(shared)
})

test('a link cannot carry a bad setting or raise the cycle limit', () => {
  const encode = (config: object) => encodeShare({ ...shared, config: { ...shared.config, ...config } })
  expect(decodeShare('')).toBeNull()
  expect(decodeShare('not a link!')).toBeNull()
  expect(decodeShare(encode({ frontEndDepth: 99 }))).toBeNull()
  expect(decodeShare(encode({ predictor: { kind: 'magic', bytes: 4096 } }))).toBeNull()
  expect(decodeShare(encode({ caches: { line: 64 } }))).toBeNull()
  expect(decodeShare(encode({ maxCycles: 2 ** 31 - 1 }))?.config.maxCycles).toBe(SITE_MAX_CYCLES)
})
