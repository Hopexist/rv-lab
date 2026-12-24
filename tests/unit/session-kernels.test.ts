import { readFileSync, readdirSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { assemble } from '../../src/core/asm/assembler.ts'
import { defaultCaches, defaultConfig, type MachineConfig } from '../../src/core/config.ts'
import { createPipeline } from '../../src/core/machine.ts'
import { Session } from '../../src/worker/session.ts'
import { imageOf } from '../helpers.ts'

/** The site must count exactly the cycles that the benchmark runner counts. */

const kernel = (name: string) => readFileSync(new URL(`../../bench/programs/${name}`, import.meta.url), 'utf8')
const kernels = readdirSync(new URL('../../bench/programs/', import.meta.url))
const full: MachineConfig = {
  ...defaultConfig, frontEndDepth: 3, caches: defaultCaches,
  predictor: { kind: 'tage', bytes: 1024 }, btb: { entries: 64, ways: 2 }, ras: 8,
}
const open = (source: string, config = full) => {
  const { session } = Session.load(source, config)
  if (!session) throw new Error('did not assemble')
  return session
}

test.each(kernels)('%s takes the same cycles in a session as in a plain run', (file) => {
  const plain = createPipeline(imageOf(assemble(kernel(file))), full)
  plain.run()
  const session = open(kernel(file))
  session.step(100_000_000)
  const { cycle, retired, stack, stats, halt } = session.view()
  expect(halt).toEqual({ kind: 'exit', code: 0 })
  expect({ cycle, retired, stack, stats }).toEqual({
    cycle: plain.cycle, retired: plain.retired, stack: plain.cpiStack(), stats: plain.stats,
  })
})

describe('benchmark results', () => {
  const { rows } = JSON.parse(readFileSync(new URL('../../bench/results/cpi-stacks.json', import.meta.url), 'utf8')) as {
    rows: { kernel: string; predictor: 'tage'; frontEndDepth: number; cycles: number; mpki: number }[]
  }
  test.each(rows.filter((r) => r.predictor === 'tage'))('$kernel in a session matches the committed result', (row) => {
    const session = open(kernel(`${row.kernel}.s`), {
      ...full, frontEndDepth: row.frontEndDepth, predictor: { kind: row.predictor, bytes: 4096 },
      btb: { entries: 512, ways: 4 }, ras: 16,
    })
    session.step(100_000_000)
    expect(session.view().cycle).toBe(row.cycles)
  })
})
