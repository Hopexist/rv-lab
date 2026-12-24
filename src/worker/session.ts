import {
  assemble, decode, newDecoded, AssemblerError, CAUSES, createPipeline, disassemble, validateConfig,
  type Cache, type CacheStats, type CpiCause, type Diagnostic, type Halt, type MachineConfig, type Pipeline, type Program,
} from '../core/index.ts'
import type { Slot } from '../core/pipeline/slot.ts'
import { Kind } from '../core/predictor/targets.ts'
import { deepClone } from './clone.ts'

/** Cycles and instructions the pipeline diagram can look back on. A power of two. */
export const HISTORY = 1 << 17
/** Cache events kept per cache, at least. */
const EVENTS = 2_000
/** Predictions kept, at least. */
const PREDICTIONS = 64

export interface StageView {
  name: string
  /** null for a bubble. */
  pc: number | null
  text: string
  /** For a bubble, why the slot is empty. */
  cause: CpiCause
}

/** One instruction in the pipeline diagram. `cells[i]` is the stage it was in at cycle `start + i`. */
export interface DiagramRow {
  seq: number
  pc: number
  text: string
  start: number
  cells: string[]
  /** For each cell, what the cycle was lost to: a stall, or the squash that ended the row. null if none was. */
  lost: (CpiCause | null)[]
  /** Where its operands came from when it executed, if not from the register file. */
  forwards: { stage: 'MEM' | 'WB'; seq: number }[]
  /** 'flight' while it is still in the pipeline. */
  end: 'done' | 'squashed' | 'flight'
}

export interface CacheEvent {
  cycle: number
  kind: 'hit' | 'miss' | 'evict'
  line: number
}

export interface CacheView {
  name: string
  stats: CacheStats
  sets: number
  ways: number
  /** 0 invalid, 1 clean, 2 dirty; one entry per way, set by set. */
  state: Uint8Array
  /** Line number in each way (address / line size). */
  lines: Int32Array
  lineBytes: number
  /** The latest events, oldest first. */
  events: CacheEvent[]
}

export interface Prediction {
  seq: number
  /** Cycle it was made in. */
  cycle: number
  pc: number
  text: string
  /** How the predictor reached it. */
  how: string
  taken: boolean
  /** What the branch really did, or null while that is unknown. Wrong-path branches never find out. */
  actual: boolean | null
}

export interface PredictorView {
  storageBits: number
  history: string
  /** At most 1,024 cells per table. In a bigger table a cell shows the entry of its group that moved furthest. */
  tables: { name: string; entries: number; max: number; start: number; cells: number[] }[]
  /** The latest predictions, newest first. */
  recent: Prediction[]
  btb: { pc: number; target: number }[]
  btbEntries: number
  /** Newest first. */
  ras: number[]
}

export interface View {
  cycle: number
  retired: number
  traps: number
  halt: Halt | null
  halted: string | null
  regs: number[]
  stages: StageView[]
  stack: Record<CpiCause, number>
  stats: Pipeline['stats']
  caches: CacheView[]
  predictor: PredictorView
  /** Sequence numbers of the instructions the diagram can show, oldest and newest. */
  firstSeq: number
  lastSeq: number
  /** Furthest cycle simulated so far, which stepping back does not lower. */
  maxCycle: number
}

export type LoadResult = { ok: true; program: Program } | { ok: false; diagnostics: Diagnostic[] }

/** Stage names, IF first. Extra front-end stages are F1, F2, ... */
export function stageNames(frontEndDepth: number): string[] {
  return ['IF', ...Array.from({ length: frontEndDepth }, (_, i) => `F${i + 1}`), 'ID', 'EX', 'MEM', 'WB']
}

/** A program being simulated, with history for the diagram and snapshots for stepping back. */
export class Session {
  private pipeline: Pipeline
  private readonly trace: object[]
  private readonly names: string[]
  private snapshots: { cycle: number; copy: Pipeline }[] = []
  private interval = 1 << 10

  /** Per fetched instruction, indexed by sequence number modulo HISTORY. */
  private readonly pcs = new Uint32Array(HISTORY)
  private readonly words = new Int32Array(HISTORY)
  private readonly starts = new Float64Array(HISTORY)
  /** Per cycle: the sequence number in each stage during that cycle, or minus the cause of a bubble. */
  private readonly occupancy: Int32Array
  private readonly events: CacheEvent[][] = [[], [], []]
  private predictions: Prediction[] = []
  private lastSeq = 0
  /** Furthest cycle and instruction ever recorded, which may be ahead of the current ones after stepping back. */
  private maxCycle = 0
  private maxSeq = 0

