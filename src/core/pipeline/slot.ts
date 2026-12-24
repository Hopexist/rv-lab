import { newDecoded } from '../isa/decode.ts'
import { Kind } from '../predictor/targets.ts'
import { Bubble } from './causes.ts'

/**
 * One instruction, or a bubble, on its way down the pipeline. Its fields are the pipeline latches.
 * Slots are reused rather than allocated, so reset() must cover every field.
 */
export class Slot {
  valid = false
  /** For a bubble: what created it. */
  cause: Bubble = Bubble.STARTUP

  /** Fetch order, unique per fetch. */
  seq = 0
  pc = 0
  word = 0
  /** Where fetch went after this instruction. */
  predictedNext = 0

  /** Position in the program's execution, if everything older really executes. */
  ordinal = 0
  /** What the front end takes this instruction for. */
  kind: Kind = Kind.NONE
  /** Branch direction: -1 until predicted, then 0 or 1, corrected when it resolves. */
  guess = -1
  taken = false
  mispredicted = false
  /** The global history its prediction was made with. */
  historyLo = 0
  historyHi = 0
  /** See DirectionPredictor.lookup. */
  lookup = 0

  decoded = false
  readonly d = newDecoded()
  /** Operands: read in ID, replaced by forwarded values in EX. A store keeps the value it stores in `b`. */
  a = 0
  b = 0

  executed = false
  /** EX cycles still needed, including the current one. */
  exLeft = 1
  value = 0
  /** Where the program really goes after this instruction. */
  next = 0
  addr = 0
  /** Bytes loaded or stored, 0 for other instructions. */
  loadSize = 0
  storeSize = 0
  /** Trap cause found so far, or -1. */
  trap = -1
  /** The trap ended the program because there was no handler. */
  unhandled = false

  fetched = false
  /** The cycle in which this instruction's current cache access is done. */
  ready = 0

  accessed = false
  /** Address of the second lookup still to be made by an access that crosses a cache line, or -1. */
  secondHalf = -1

  reset(pc: number, seq: number, word: number): void {
    this.valid = true
    this.cause = Bubble.BASE
    this.seq = seq
    this.pc = pc
    this.word = word
    this.predictedNext = (pc + 4) >>> 0
    this.ordinal = 0
    this.kind = Kind.NONE
    this.guess = -1
    this.taken = false
    this.mispredicted = false
    this.historyLo = 0
    this.historyHi = 0
    this.lookup = 0
    this.decoded = false
    this.a = 0
    this.b = 0
    this.executed = false
    this.exLeft = 1
    this.value = 0
    this.next = (pc + 4) >>> 0
    this.addr = 0
    this.loadSize = 0
    this.storeSize = 0
    this.trap = -1
    this.unhandled = false
    this.fetched = false
    this.ready = 0
    this.accessed = false
    this.secondHalf = -1
  }

  becomeBubble(cause: Bubble): void {
    this.valid = false
    this.cause = cause
  }
}
