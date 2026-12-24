import { readFileSync, readdirSync } from 'node:fs'
import { expect, test } from 'vitest'
import { parseElf } from '../../src/core/asm/elf.ts'
import { defaultCaches } from '../../src/core/config.ts'
import { lockstep, tinyCaches } from '../helpers.ts'

const DIR = new URL('../elf/', import.meta.url)
const files = readdirSync(DIR).filter((name) => name.endsWith('.elf'))

test('all 51 official binaries are present', () => {
  expect(files).toHaveLength(51)
})

test.each(files)('%s passes in lockstep', (name) => {
  const elf = parseElf(readFileSync(new URL(name, DIR)))
  for (const frontEndDepth of [0, 1, 15]) {
    for (const caches of [null, defaultCaches, tinyCaches]) {
      expect(lockstep(elf, { frontEndDepth, caches }).halt).toEqual({ kind: 'exit', code: 0 })
    }
  }
})