  constructor(program: Program, config: MachineConfig) {
    this.pipeline = createPipeline({ entry: program.entry, segments: [program.text, program.data] }, config)
    const { trace } = this.pipeline.frontEnd
    this.trace = trace ? [trace] : [] // never changes, so snapshots can share it
    this.names = stageNames(config.frontEndDepth)
    this.occupancy = new Int32Array(HISTORY * this.names.length)
    this.record()
    this.save()
  }

  /** Assembles source code and checks the settings. Throws RangeError for a bad setting. */
  static load(source: string, config: MachineConfig): { result: LoadResult; session: Session | null } {
    validateConfig(config)
    try {
      const program = assemble(source)
      return { result: { ok: true, program }, session: new Session(program, config) }
    } catch (error) {
      if (!(error instanceof AssemblerError)) throw error
      return { result: { ok: false, diagnostics: error.diagnostics }, session: null }
    }
  }

  get cycle(): number {
    return this.pipeline.cycle
  }

  get halted(): boolean {
    return this.pipeline.halt !== null || this.cycle >= this.pipeline.config.maxCycles
  }

  /** Runs up to `cycles` cycles. */
  step(cycles = 1): void {
    const target = this.cycle + cycles
    while (this.cycle < target && !this.halted) {
      this.tick()
      if (!this.pipeline.halt) this.record()
      if (this.cycle % this.interval === 0 && this.cycle > (this.snapshots.at(-1)?.cycle ?? 0)) this.save()
    }
  }

  /** Runs until the next instruction retires or traps. */
  stepInstruction(): void {
    const before = this.pipeline.retired + this.pipeline.traps
    while (!this.halted && this.pipeline.retired + this.pipeline.traps === before) this.step()
  }

  /** Goes back by restoring the nearest snapshot and simulating forward from it. */
  stepBack(cycles = 1): void {
    this.goTo(Math.max(0, this.cycle - cycles))
  }

  goTo(cycle: number): void {
    if (cycle < this.cycle) {
      while ((this.snapshots.at(-1) as { cycle: number }).cycle > cycle) this.snapshots.pop()
      this.pipeline = deepClone((this.snapshots.at(-1) as { copy: Pipeline }).copy, this.trace)
      this.lastSeq = (this.pipeline.stages[0] as Slot).seq // IF always holds the newest
      for (const list of this.events) while ((list.at(-1)?.cycle ?? 0) > this.cycle) list.pop()
      const inFlight = new Set(this.pipeline.stages.map((s) => s.seq))
      this.predictions = this.predictions.filter((p) => p.cycle <= this.cycle)
        // Branches still on their way have not found out yet.
        .map((p) => (inFlight.has(p.seq) ? { ...p, actual: null } : p))
    }
    this.step(cycle - this.cycle)
  }

  /** One cycle, noting what the caches did in it. */
  private tick(): void {
    const { caches } = this.pipeline
    if (!caches) {
      this.pipeline.tick()
      this.notePredictions()
      return
    }
    const { l1i, l1d, l2 } = caches
    const [i, d, u] = [accesses(l1i), accesses(l1d), accesses(l2)]
    const [ie, de, ue] = [l1i.stats.evictions, l1d.stats.evictions, l2.stats.evictions]
    this.pipeline.tick()
    this.note(0, l1i, i, ie)
    this.note(1, l1d, d, de)
    this.note(2, l2, u, ue)
    this.notePredictions()
  }

  private notePredictions(): void {
    const { stages } = this.pipeline
    const execute = stages.length - 3
    // A branch is predicted as it leaves IF or ID, so it now sits in one of the stages after those. The tables
    // have not changed since, because EX trains them earlier in the same cycle.
    this.notePrediction(stages[execute] as Slot)
    this.notePrediction(stages[1] as Slot)
    const resolved = stages[execute + 1] as Slot
    if (!resolved.valid || resolved.kind !== Kind.BRANCH) return
    const prediction = this.predictions.find((p) => p.seq === resolved.seq)
    if (prediction) prediction.actual = resolved.taken
  }

  private notePrediction(s: Slot): void {
    if (!s.valid || s.kind !== Kind.BRANCH || s.guess < 0) return
    if (this.predictions.some((p) => p.seq === s.seq)) return
    this.predictions.push({
      seq: s.seq, cycle: this.cycle, pc: s.pc, text: disassemble(s.word, s.pc),
      how: this.pipeline.frontEnd.direction.explain(s.pc, s.historyLo, s.historyHi),
      taken: s.guess === 1, actual: null,
    })
    if (this.predictions.length > 2 * PREDICTIONS) this.predictions = this.predictions.slice(-PREDICTIONS)
  }

