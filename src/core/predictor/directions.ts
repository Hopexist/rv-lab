import type { PredictorKind } from '../config.ts'

/** One table of a predictor, for display. */
export interface TableView {
  name: string
  data: Uint8Array | Int8Array | Uint16Array | Int32Array
  /** Largest value an entry can hold, and the value it starts with. */
  max: number
  start: number
}

/**
 * Guesses whether a conditional branch is taken. `lo` and `hi` hold the outcomes of the last 64
 * branches as the predictor saw them, newest in bit 0 of `lo`. update() gets the same history and
 * `lookup` the prediction was made with, so that it trains the entries that were really consulted.
 */
export interface DirectionPredictor {
  /** Everything it stores: tables, tags, counters and histories. */
  readonly storageBits: number
  readonly tables: TableView[]
  /** Set by predict(): state of the predictor's own that chose the entry, which may change before the branch resolves. */
  readonly lookup: number
  predict(pc: number, lo: number, hi: number, backward: boolean): boolean
  /** Without `lookup`, the branch counts as predicted just now. */
  update(pc: number, lo: number, hi: number, taken: boolean, lookup?: number): void
  /** How the prediction for this branch is reached right now, in words. */
  explain(pc: number, lo: number, hi: number): string
}

/** XORs the newest `length` bits of history together in groups of `width` bits. */
export function fold(lo: number, hi: number, length: number, width: number): number {
  if (length <= 32) {
    hi = 0
    if (length < 32) lo &= (1 << length) - 1
  } else if (length < 64) {
    hi &= (1 << (length - 32)) - 1
  }
  const mask = (1 << width) - 1
  let result = 0
  while (lo | hi) {
    result ^= lo & mask
    lo = (lo >>> width) | (hi << (32 - width))
    hi >>>= width
  }
  return result
}

const hex = (x: number) => `0x${x.toString(16).toUpperCase()}`
const word = (pc: number) => pc >>> 2 // the two low bits of an instruction address are always 0

/** Moves a 2-bit counter towards taken (3) or not taken (0). */
function train(table: Uint8Array, index: number, taken: boolean): void {
  const c = table[index] as number
  if (taken ? c < 3 : c > 0) table[index] = taken ? c + 1 : c - 1
}

class Static implements DirectionPredictor {
  readonly lookup = 0
  readonly storageBits = 0
  readonly tables: TableView[] = []
  private readonly useDirection: boolean
  constructor(useDirection: boolean) {
    this.useDirection = useDirection
  }
  predict(_pc: number, _lo: number, _hi: number, backward: boolean): boolean {
    return this.useDirection && backward
  }
  update(): void { /* nothing to learn */ }
  explain(): string {
    return this.useDirection ? 'backward branches are predicted taken, forward ones not taken' : 'always predicts not taken'
  }
}

class OneBit implements DirectionPredictor {
  readonly lookup = 0
  readonly storageBits: number
  readonly tables: TableView[]
  private readonly table: Uint8Array
  private readonly mask: number
  constructor(bits: number) {
    this.table = new Uint8Array(bits)
    this.mask = bits - 1
    this.storageBits = bits
    this.tables = [{ name: 'last outcome', data: this.table, max: 1, start: 0 }]
  }
  predict(pc: number): boolean {
    return this.table[word(pc) & this.mask] === 1
  }
  update(pc: number, _lo: number, _hi: number, taken: boolean): void {
    this.table[word(pc) & this.mask] = taken ? 1 : 0
  }
  explain(pc: number): string {
    return `index ${hex(word(pc) & this.mask)}, last outcome ${this.predict(pc) ? 'taken' : 'not taken'}`
  }
}

/** Counters start at 1, weakly not taken. */
const counters = (entries: number) => new Uint8Array(entries).fill(1)

class Bimodal implements DirectionPredictor {
  readonly lookup = 0
  readonly storageBits: number
  readonly tables: TableView[]
  private readonly table: Uint8Array
  private readonly mask: number
  constructor(bits: number) {
    this.table = counters(bits / 2)
    this.mask = this.table.length - 1
    this.storageBits = bits
    this.tables = [{ name: '2-bit counters', data: this.table, max: 3, start: 1 }]
  }
  predict(pc: number): boolean {
    return (this.table[word(pc) & this.mask] as number) >= 2
  }
  update(pc: number, _lo: number, _hi: number, taken: boolean): void {
    train(this.table, word(pc) & this.mask, taken)
  }
  explain(pc: number): string {
    const index = word(pc) & this.mask
    return `index ${hex(index)}, counter ${this.table[index]}`
  }
}

