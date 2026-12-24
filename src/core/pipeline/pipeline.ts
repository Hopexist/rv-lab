import { CacheHierarchy } from '../cache/hierarchy.ts'
import { newCommit, unhandledTrap, type Halt } from '../commit.ts'
import { validateConfig, type MachineConfig } from '../config.ts'
import { alu, branchTaken } from '../isa/alu.ts'
import { Cause, CsrFile } from '../isa/csr.ts'
import { decode } from '../isa/decode.ts'
import { Op } from '../isa/ops.ts'
import type { Memory } from '../memory.ts'
import { FrontEnd } from '../predictor/front-end.ts'
import { Kind } from '../predictor/targets.ts'
import { Bubble, CAUSES, type CpiCause } from './causes.ts'
import { Slot } from './slot.ts'

export { CAUSES, type CpiCause } from './causes.ts'

/**
 * The timing model. `stages[0]` is IF, then F extra fetch stages, ID, EX, MEM and WB; each holds the
 * instruction or bubble that is in that stage during the current cycle.
 *
 * Evaluation order: every tick does the work of WB, then MEM, EX, ID and IF, and only then moves
 * instructions along. Going backwards lets ID see registers WB wrote in the same cycle and lets an
 * older instruction's stall or redirect overrule a younger one. There is one set of latches; nothing
 * reads a "next" copy.
 */
export class Pipeline {
  readonly config: MachineConfig
  readonly memory: Memory
  readonly regs = new Int32Array(32)
  readonly csrs = new CsrFile()
  readonly stages: Slot[]
  /** null when caches are ideal. */
  readonly caches: CacheHierarchy | null
  readonly frontEnd: FrontEnd
  /** Counted when instructions retire, so the wrong path never shows up. */
  readonly stats = { branches: 0, branchMispredicts: 0, indirectJumps: 0, jumpMispredicts: 0 }
  /** The current cycle; the first fetch is in cycle 1. */
  cycle = 0
  retired = 0
  traps = 0
  halt: Halt | null = null
  /** Valid after a tick that returned true, until the next tick. */
  readonly commit = newCommit()

  private readonly stack = new Float64Array(CAUSES.length)
  private readonly tohost: number | undefined
  private readonly ID: number
  private readonly EX: number
  private readonly MEM: number
  private readonly WB: number
  private nextSeq = 1
  private nextOrdinal = 0

  constructor(memory: Memory, entry: number, config: MachineConfig, tohost?: number, trace: Uint32Array | null = null) {
    validateConfig(config)
    this.config = config
    this.memory = memory
    this.tohost = tohost
    this.caches = config.caches && new CacheHierarchy(config.caches)
    this.ID = 1 + config.frontEndDepth
    this.EX = this.ID + 1
    this.MEM = this.EX + 1
    this.WB = this.MEM + 1
    this.stages = Array.from({ length: this.WB + 1 }, () => new Slot())
    this.frontEnd = new FrontEnd(config, this.stages, trace)
    this.fetch(entry >>> 0)
  }

  /** Runs until the program halts or `maxCycles` is reached; null means the limit was reached. */
  run(): Halt | null {
    const { maxCycles } = this.config
    while (!this.halt && this.cycle < maxCycles) this.tick()
    this.checkAccounting()
    return this.halt
  }

  cpiStack(): Record<CpiCause, number> {
    return Object.fromEntries(CAUSES.map((name, i) => [name, this.stack[i]])) as Record<CpiCause, number>
  }

  checkAccounting(): void {
    const sum = this.stack.reduce((a, b) => a + b, 0)
    if (sum !== this.cycle) throw new Error(`CPI stack sums to ${sum}, but ${this.cycle} cycles ran`)
  }