  /** Adds this cycle's events for one cache, given its counts before the cycle. */
  private note(level: number, cache: Cache, accessesBefore: number, evictionsBefore: number): void {
    const evicted = cache.stats.evictions !== evictionsBefore
    const accessed = accesses(cache) !== accessesBefore
    if (!evicted && !accessed) return
    const list = this.events[level] as CacheEvent[]
    const { cycle } = this
    if (evicted) list.push({ cycle, kind: 'evict', line: cache.lastEvicted })
    if (accessed) list.push({ cycle, kind: cache.lastHit ? 'hit' : 'miss', line: cache.lastLine })
    if (list.length > 2 * EVENTS) list.splice(0, EVENTS)
  }

  private save(): void {
    this.snapshots.push({ cycle: this.cycle, copy: deepClone(this.pipeline, this.trace) })
    if (this.snapshots.length <= 32) return
    // Keep memory bounded: drop every other snapshot and take them half as often.
    this.interval *= 2
    this.snapshots = this.snapshots.filter((s) => s.cycle % this.interval === 0)
  }

  /** After a tick the stages hold what they will work on in the next cycle. */
  private record(): void {
    const { stages } = this.pipeline
    const cycle = this.cycle + 1
    const row = (cycle & (HISTORY - 1)) * this.names.length
    for (let i = 0; i < stages.length; i++) {
      const s = stages[i] as (typeof stages)[number]
      this.occupancy[row + i] = s.valid ? s.seq : -s.cause
      if (s.valid && s.seq > this.lastSeq) {
        const at = s.seq & (HISTORY - 1)
        this.pcs[at] = s.pc
        this.words[at] = s.word
        this.starts[at] = cycle
      }
    }
    this.lastSeq = (stages[0] as Slot).seq
    this.maxCycle = Math.max(this.maxCycle, cycle)
    this.maxSeq = Math.max(this.maxSeq, this.lastSeq)
  }

  view(): View {
    const p = this.pipeline
    const { caches, frontEnd, halt } = p
    return {
      cycle: p.cycle,
      retired: p.retired,
      traps: p.traps,
      halt,
      halted: halt ? describeHalt(halt) : this.halted ? 'Stopped at the cycle limit' : null,
      regs: Array.from(p.regs, (r) => r >>> 0),
      stages: p.stages.map((s, i) => ({
        name: this.names[i] as string,
        pc: s.valid ? s.pc : null,
        text: s.valid ? disassemble(s.word, s.pc) : '',
        cause: CAUSES[s.cause] as CpiCause,
      })),
      stack: p.cpiStack(),
      stats: { ...p.stats },
      caches: caches
        ? [['L1I', caches.l1i], ['L1D', caches.l1d], ['L2', caches.l2]].map(([name, cache], i) => {
            const { stats, sets, ways, state, lines } = cache as (typeof caches)['l2']
            return {
              name: name as string, stats: { ...stats }, sets, ways, state: state.slice(), lines: lines.slice(),
              lineBytes: 1 << caches.lineBits, events: (this.events[i] as CacheEvent[]).slice(-EVENTS),
            }
          })
        : [],
      predictor: {
        storageBits: frontEnd.direction.storageBits,
        history: (frontEnd.historyLo >>> 0).toString(2).padStart(32, '0'),
        tables: frontEnd.direction.tables.map(({ name, data, max, start }) => ({
          name, entries: data.length, max, start, cells: summarise(data, start),
        })),
        recent: this.predictions.slice(-PREDICTIONS).reverse().map((p) => ({ ...p })),
        btb: frontEnd.btb
          ? Array.from(frontEnd.btb.kinds.keys())
              .filter((i) => frontEnd.btb?.kinds[i])
              .slice(0, 64)
              .map((i) => ({ pc: (frontEnd.btb?.tags[i] as number) >>> 0, target: frontEnd.btb?.targets[i] as number }))
          : [],
        btbEntries: frontEnd.btb?.entries ?? 0,
        ras: frontEnd.ras.list(),
      },
      firstSeq: Math.max(1, this.maxSeq - HISTORY + 1),
      lastSeq: this.lastSeq,
      maxCycle: Math.max(this.cycle, this.maxCycle - 1),
    }
  }

  /** Bytes from `start`, for the memory view. */
  memory(start: number, length: number): number[] {
    return Array.from({ length }, (_, i) => this.pipeline.memory.load8((start + i) >>> 0))
  }

