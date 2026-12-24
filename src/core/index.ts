// Public entry point of the simulator.
export { AssemblerError, assemble, type Diagnostic, type Program } from './asm/assembler.ts'
export { ElfError, parseElf, type ElfImage } from './asm/elf.ts'
export { decode, newDecoded } from './isa/decode.ts'
export { disassemble } from './isa/disasm.ts'
export { Cache, LineState, type CacheStats } from './cache/cache.ts'
export { CacheHierarchy } from './cache/hierarchy.ts'
export type { Commit, Halt } from './commit.ts'
export {
  defaultCaches, defaultConfig, PREDICTORS, REPLACEMENTS, validateConfig,
  type CacheHierarchyConfig, type MachineConfig, type PredictorKind, type Replacement,
} from './config.ts'
export { Iss } from './iss/iss.ts'
export { createPipeline, type Image } from './machine.ts'
export { Memory } from './memory.ts'
export { CAUSES, Pipeline, type CpiCause } from './pipeline/pipeline.ts'