  /** Simulates one cycle. Returns true if an instruction retired or trapped to a handler, described by `commit`. */
  tick(): boolean {
    if (this.halt) return false
    this.cycle++
    const { stages, ID, EX, MEM, WB } = this

    const front = stages[0] as Slot
    const wb = stages[WB] as Slot
    let finished = false
    if (wb.valid) {
      const redirect = this.writeBack(wb)
      if (this.halt) return !wb.unhandled
      finished = true
      if (redirect >= 0) {
        this.accessInstruction(front)
        this.redirect(wb, redirect, WB, Bubble.SERIALIZE)
        return finished
      }
    } else {
      this.charge(wb.cause)
    }

    const mem = stages[MEM] as Slot
    if (mem.valid) this.accessData(mem)
    // IF only looks up the I-cache here. It comes after MEM so that the D-cache wins a tie for the L2 port,
    // and before anything that could squash it, because a wrong-path fetch still reaches the cache.
    this.accessInstruction(front)

    const ex = stages[EX] as Slot
    if (ex.valid) {
      // Operands are taken in the first EX cycle, because a forwarding source may leave during a stall.
      if (!ex.executed) this.execute(ex, mem, wb)
    }
    if (mem.valid && (this.cycle < mem.ready || mem.secondHalf >= 0)) {
      this.insertBubble(WB, Bubble.DCACHE)
      return finished
    }
    if (ex.valid) {
      if (ex.exLeft > 1) {
        ex.exLeft--
        this.insertBubble(MEM, Bubble.MULDIV)
        return finished
      }
      if (ex.trap < 0) {
        this.frontEnd.resolve(ex)
        if (ex.next !== ex.predictedNext) {
          ex.mispredicted = true
          this.redirect(ex, ex.next, EX, Bubble.MISPREDICT)
          return finished
        }
      }
    }

    const id = stages[ID] as Slot
    let redirect = -1
    if (id.valid) {
      if (!id.decoded) {
        decode(id.word, id.d)
        id.decoded = true
      }
      const { d } = id
      if (ex.valid && ex.loadSize && ex.d.rd !== 0 && (ex.d.rd === d.rs1 || ex.d.rd === d.rs2)) {
        this.insertBubble(EX, Bubble.LOAD_USE)
        return finished
      }
      id.a = this.regs[d.rs1] as number
      id.b = this.regs[d.rs2] as number
      redirect = this.frontEnd.steer(id, ID)
    }

    if (redirect >= 0) {
      this.redirect(id, redirect, ID, Bubble.ID_REDIRECT)
      return finished
    }

    if (this.cycle < front.ready) {
      this.insertBubble(1, Bubble.ICACHE)
      return finished
    }

    this.frontEnd.predict(front)
    const next = front.predictedNext
    this.insert(0)
    this.fetch(next)
    return finished
  }

  /** Retires or traps the instruction in WB. Returns the address to refetch from, or -1. */
  private writeBack(s: Slot): number {
    const { commit, csrs, regs } = this
    const { d } = s
    let { trap, value } = s
    let redirect = -1

    switch (d.op) {
      case Op.ECALL:
        if (csrs.hasHandler || regs[17] !== 93) trap = Cause.MACHINE_ECALL
        else this.halt = { kind: 'exit', code: regs[10] as number }
        break
      case Op.CSRRW: case Op.CSRRS: case Op.CSRRC:
      case Op.CSRRWI: case Op.CSRRSI: case Op.CSRRCI: {
        csrs.cycle = this.cycle
        const old = csrs.execute(d, s.a)
        if (old === undefined) trap = Cause.ILLEGAL
        else value = old
        redirect = (s.pc + 4) >>> 0
        break
      }
      case Op.FENCE_I:
        redirect = (s.pc + 4) >>> 0
        break
      case Op.MRET:
        redirect = csrs.mepc >>> 0
        break
    }

    commit.pc = s.pc
    commit.trap = trap >= 0
    if (trap >= 0) {
      this.charge(Bubble.SERIALIZE)
      if (!csrs.hasHandler) {
        s.unhandled = true
        this.halt = unhandledTrap(trap as Cause, s.pc, d, s.next, regs[17] as number)
        return -1
      }
      this.traps++
      commit.rd = commit.value = commit.memSize = commit.memAddr = commit.memValue = 0
      return csrs.trap(trap as Cause, s.pc)
    }

    this.charge(Bubble.BASE)
    this.retired++
    this.frontEnd.retire(s)
    if (s.kind === Kind.BRANCH) {
      this.stats.branches++
      if (s.mispredicted) this.stats.branchMispredicts++
    } else if (d.op === Op.JALR) {
      this.stats.indirectJumps++
      if (s.mispredicted) this.stats.jumpMispredicts++
    }
    if (d.rd) regs[d.rd] = value
    commit.rd = d.rd
    commit.value = d.rd ? value : 0
    commit.memSize = s.storeSize
    commit.memAddr = s.storeSize ? s.addr : 0
    commit.memValue = s.storeSize ? s.b : 0
    if (s.storeSize && s.addr === this.tohost && s.b !== 0) {
      this.halt = { kind: 'exit', code: s.b === 1 ? 0 : s.b }
    }
    return redirect
  }

  private accessInstruction(s: Slot): void {
    if (s.fetched) return
    s.fetched = true
    if (this.caches) s.ready = this.caches.fetch(s.pc, this.cycle)
  }

  /** Moves data in the first MEM cycle, then keeps track of how long the caches take over it. */
  private accessData(s: Slot): void {
    const size = s.storeSize || s.loadSize
    if (!size) return
    const { caches, cycle } = this
    if (!s.accessed) {
      s.accessed = true
      this.moveData(s)
      if (!caches) return
      s.ready = caches.data(s.addr, s.storeSize > 0, cycle)
      const last = (s.addr + size - 1) >>> 0
      if (s.addr >>> caches.lineBits !== last >>> caches.lineBits) s.secondHalf = last
    } else if (caches && s.secondHalf >= 0 && cycle > s.ready) {
      s.ready = caches.data(s.secondHalf, s.storeSize > 0, cycle)
      s.secondHalf = -1
    }
  }