  /** Diagram rows for the instructions from `first` on, at most `count` of them. */
  diagram(first: number, count: number): DiagramRow[] {
    const rows: DiagramRow[] = []
    const from = Math.max(1, first, this.maxSeq - HISTORY + 1)
    const width = this.names.length
    const newestCycle = this.pipeline.halt ? this.cycle : this.cycle + 1
    const oldestCycle = this.maxCycle - HISTORY + 1
    for (let seq = from; seq <= this.lastSeq && rows.length < count; seq++) {
      const at = seq & (HISTORY - 1)
      const start = this.starts[at] as number
      if (start < oldestCycle) continue // its first cycles are forgotten
      const cells: string[] = []
      let stage = 0
      for (let cycle = start; cycle <= newestCycle; cycle++) {
        const row = (cycle & (HISTORY - 1)) * width
        while (stage < width && this.occupancy[row + stage] !== seq) stage++
        if (stage === width) break
        cells.push(this.names[stage] as string)
      }
      const execute = cells.indexOf('EX')
      const inFlight = start + cells.length > newestCycle && !this.halted
      const end = cells.at(-1) === 'WB' ? 'done' : inFlight ? 'flight' : 'squashed'
      const lost = cells.map((name, i) => (name === cells[i - 1] ? this.stall(seq, start + i).cause : null))
      if (end === 'squashed' && cells.length) lost[cells.length - 1] = this.squash(cells.at(-1) as string, start + cells.length - 1)?.cause ?? null
      rows.push({
        seq,
        pc: this.pcs[at] as number,
        text: disassemble(this.words[at] as number, this.pcs[at] as number),
        start,
        cells,
        lost,
        forwards: execute < 0 ? [] : this.forwards(seq, start + execute),
        end,
      })
    }
    return rows
  }

  private at(cycle: number, stage: number): number {
    return this.occupancy[(cycle & (HISTORY - 1)) * this.names.length + stage] as number
  }

  private textOf(seq: number): string {
    const at = seq & (HISTORY - 1)
    return disassemble(this.words[at] as number, this.pcs[at] as number)
  }

  private decoded(seq: number) {
    return decode(this.words[seq & (HISTORY - 1)] as number, newDecoded())
  }

  /** The instructions whose results reached this one through forwarding, `cycle` being its first in EX. */
  private forwards(seq: number, cycle: number): DiagramRow['forwards'] {
    const [mem, wb] = [this.names.length - 2, this.names.length - 1]
    const { rs1, rs2 } = this.decoded(seq)
    const found: DiagramRow['forwards'] = []
    for (const source of new Set([rs1, rs2])) {
      if (source === 0) continue
      const from = ([['MEM', this.at(cycle, mem)], ['WB', this.at(cycle, wb)]] as const)
        .find(([, producer]) => producer > 0 && this.decoded(producer).rd === source)
      if (from) found.push({ stage: from[0], seq: from[1] })
    }
    return found
  }

  /** Says in plain words what an instruction was doing in a cycle, and why if it was held up or thrown away. */
  explain(seq: number, cycle: number): string | null {
    const row = this.diagram(seq, 1)[0]
    if (row?.seq !== seq) return null
    const index = cycle - row.start
    const stage = row.cells[index]
    if (stage === undefined) return null
    if (row.end === 'squashed' && index === row.cells.length - 1) return this.explainSquash(row, cycle)
    if (row.cells[index - 1] === stage) return this.explainStall(row, cycle)
    const doing: Record<string, string> = {
      IF: 'is being fetched from the instruction cache',
      ID: 'is being decoded, and reads its registers',
      EX: 'is computing its result',
      MEM: 'is in the memory stage, where loads and stores access the data cache',
      WB: 'writes its result and is finished',
    }
    const sources = stage === 'EX'
      ? row.forwards.map((f) => ` One operand came straight from ${this.textOf(f.seq)}, then in ${f.stage}, before it was written to a register.`)
      : []
    return `${row.text} ${doing[stage] ?? 'is passing through an extra fetch stage'}.${sources.join('')}`
  }

  /** What threw away an instruction whose last cycle was `cycle`, and which instruction was behind it. */
  private squash(stage: string, cycle: number): { cause: CpiCause; culprit: number } | null {
    const [id, ex, mem, wb] = this.lastStages()
    // Its slot became a bubble that carries the cause, one stage further on.
    let cause: CpiCause | undefined
    for (let i = this.names.indexOf(stage); i <= mem && !cause; i++) cause = CAUSES[-this.at(cycle + 1, i)]
    if (cause === 'mispredict') return { cause, culprit: this.at(cycle, ex) }
    if (cause === 'id-redirect') return { cause, culprit: this.at(cycle, id) }
    if (cause === 'serialize') return { cause, culprit: this.at(cycle, wb) }
    return null // the program ended
  }

