import type { MachineConfig } from './config.ts'
import { Iss } from './iss/iss.ts'
import { Memory } from './memory.ts'
import { Pipeline } from './pipeline/pipeline.ts'

/** A program ready to load. */
export interface Image {
  entry: number
  segments: { base: number; data: Uint8Array }[]
  tohost?: number | undefined
}

export function memoryOf(image: Image): Memory {
  const memory = new Memory()
  for (const { base, data } of image.segments) memory.write(base, data)
  return memory
}

/** Address of every instruction the program executes, for predictors that are allowed to know the future. */
export function traceOf(image: Image, limit: number): Uint32Array {
  const iss = new Iss(memoryOf(image), image.entry, image.tohost)
  let trace = new Uint32Array(1 << 12)
  let length = 0
  while (!iss.halt && length < limit) {
    if (length === trace.length) {
      const longer = new Uint32Array(length * 2)
      longer.set(trace)
      trace = longer
    }
    trace[length++] = iss.pc
    iss.step()
  }
  return trace.subarray(0, length)
}

/** Loads a program into a new machine. */
export function createPipeline(image: Image, config: MachineConfig): Pipeline {
  const needsTrace = config.predictor.kind === 'perfect' || config.btb === 'ideal'
  // The pipeline fetches past the end of the program by less than its own depth, so maxCycles is enough.
  const trace = needsTrace ? traceOf(image, config.maxCycles) : null
  return new Pipeline(memoryOf(image), image.entry, config, image.tohost, trace)
}
