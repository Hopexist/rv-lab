import { readFileSync, readdirSync } from 'node:fs'
import { expect, test } from 'vitest'
import { parseElf } from '../../src/core/asm/elf.ts'
import { Iss } from '../../src/core/iss/iss.ts'
import { Memory } from '../../src/core/memory.ts'

const DIR = new URL('../elf/', import.meta.url)
const files = readdirSync(DIR).filter((name) => name.endsWith('.elf'))

test('all 51 official binaries are present', () => {
  expect(files.filter((name) => name.startsWith('rv32ui-'))).toHaveLength(43)
  expect(files.filter((name) => name.startsWith('rv32um-'))).toHaveLength(8)
})

test.each(files)('%s passes on the ISS', (name) => {
  const elf = parseElf(readFileSync(new URL(name, DIR)))
  expect(elf.tohost).toBeDefined()
  const memory = new Memory()
  for (const { base, data } of elf.segments) memory.write(base, data)
  // A failure code is (failing test number << 1) | 1.
  expect(new Iss(memory, elf.entry, elf.tohost).run(100_000)).toEqual({ kind: 'exit', code: 0 })
})
