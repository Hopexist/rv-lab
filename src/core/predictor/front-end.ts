import type { MachineConfig } from '../config.ts'
import { decode } from '../isa/decode.ts'
import { Op } from '../isa/ops.ts'
import type { Slot } from '../pipeline/slot.ts'
import { createPredictor, type DirectionPredictor } from './directions.ts'
import { Btb, Kind, kindOf, ReturnStack } from './targets.ts'

/**
 * Decides where fetch goes next. The pipeline calls predict() as an instruction leaves IF, steer() as
 * it leaves ID, resolve() as it leaves EX, retire() in WB, and recover() after a squash.
 *
 * Speculative state is never patched up. The committed history and return stack are kept as they were
 * at the last retired instruction, and the speculative view is the committed one plus the instructions
 * still in flight, read from the pipeline in order. A squash removes instructions from the pipeline, so
 * the history a later branch sees is right by construction; the return stack, which is kept as a copy
 * for speed, is rebuilt the same way.
 */
export class FrontEnd {
  readonly direction: DirectionPredictor
  readonly btb: Btb | null
  readonly ras: ReturnStack
  /** Outcomes of retired branches, newest in bit 0 of `historyLo`. */
  historyLo = 0
  historyHi = 0

  private readonly committedRas: ReturnStack
  private readonly perfect: boolean
  private readonly idealBtb: boolean
  /** Never changes during a run. */
  readonly trace: Uint32Array | null
  private readonly stages: Slot[]
  private readonly MEM: number
  private specLo = 0
  private specHi = 0

  /** `trace` lists the address of every instruction the program executes, in order. */
  constructor(config: MachineConfig, stages: Slot[], trace: Uint32Array | null) {
    this.direction = createPredictor(config.predictor.kind, config.predictor.bytes)
    this.perfect = config.predictor.kind === 'perfect'
    this.idealBtb = config.btb === 'ideal'
    this.btb = config.btb && config.btb !== 'ideal' ? new Btb(config.btb.entries, config.btb.ways) : null
    this.ras = new ReturnStack(config.ras)
    this.committedRas = new ReturnStack(config.ras)
    this.trace = trace
    this.stages = stages
    this.MEM = stages.length - 2
  }

  /** Sets where fetch goes after the instruction leaving IF. */
  predict(s: Slot): void {
    if (this.perfect || this.idealBtb) {
      this.predictIdeal(s)
      return
    }
    const at = this.btb ? this.btb.find(s.pc) : -1
    if (at < 0) return
    const { kinds, targets } = this.btb as Btb
    s.kind = kinds[at] as Kind
    const target = targets[at] as number
    if (s.kind === Kind.BRANCH) {
      if (this.guess(s, 0, target)) s.predictedNext = target
    } else {
      s.predictedNext = this.useStack(s, target)
    }
  }

  /** Recognises every branch in IF. Jumps through a register get their real target from the trace. */
  private predictIdeal(s: Slot): void {
    decode(s.word, s.d)
    s.decoded = true
    s.kind = kindOf(s.d)
    if (s.kind === Kind.NONE) return
    const target = (s.pc + s.d.imm) >>> 0
    const actual = this.actualNext(s)
    if (s.kind === Kind.BRANCH) {
      let taken: boolean
      if (this.perfect) {
        this.readHistory(s, 0)
        taken = actual === target
        s.guess = taken ? 1 : 0
      } else {
        taken = this.guess(s, 0, target)
      }
      if (taken) s.predictedNext = target
    } else {
      const next = this.useStack(s, s.predictedNext)
      s.predictedNext = s.d.op === Op.JAL ? target : (actual ?? next)
    }
  }

  /** What follows this instruction in the trace, or undefined on a path the program does not take. */
  private actualNext(s: Slot): number | undefined {
    const { trace } = this
    return trace && trace[s.ordinal] === s.pc ? trace[s.ordinal + 1] : undefined
  }

  /** Checks the fetch path once the instruction is decoded. Returns the address to redirect to, or -1. */
  steer(s: Slot, stage: number): number {
    const kind = kindOf(s.d)
    const target = (s.pc + s.d.imm) >>> 0
    let next = s.predictedNext
    if (kind === Kind.NONE) {
      next = (s.pc + 4) >>> 0 // the BTB took it for a branch, which can happen after code is rewritten
    } else if (kind === Kind.BRANCH) {
      if (s.guess < 0) next = this.guess(s, stage, target) ? target : (s.pc + 4) >>> 0
    } else {
      if (s.kind !== kind) next = this.useStackAs(s, kind, next)
      if (s.d.op === Op.JAL) next = target
    }
    s.kind = kind
    if (next === s.predictedNext || next & 3) return -1 // a misaligned target traps in WB
    s.predictedNext = next
    return next
  }

  /** Learns from an instruction leaving EX. */
  resolve(s: Slot): void {
    if (s.kind === Kind.NONE) return
    let taken = true
    if (s.kind === Kind.BRANCH) {
      taken = s.taken
      s.guess = taken ? 1 : 0
      this.direction.update(s.pc, s.historyLo, s.historyHi, taken, s.lookup)
    }
    if (taken) this.btb?.store(s.pc, s.next, s.kind)
  }

  retire(s: Slot): void {
    if (s.kind === Kind.BRANCH) {
      this.historyHi = (this.historyHi << 1) | (this.historyLo >>> 31)
      this.historyLo = (this.historyLo << 1) | (s.taken ? 1 : 0)
    } else if (s.kind !== Kind.NONE) {
      this.replay(this.committedRas, s)
    }
  }

  /** Rebuilds the return stack from the instructions still valid in stages from MEM back to `youngest`. */
  recover(youngest: number): void {
    this.ras.copyFrom(this.committedRas)
    for (let i = this.MEM; i >= youngest; i--) {
      const s = this.stages[i] as Slot
      if (s.valid) this.replay(this.ras, s)
    }
  }

  /** Asks the direction predictor, and remembers what it was asked with. */
  private guess(s: Slot, stage: number, target: number): boolean {
    this.readHistory(s, stage)
    const taken = this.direction.predict(s.pc, s.historyLo, s.historyHi, target < s.pc)
    s.lookup = this.direction.lookup
    s.guess = taken ? 1 : 0
    return taken
  }

  /** History for the instruction in `stage`: retired branches, then the older ones still in flight. */
  private readHistory(s: Slot, stage: number): void {
    this.specLo = this.historyLo
    this.specHi = this.historyHi
    for (let i = this.MEM; i > stage; i--) {
      const older = this.stages[i] as Slot
      if (!older.valid || older.guess < 0) continue
      this.specHi = (this.specHi << 1) | (this.specLo >>> 31)
      this.specLo = (this.specLo << 1) | older.guess
    }
    s.historyLo = this.specLo
    s.historyHi = this.specHi
  }

  private useStackAs(s: Slot, kind: Kind, otherwise: number): number {
    s.kind = kind
    return this.useStack(s, otherwise)
  }

  /** Applies a jump to the return stack and returns its predicted target. */
  private useStack(s: Slot, otherwise: number): number {
    const popped = this.replay(this.ras, s)
    return popped >= 0 ? popped : otherwise
  }

  private replay(ras: ReturnStack, s: Slot): number {
    const popped = s.kind === Kind.RETURN || s.kind === Kind.SWAP ? ras.pop() : -1
    if (s.kind === Kind.CALL || s.kind === Kind.SWAP) ras.push((s.pc + 4) >>> 0)
    return popped
  }
}