/** Two levels: each branch's own recent outcomes pick a counter. Histories update when branches resolve. */
class Local implements DirectionPredictor {
  lookup = 0
  readonly storageBits: number
  readonly tables: TableView[]
  private readonly histories: Int32Array
  private readonly table: Uint8Array
  private readonly length: number
  constructor(bits: number) {
    // Half the budget for counters fixes the history length; the rest holds as many histories as fit.
    this.length = Math.log2(bits) - 2
    this.table = counters(2 ** this.length)
    this.histories = new Int32Array(2 ** Math.floor(Math.log2(bits / 2 / this.length)))
    this.storageBits = this.histories.length * this.length + this.table.length * 2
    this.tables = [{ name: 'local histories', data: this.histories, max: this.table.length - 1, start: 0 }, { name: '2-bit counters', data: this.table, max: 3, start: 1 }]
  }
  counterSays(lookup: number): boolean {
    return (this.table[lookup] as number) >= 2
  }
  history(pc: number): number {
    return this.histories[word(pc) & (this.histories.length - 1)] as number
  }
  predict(pc: number): boolean {
    this.lookup = this.history(pc)
    return this.counterSays(this.lookup)
  }
  update(pc: number, _lo: number, _hi: number, taken: boolean, lookup = this.history(pc)): void {
    train(this.table, lookup, taken)
    this.histories[word(pc) & (this.histories.length - 1)] = ((this.history(pc) << 1) | (taken ? 1 : 0)) & (this.table.length - 1)
  }
  explain(pc: number): string {
    const history = this.history(pc)
    return `this branch's history ${history.toString(2).padStart(this.length, '0')}, counter ${this.table[history]}`
  }
}

class Gshare implements DirectionPredictor {
  readonly lookup = 0
  readonly storageBits: number
  readonly tables: TableView[]
  private readonly table: Uint8Array
  private readonly length: number
  constructor(bits: number) {
    this.table = counters(bits / 2)
    this.length = Math.log2(this.table.length)
    this.storageBits = bits + this.length
    this.tables = [{ name: '2-bit counters', data: this.table, max: 3, start: 1 }]
  }
  private index(pc: number, lo: number): number {
    return (word(pc) ^ lo) & (this.table.length - 1)
  }
  predict(pc: number, lo: number): boolean {
    return (this.table[this.index(pc, lo)] as number) >= 2
  }
  update(pc: number, lo: number, _hi: number, taken: boolean): void {
    train(this.table, this.index(pc, lo), taken)
  }
  explain(pc: number, lo: number): string {
    const index = this.index(pc, lo)
    return `gshare index ${hex(index)}, counter ${this.table[index]}`
  }
}

/** Half the budget for gshare, a quarter for local, an eighth for the counters that choose between them. */
class Tournament implements DirectionPredictor {
  lookup = 0
  readonly storageBits: number
  readonly tables: TableView[]
  private readonly global: Gshare
  private readonly local: Local
  private readonly chooser: Uint8Array
  constructor(bits: number) {
    this.global = new Gshare(bits / 2)
    this.local = new Local(bits / 4)
    this.chooser = counters(bits / 16)
    this.storageBits = this.global.storageBits + this.local.storageBits + this.chooser.length * 2
    this.tables = [{ name: 'chooser (2 or 3 picks gshare)', data: this.chooser, max: 3, start: 1 }, ...this.global.tables, ...this.local.tables]
  }
  private useGlobal(pc: number): boolean {
    return (this.chooser[word(pc) & (this.chooser.length - 1)] as number) >= 2
  }
  predict(pc: number, lo: number): boolean {
    const local = this.local.predict(pc)
    this.lookup = this.local.lookup
    return this.useGlobal(pc) ? this.global.predict(pc, lo) : local
  }
  update(pc: number, lo: number, hi: number, taken: boolean, lookup = this.local.history(pc)): void {
    const global = this.global.predict(pc, lo)
    if (global !== this.local.counterSays(lookup)) train(this.chooser, word(pc) & (this.chooser.length - 1), global === taken)
    this.global.update(pc, lo, hi, taken)
    this.local.update(pc, lo, hi, taken, lookup)
  }
  explain(pc: number, lo: number): string {
    return this.useGlobal(pc) ? `chose gshare: ${this.global.explain(pc, lo)}` : `chose local: ${this.local.explain(pc)}`
  }
}

