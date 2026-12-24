// Public entry point of the simulator.
export { AssemblerError, assemble, type Diagnostic, type Program } from './asm/assembler.ts'
export { ElfError, parseElf, type ElfImage } from './asm/elf.ts'
export { disassemble } from './isa/disasm.ts'
export type { Commit, Halt } from './commit.ts'
export { defaultConfig, validateConfig, type MachineConfig } from './config.ts'
export { Iss } from './iss/iss.ts'
export { Memory } from './memory.ts'
export { CAUSES, Pipeline, type CpiCause } from './pipeline/pipeline.ts'
