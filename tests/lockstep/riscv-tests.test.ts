import { readFileSync, readdirSync } from 'node:fs'
import { expect, test } from 'vitest'
import { parseElf } from '../../src/core/asm/elf.ts'
import { lockstep } from '../helpers.ts'

const DIR = new URL('../elf/', import.meta.url)
const files = readdirSync(DIR).filter((name) => name.endsWith('.elf'))

test('all 51 official binaries are present', () => {
  expect(files).toHaveLength(51)
})

test.each(files)('%s passes in lockstep', (name) => {
  const elf = parseElf(readFileSync(new URL(name, DIR)))
  for (const frontEndDepth of [0, 1, 15]) {
    expect(lockstep(elf, { frontEndDepth }).halt).toEqual({ kind: 'exit', code: 0 })
  }
})