/** Adds up one signed weight per history bit, and predicts taken when the sum is not negative. */
class Perceptron implements DirectionPredictor {
  readonly lookup = 0
  readonly storageBits: number
  readonly tables: TableView[]
  private readonly weights: Int8Array
  private readonly rows: number
  private readonly length: number
  private readonly threshold: number
  constructor(bits: number) {
    this.length = bits <= 8192 ? 24 : bits <= 32768 ? 32 : bits <= 131072 ? 48 : 62
    this.rows = Math.floor(bits / ((this.length + 1) * 8))
    this.weights = new Int8Array(this.rows * (this.length + 1))
    this.threshold = Math.floor(1.93 * this.length + 14) // from Jimenez and Lin, 2001
    this.storageBits = this.weights.length * 8 + this.length
    this.tables = [{ name: 'weights', data: this.weights, max: 127, start: 0 }]
  }
  private sum(base: number, lo: number, hi: number): number {
    const { weights, length } = this
    let sum = weights[base] as number
    for (let i = 0; i < length; i++) {
      const bit = i < 32 ? (lo >>> i) & 1 : (hi >>> (i - 32)) & 1
      const w = weights[base + 1 + i] as number
      sum += bit ? w : -w
    }
    return sum
  }
  private base(pc: number): number {
    return (word(pc) % this.rows) * (this.length + 1)
  }
  predict(pc: number, lo: number, hi: number): boolean {
    return this.sum(this.base(pc), lo, hi) >= 0
  }
  update(pc: number, lo: number, hi: number, taken: boolean): void {
    const base = this.base(pc)
    const sum = this.sum(base, lo, hi)
    if (sum >= 0 === taken && Math.abs(sum) > this.threshold) return
    const { weights, length } = this
    const nudge = (at: number, up: boolean) => {
      const w = weights[at] as number
      if (up ? w < 127 : w > -128) weights[at] = up ? w + 1 : w - 1
    }
    nudge(base, taken)
    for (let i = 0; i < length; i++) {
      const bit = i < 32 ? (lo >>> i) & 1 : (hi >>> (i - 32)) & 1
      nudge(base + 1 + i, (bit === 1) === taken)
    }
  }
  explain(pc: number, lo: number, hi: number): string {
    return `row ${word(pc) % this.rows}, weighted sum ${this.sum(this.base(pc), lo, hi)}`
  }
}

const TAGE_LENGTHS = [5, 12, 28, 64] as const
const TAG_BITS = 9
const AGEING_BITS = 18

/**
 * A bimodal base and four tagged tables indexed with longer and longer histories. The longest history
 * whose tag matches decides. An entry is a 3-bit counter, a 2-bit usefulness counter and a 9-bit tag.
 */
class TageLite implements DirectionPredictor {
  readonly lookup = 0
  readonly storageBits: number
  readonly tables: TableView[]
  private readonly base: Uint8Array
  private readonly entries: number
  private readonly indexBits: number
  private readonly counter: Uint8Array
  private readonly useful: Uint8Array
  /** 0 means the entry was never used; otherwise tag + 1. */
  private readonly tag: Uint16Array
  private timer = 0

