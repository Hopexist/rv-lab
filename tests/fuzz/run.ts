import { assemble } from '../../src/core/asm/assembler.ts'
import type { MachineConfig } from '../../src/core/config.ts'
import { imageOf, lockstep } from '../helpers.ts'
import { generate } from './generate.ts'

/** Runs seeds first..first+count-1 in lockstep. Returns totals so a test can check the programs did something. */
export function fuzz(first: number, count: number, config: (seed: number) => Partial<MachineConfig>) {
  const totals = { programs: 0, retired: 0, traps: 0, cycles: 0 }
  for (let seed = first; seed < first + count; seed++) {
    const program = assemble(generate(seed))
    try {
      const p = lockstep(imageOf(program, program.symbols.get('tohost')), { maxCycles: 200_000, ...config(seed) })
      if (p.halt?.kind !== 'exit' || p.halt.code !== 0) throw new Error(`ended with ${JSON.stringify(p.halt)}`)
      totals.programs++
      totals.retired += p.retired
      totals.traps += p.traps
      totals.cycles += p.cycle
    } catch (e) {
      throw new Error(`seed ${seed}: ${(e as Error).message}`, { cause: e })
    }
  }
  return totals
}