  private explainSquash(row: DiagramRow, cycle: number): string {
    const squash = this.squash(row.cells.at(-1) as string, cycle)
    if (!squash || squash.culprit <= 0) return `${row.text} was still in the pipeline when the program ended.`
    const culprit = this.textOf(squash.culprit)
    if (squash.cause === 'serialize') {
      return `${row.text} was thrown away: ${culprit} changes how later instructions run, so they must be fetched again after it finishes.`
    }
    const wrongPath = `${row.text} was fetched by mistake and thrown away: ${culprit}`
    if (squash.cause === 'id-redirect') return `${wrongPath} jumps elsewhere, which was only known once it was decoded.`
    const lost = plural(2 + this.pipeline.config.frontEndDepth, 'cycle')
    return `${wrongPath} was mispredicted. The CPU only found out when it left EX, so ${lost} went to the wrong path.`
  }

  /** Why an instruction was still in the same stage as the cycle before, and which one held everything up. */
  private stall(seq: number, cycle: number): { cause: CpiCause; culprit: number } {
    const [id, ex, mem, wb] = this.lastStages()
    const bubble = (stage: number, cause: CpiCause) => CAUSES[-this.at(cycle, stage)] === cause
    const held = (stage: number) => {
      const other = this.at(cycle, stage)
      return other > 0 && this.at(cycle - 1, stage) === other ? other : 0
    }
    // The same order in which the pipeline checks for stalls.
    if (held(mem) && bubble(wb, 'dcache')) return { cause: 'dcache', culprit: held(mem) }
    if (held(ex) && bubble(mem, 'muldiv')) return { cause: 'muldiv', culprit: held(ex) }
    if (held(id) && bubble(ex, 'load-use')) return { cause: 'load-use', culprit: held(id) }
    return { cause: 'icache', culprit: seq }
  }

  private explainStall(row: DiagramRow, cycle: number): string {
    const { cause, culprit } = this.stall(row.seq, cycle)
    const load = this.textOf(this.at(cycle, this.names.length - 2))
    const reason: Partial<Record<CpiCause, string>> = {
      dcache: 'missed in the data cache and is waiting for its line.',
      muldiv: 'needs several cycles in EX to multiply or divide.',
      'load-use': `needs the value that ${load} is still loading. A load's result is ready one cycle too late to forward.`,
      icache: 'missed in the instruction cache and is waiting for its line.',
    }
    const why = `${this.textOf(culprit)}${culprit === row.seq ? '' : ', ahead of it,'} ${reason[cause]}`
    return culprit === row.seq ? why : `${row.text} waits because ${why}`
  }

  /** The oldest instruction of the first wrong path after instruction `after`, or of the first one if there is none. */
  findMispredict(after: number): { seq: number; cycle: number } | null {
    const execute = this.names.length - 3
    const mark = -CAUSES.indexOf('mispredict')
    let first: { seq: number; cycle: number } | null = null
    for (let cycle = Math.max(1, this.maxCycle - HISTORY + 2); cycle <= this.cycle; cycle++) {
      // A squash always turns the instruction in IF into a bubble one stage on. If IF still holds the same
      // instruction, that bubble is an old one waiting out a stall.
      if (this.at(cycle + 1, 1) !== mark || this.at(cycle + 1, 0) === this.at(cycle, 0)) continue
      let stage = execute - 1
      while (this.at(cycle, stage) <= 0) stage--
      const seq = this.at(cycle, stage)
      if (seq > after) return { seq, cycle }
      first ??= { seq, cycle }
    }
    return first
  }

  private lastStages(): [number, number, number, number] {
    const n = this.names.length
    return [n - 4, n - 3, n - 2, n - 1]
  }
}

function summarise(data: ArrayLike<number>, start: number): number[] {
  const group = Math.ceil(data.length / 1024)
  return Array.from({ length: Math.ceil(data.length / group) }, (_, cell) => {
    let furthest = start
    for (let i = cell * group; i < Math.min(data.length, (cell + 1) * group); i++) {
      if (Math.abs((data[i] as number) - start) > Math.abs(furthest - start)) furthest = data[i] as number
    }
    return furthest
  })
}

const accesses = ({ stats }: Cache) => stats.hits + stats.misses

const plural = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`

export function describeHalt(halt: Halt): string {
  return halt.kind === 'exit'
    ? `Finished with exit code ${halt.code}`
    : `Stopped at 0x${halt.pc.toString(16)}: ${halt.reason}`
}