  constructor(bits: number) {
    this.base = counters(bits / 4)
    this.indexBits = Math.log2(bits) - 7
    this.entries = 2 ** this.indexBits
    const total = this.entries * TAGE_LENGTHS.length
    this.counter = new Uint8Array(total).fill(3)
    this.useful = new Uint8Array(total)
    this.tag = new Uint16Array(total)
    this.storageBits = this.base.length * 2 + total * (3 + 2 + TAG_BITS) + 64 + AGEING_BITS
    this.tables = [
      { name: 'base 2-bit counters', data: this.base, max: 3, start: 1 },
      ...TAGE_LENGTHS.map((length, i) => ({
        name: `history ${length}: 3-bit counters`,
        data: this.counter.subarray(i * this.entries, (i + 1) * this.entries),
        max: 7,
        start: 3,
      })),
    ]
  }
  private slot(table: number, pc: number, lo: number, hi: number): number {
    const p = word(pc)
    const index = (p ^ (p >>> this.indexBits) ^ fold(lo, hi, TAGE_LENGTHS[table] as number, this.indexBits)) & (this.entries - 1)
    return table * this.entries + index
  }
  private tagFor(table: number, pc: number, lo: number, hi: number): number {
    const length = TAGE_LENGTHS[table] as number
    const mix = fold(lo, hi, length, TAG_BITS) ^ (fold(lo, hi, length, TAG_BITS - 1) << 1)
    return ((word(pc) ^ mix) & ((1 << TAG_BITS) - 1)) + 1
  }
  /** Longest matching table below `limit`, or -1 for the base. */
  private match(limit: number, pc: number, lo: number, hi: number): number {
    for (let t = limit - 1; t >= 0; t--) {
      if (this.tag[this.slot(t, pc, lo, hi)] === this.tagFor(t, pc, lo, hi)) return t
    }
    return -1
  }
  private read(table: number, pc: number, lo: number, hi: number): boolean {
    if (table < 0) return (this.base[word(pc) & (this.base.length - 1)] as number) >= 2
    return (this.counter[this.slot(table, pc, lo, hi)] as number) >= 4
  }
  predict(pc: number, lo: number, hi: number): boolean {
    return this.read(this.match(TAGE_LENGTHS.length, pc, lo, hi), pc, lo, hi)
  }
  update(pc: number, lo: number, hi: number, taken: boolean): void {
    const { counter, useful, tag } = this
    const provider = this.match(TAGE_LENGTHS.length, pc, lo, hi)
    const guess = this.read(provider, pc, lo, hi)
    if (provider < 0) {
      train(this.base, word(pc) & (this.base.length - 1), taken)
    } else {
      const at = this.slot(provider, pc, lo, hi)
      const other = this.read(this.match(provider, pc, lo, hi), pc, lo, hi)
      const u = useful[at] as number
      if (guess !== other && (guess === taken ? u < 3 : u > 0)) useful[at] = guess === taken ? u + 1 : u - 1
      const c = counter[at] as number
      if (taken ? c < 7 : c > 0) counter[at] = taken ? c + 1 : c - 1
    }
    if (guess !== taken) {
      // Claim a free entry with a longer history. Now and then pass over the first one, or two branches can
      // evict each other from it for ever. A hash of the timer stands in for hardware's random bits.
      const passOver = Math.imul(this.timer, 0x9e3779b1) >>> 30 === 0
      let claim = -1
      for (let t = provider + 1; t < TAGE_LENGTHS.length; t++) {
        if (useful[this.slot(t, pc, lo, hi)] !== 0) continue
        const first = claim < 0
        claim = t
        if (!first || !passOver) break
      }
      if (claim >= 0) {
        const at = this.slot(claim, pc, lo, hi)
        tag[at] = this.tagFor(claim, pc, lo, hi)
        counter[at] = taken ? 4 : 3
      } else {
        // Nothing is free: make the entries in the way easier to claim next time.
        for (let t = provider + 1; t < TAGE_LENGTHS.length; t++) {
          const at = this.slot(t, pc, lo, hi)
          useful[at] = (useful[at] as number) - 1
        }
      }
    }
    this.timer = (this.timer + 1) & ((1 << AGEING_BITS) - 1)
    if (this.timer === 0) for (let i = 0; i < useful.length; i++) useful[i] = (useful[i] as number) >> 1
  }
  explain(pc: number, lo: number, hi: number): string {
    const provider = this.match(TAGE_LENGTHS.length, pc, lo, hi)
    if (provider < 0) return `no tag matched, so base counter ${this.base[word(pc) & (this.base.length - 1)]}`
    const at = this.slot(provider, pc, lo, hi)
    return `tag matched in the ${TAGE_LENGTHS[provider]}-branch history table, index ${hex(at % this.entries)}, counter ${this.counter[at]}`
  }
}

/** `bytes` is the storage budget, a power of two. `perfect` is handled by the front end, which has the trace. */
export function createPredictor(kind: PredictorKind, bytes: number): DirectionPredictor {
  const bits = bytes * 8
  switch (kind) {
    case 'not-taken': case 'perfect': return new Static(false)
    case 'btfn': return new Static(true)
    case 'one-bit': return new OneBit(bits)
    case 'bimodal': return new Bimodal(bits)
    case 'local': return new Local(bits)
    case 'gshare': return new Gshare(bits)
    case 'tournament': return new Tournament(bits)
    case 'perceptron': return new Perceptron(bits)
    case 'tage': return new TageLite(bits)
  }
}