  private moveData(s: Slot): void {
    const { memory } = this
    switch (s.d.op) {
      case Op.LB: s.value = (memory.load8(s.addr) << 24) >> 24; break
      case Op.LH: s.value = (memory.load16(s.addr) << 16) >> 16; break
      case Op.LW: s.value = memory.load32(s.addr); break
      case Op.LBU: s.value = memory.load8(s.addr); break
      case Op.LHU: s.value = memory.load16(s.addr); break
      case Op.SB: memory.store8(s.addr, s.b); break
      case Op.SH: memory.store16(s.addr, s.b); break
      case Op.SW: memory.store32(s.addr, s.b); break
    }
  }

  /** The value `register` has for the instruction in EX: from the instruction ahead, the one before that, or ID's read. */
  private forward(register: number, read: number, mem: Slot, wb: Slot): number {
    if (register === 0) return 0
    if (mem.valid && mem.d.rd === register) return mem.value
    if (wb.valid && wb.d.rd === register) return wb.value
    return read
  }

  private execute(s: Slot, mem: Slot, wb: Slot): void {
    s.executed = true
    const { d, pc } = s
    const { op, imm } = d
    const a = (s.a = this.forward(d.rs1, s.a, mem, wb))
    const b = (s.b = this.forward(d.rs2, s.b, mem, wb))
    switch (op) {
      case Op.ILLEGAL:
        s.trap = Cause.ILLEGAL
        break
      case Op.EBREAK:
        s.trap = Cause.BREAKPOINT
        break
      case Op.LUI:
        s.value = imm
        break
      case Op.AUIPC:
        s.value = (pc + imm) | 0
        break
      case Op.JAL:
        s.value = (pc + 4) | 0
        s.next = (pc + imm) >>> 0
        break
      case Op.JALR:
        s.value = (pc + 4) | 0
        s.next = ((a + imm) & ~1) >>> 0
        break
      case Op.BEQ: case Op.BNE: case Op.BLT: case Op.BGE: case Op.BLTU: case Op.BGEU:
        s.taken = branchTaken(op, a, b)
        if (s.taken) s.next = (pc + imm) >>> 0
        break
      case Op.LB: case Op.LH: case Op.LW: case Op.LBU: case Op.LHU:
        s.loadSize = op === Op.LW ? 4 : op === Op.LH || op === Op.LHU ? 2 : 1
        s.addr = (a + imm) >>> 0
        break
      case Op.SB: case Op.SH: case Op.SW:
        s.storeSize = op === Op.SB ? 1 : op === Op.SH ? 2 : 4
        s.addr = (a + imm) >>> 0
        if (op === Op.SB) s.b = b & 0xff
        if (op === Op.SH) s.b = b & 0xffff
        break
      case Op.MUL: case Op.MULH: case Op.MULHSU: case Op.MULHU:
        s.exLeft = 3
        s.value = alu(op, a, b)
        break
      case Op.DIV: case Op.DIVU: case Op.REM: case Op.REMU:
        s.exLeft = 32
        s.value = alu(op, a, b)
        break
      case Op.ADD: case Op.SUB: case Op.SLL: case Op.SLT: case Op.SLTU:
      case Op.XOR: case Op.SRL: case Op.SRA: case Op.OR: case Op.AND:
        s.value = alu(op, a, b)
        break
      case Op.ADDI: case Op.SLTI: case Op.SLTIU: case Op.XORI: case Op.ORI: case Op.ANDI:
      case Op.SLLI: case Op.SRLI: case Op.SRAI:
        s.value = alu(op, a, imm)
        break
      // FENCE does nothing. CSR instructions, ECALL, MRET and FENCE.I take effect in WB.
    }
    if (s.next & 3) s.trap = Cause.MISALIGNED_FETCH
  }

  /** Squashes everything younger than `s`, which is in `stage`, and fetches from `pc` in the next cycle. */
  private redirect(s: Slot, pc: number, stage: number, cause: Bubble): void {
    this.squash(0, stage - 1, cause)
    this.frontEnd.recover(stage)
    this.nextOrdinal = s.ordinal + 1
    this.insert(0)
    this.fetch(pc)
  }

  /** Puts a new instruction in the empty slot at IF. */
  private fetch(pc: number): void {
    const s = this.stages[0] as Slot
    s.reset(pc, this.nextSeq++, this.memory.load32(pc))
    s.ordinal = this.nextOrdinal++
  }

  private charge(cause: number): void {
    this.stack[cause] = (this.stack[cause] as number) + 1
  }

  /** Turns the instructions in stages from..to into bubbles. */
  private squash(from: number, to: number, cause: Bubble): void {
    for (let i = from; i <= to; i++) {
      const s = this.stages[i] as Slot
      if (s.valid) s.becomeBubble(cause)
    }
  }

  /** Moves stages at..MEM one along and reuses the slot that left WB as the new occupant of `at`. */
  private insert(at: number): Slot {
    const { stages, WB } = this
    const free = stages[WB] as Slot
    for (let i = WB; i > at; i--) stages[i] = stages[i - 1] as Slot
    stages[at] = free
    return free
  }

  private insertBubble(at: number, cause: Bubble): void {
    this.insert(at).becomeBubble(cause)
  }
}
