import { readFileSync, readdirSync } from 'node:fs'
import { expect, test } from 'vitest'
import { assemble } from '../../src/core/asm/assembler.ts'
import { Iss } from '../../src/core/iss/iss.ts'
import { memoryOf } from '../../src/core/machine.ts'
import { imageOf } from '../helpers.ts'

const DIR = new URL('../../bench/programs/', import.meta.url)
const files = readdirSync(DIR)

test('all 13 kernels are present', () => {
  expect(files).toHaveLength(13)
})

test.each(files)('%s gets its own answer right, and can tell when it is wrong', (file) => {
  const source = readFileSync(new URL(file, DIR), 'utf8')
  const run = (text: string) => {
    const image = imageOf(assemble(text))
    const iss = new Iss(memoryOf(image), image.entry)
    return { halt: iss.run(1_000_000), instret: iss.instret }
  }
  const { halt, instret } = run(source)
  expect(halt).toEqual({ kind: 'exit', code: 0 })
  expect(instret).toBeGreaterThan(50_000)
  expect(instret).toBeLessThan(400_000)
  // Every kernel ends by comparing a0 with a1; make the comparison fail.
  expect(run(source.replace(/^check:\n/m, 'check:\n    addi a1, a1, 1\n')).halt).toEqual({ kind: 'exit', code: 1 })
})
