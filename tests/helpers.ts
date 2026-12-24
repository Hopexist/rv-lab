import { assemble, type Program } from '../src/core/asm/assembler.ts'
import { defaultConfig, type CacheHierarchyConfig, type MachineConfig } from '../src/core/config.ts'
import { disassemble, hex32 } from '../src/core/isa/disasm.ts'
import { Iss } from '../src/core/iss/iss.ts'
import { Memory } from '../src/core/memory.ts'
import { Pipeline } from '../src/core/pipeline/pipeline.ts'

export interface Image {
  entry: number
  segments: { base: number; data: Uint8Array }[]
  tohost?: number | undefined
}

/** A tight limit, so a bug that loops for ever fails in seconds. */
const testConfig: MachineConfig = { ...defaultConfig, maxCycles: 300_000 }

/** Lines of one word and caches of a few lines: almost everything misses, and most misaligned accesses cross a line. */
export const tinyCaches: CacheHierarchyConfig = {
  line: 4,
  l1i: { size: 8, ways: 1, replacement: 'lru' },
  l1d: { size: 8, ways: 2, replacement: 'lru' },
  l2: { size: 32, ways: 2, replacement: 'lru' },
  l2Latency: 3,
  memoryLatency: 7,
  writePolicy: 'write-back',
  seed: 1,
}

export const imageOf = (program: Program, tohost?: number): Image =>
  ({ entry: program.entry, segments: [program.text, program.data], tohost })

export function memoryOf(image: Image): Memory {
  const memory = new Memory()
  for (const { base, data } of image.segments) memory.write(base, data)
  return memory
}

export function load(source: string, config: Partial<MachineConfig> = {}, regs: Record<number, number> = {}, tohost?: number) {
  const image = imageOf(assemble(source), tohost)
  const pipeline = new Pipeline(memoryOf(image), image.entry, { ...testConfig, ...config }, tohost)
  for (const [r, value] of Object.entries(regs)) pipeline.regs[Number(r)] = value
  return pipeline
}

/**
 * Runs the pipeline with the ISS in step and throws at the first difference.
 * Returns the finished pipeline.
 */
export function lockstep(image: Image, config: Partial<MachineConfig> = {}): Pipeline {
  const p = new Pipeline(memoryOf(image), image.entry, { ...testConfig, ...config }, image.tohost)
  const iss = new Iss(memoryOf(image), image.entry, image.tohost)
  const { maxCycles } = p.config
  while (!p.halt && p.cycle < maxCycles) {
    if (!p.tick()) continue
    const pc = iss.pc
    iss.csrs.cycle = p.cycle // the one value the ISS cannot know
    iss.step()
    const a = p.commit
    const b = iss.commit
    if (
      a.pc !== b.pc || a.rd !== b.rd || a.value !== b.value || a.trap !== b.trap ||
      a.memSize !== b.memSize || a.memAddr !== b.memAddr || a.memValue !== b.memValue
    ) {
      throw new Error(
        `cycle ${p.cycle}: ${hex32(pc)} ${disassemble(iss.memory.load32(pc), pc)}\n` +
        `pipeline ${JSON.stringify(a)}\n     iss ${JSON.stringify(b)}`,
      )
    }
  }
  if (!p.halt) throw new Error(`no halt after ${maxCycles} cycles`)
  // A program that ends in an unhandled trap commits nothing for it, so let the ISS reach it too.
  if (p.halt.kind === 'error') iss.step()
  const state = (x: Pipeline | Iss) =>
    JSON.stringify([x.halt, [...x.regs], x.csrs.mtvec, x.csrs.mepc, x.csrs.mcause])
  if (state(p) !== state(iss)) throw new Error(`final state differs\npipeline ${state(p)}\n     iss ${state(iss)}`)
  const difference = p.memory.firstDifference(iss.memory)
  if (difference !== undefined) throw new Error(`final memory differs at ${hex32(difference)}`)
  if (p.retired !== iss.instret || p.traps !== iss.traps) throw new Error('retired or trap counts differ')
  return p
}
