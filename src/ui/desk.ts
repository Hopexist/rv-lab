import { defaultCaches, type CacheHierarchyConfig, type Diagnostic, type MachineConfig } from '../core/index.ts'
import type { DiagramWindow, Request, Selection, Update } from '../worker/protocol.ts'
import { listProgram, type Listing } from './listing.ts'
import { count } from './names.ts'
import { EXAMPLE, PROGRAMS } from './programs.ts'
import { siteConfig, type Shared } from './share.ts'

export const TABS = ['Pipeline', 'Caches', 'Predictors', 'Benchmarks'] as const
export type Tab = (typeof TABS)[number]

/** Small enough that every line of L1 can show the address it holds. */
export const SMALL_CACHES: CacheHierarchyConfig = {
  ...defaultCaches,
  line: 16,
  l1i: { size: 256, ways: 2, replacement: 'lru' },
  l1d: { size: 256, ways: 2, replacement: 'lru' },
  l2: { size: 2048, ways: 4, replacement: 'lru' },
}

/** The Caches screen opens here if nothing was changed: a data miss that L2 can serve, in the middle of the sort. */
export const CACHE_TOUR = { program: 'quicksort-random', cycle: 123_800 }

export interface DeskState {
  tab: Tab
  /** The latest from the simulator. */
  sim: Extract<Update, { type: 'state' }> | null
  /** Errors in the program that was loaded last. */
  diagnostics: Diagnostic[]
  failure: string | null
  /** Name in the menu, or '' for the reader's own program. */
  program: string
  /** What the editor holds, and what was loaded last. */
  source: string
  loaded: string
  /** The last program that assembled, which is the one on screen. */
  listing: Listing | null
  config: MachineConfig
  selected: Selection | null
  message: string
  window: DiagramWindow
  memory: number
  /** The cycle a restarted program is being taken to, until it is there. */
  seeking: number | null
  /** Changes with every restart. */
  run: number
}

type Send = (request: Request) => void
/** Starts a simulator that reports to `receive`, and returns how to talk to it. */
export type Connect = (receive: (update: Update) => void, fail: (message: string) => void) => Send

/** Everything the page knows and can do, apart from drawing it. */
export class Desk {
  private state: DeskState
  private readonly listeners = new Set<() => void>()
  private readonly send: Send
  /** Whether the program that was loaded last has reported. Until then, news is about the one before it. */
  private fresh = false
  /** Every restart ends on an explained mispredict, asked for once the program stops. */
  private greeting: 'waiting' | 'asked' | null = null
  /** What to go back to when the reader leaves the Caches screen without having changed anything. */
  private parked: { from: DeskState; shown: Pick<DeskState, 'source' | 'config'> } | null = null

  constructor(connect: Connect | null, shared: Shared | null = null, message = '') {
    const source = shared?.source ?? (PROGRAMS.get(EXAMPLE) as string)
    this.state = {
      tab: 'Pipeline', sim: null, diagnostics: [], failure: null, program: shared ? '' : EXAMPLE, source, loaded: source,
      listing: listProgram(source), config: shared?.config ?? siteConfig, selected: null, message: '',
      window: { first: null, count: 30 }, memory: 0x80100000, seeking: null, run: 0,
    }
    this.send = connect?.((update) => { this.receive(update) }, (failure) => { this.set({ failure }) }) ?? (() => undefined)
    this.start(source, this.state.config, 'run')
    this.set({ message })
  }

  readonly get = () => this.state
  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  private set(change: Partial<DeskState>): void {
    this.state = { ...this.state, ...change }
    for (const listener of this.listeners) listener()
  }

  private receive(update: Update): void {
    if (update.type === 'rejected') {
      this.greeting = null
      this.set({ diagnostics: update.diagnostics, seeking: null })
    } else if (update.type === 'found') {
      const asked = this.greeting !== 'asked'
      this.greeting = null
      if (update.selection && asked && this.state.tab !== 'Benchmarks') {
        // The answer is on the Pipeline screen, so this program has to stay when the reader is taken there.
        this.parked = null
        this.set({ tab: 'Pipeline' })
      }
      if (update.selection) this.watch({ selected: update.selection, ...(asked && { message: '' }) })
      else if (asked) this.set({ message: 'No mispredicts so far. Run further, or try a program with less regular branches.' })
    } else {
      const { cycle, halted } = update.view
      if (cycle === 0) this.fresh = true
      const there = this.fresh && this.state.seeking !== null && (cycle >= this.state.seeking || halted !== null)
      this.set({ sim: update, diagnostics: [], ...(there && { seeking: null }) })
      if (this.greeting === 'waiting' && this.fresh && cycle > 0 && !update.running) {
        this.greeting = 'asked'
        this.send({ type: 'find-mispredict', after: 0 })
      }
    }
  }

  private watch(change: Partial<Pick<DeskState, 'window' | 'memory' | 'selected' | 'message'>>): void {
    this.set(change)
    const { window: diagram, memory, selected } = this.state
    this.send({ type: 'watch', diagram, memory, selected })
  }

  /** Loads a program, then runs it, takes it to a cycle or leaves it at the start. */
  private start(source: string, config: MachineConfig, then: 'run' | number, selected: Selection | null = null): void {
    this.fresh = false
    this.greeting = null
    this.watch({ selected, message: '' })
    this.greeting = selected || then === 0 ? null : 'waiting'
    this.set({
      source, config, loaded: source, listing: listProgram(source) ?? this.state.listing, run: this.state.run + 1,
      failure: null, seeking: then === 'run' || then === 0 ? null : then,
    })
    this.send({ type: 'load', source, config })
    if (then === 'run') this.send({ type: 'run' })
    else if (then > 0) this.send({ type: 'go-to', cycle: then })
  }

  get edited(): boolean { return this.state.source !== this.state.loaded }
  /** Nothing can be stepped, because the program that was loaded last did not assemble. */
  get broken(): boolean { return this.state.diagnostics.length > 0 }
  get finished(): boolean { return this.state.sim?.view.halted != null }

  readonly choose = (program: string) => {
    this.set({ program })
    this.start(PROGRAMS.get(program) ?? this.state.source, this.state.config, 'run')
  }
  readonly edit = (source: string) => { this.set({ source, program: '' }) }
  /** A change of machine starts over, and stops where the reader was. */
  readonly configure = (config: MachineConfig) => {
    const { sim, source } = this.state
    this.start(source, config, this.finished || sim?.running ? 'run' : (sim?.view.cycle ?? 0))
  }
  readonly toggleRun = () => {
    const { sim, source, config } = this.state
    if (this.edited || this.broken || this.finished) this.start(source, config, 'run')
    else {
      this.greeting = null
      this.set({ message: '' })
      this.send({ type: sim?.running ? 'pause' : 'run' })
    }
  }
  /** Any move through time. */
  readonly move = (request: Extract<Request, { type: 'step' | 'step-instruction' | 'back' | 'go-to' | 'reset' }>) => {
    if (this.broken) return
    this.greeting = null
    this.set({ message: '' })
    this.send(request)
  }
  readonly nextMispredict = () => {
    if (this.broken) return
    this.greeting = null
    this.send({ type: 'find-mispredict', after: this.state.selected?.seq ?? 0 })
  }
  readonly select = (selected: Selection) => { this.watch({ selected, message: '' }) }
  readonly look = (window: DiagramWindow) => {
    const { first, count: rows } = this.state.window
    if (window.first !== first || window.count !== rows) this.watch({ window })
  }
  readonly showMemory = (memory: number) => { this.watch({ memory }) }
  readonly say = (message: string) => { this.set({ message }) }

  readonly open = (tab: Tab) => {
    const before = this.state
    this.set({ tab })
    if (tab === 'Caches' && before.tab !== 'Caches' && !before.config.caches && !this.edited && !this.broken) this.tour(before)
    else if (this.parked && tab !== 'Caches' && tab !== 'Benchmarks') this.leaveTour()
  }

  /** With ideal caches the Caches screen would be empty, so it brings its own until the reader leaves. */
  private tour(from: DeskState): void {
    const { program } = from
    const example = program === EXAMPLE
    const source = example ? (PROGRAMS.get(CACHE_TOUR.program) as string) : from.source
    const config = { ...from.config, caches: SMALL_CACHES }
    if (example) this.set({ program: CACHE_TOUR.program })
    this.start(source, config, example ? CACHE_TOUR.cycle : 'run')
    this.parked = { from, shown: { source, config } }
    this.set({
      message: example
        ? `Small caches and a sorting program, stopped at cycle ${count(CACHE_TOUR.cycle)}. The example comes back when you leave this screen.`
        : 'Small caches are on, so there is something to see. They go off again when you leave this screen.',
    })
  }

  private leaveTour(): void {
    const { from, shown } = this.parked as NonNullable<typeof this.parked>
    this.parked = null
    if (this.state.source !== shown.source || this.state.config !== shown.config) return
    this.set({ program: from.program })
    const cycle = from.sim?.view.cycle ?? 0
    this.start(from.source, from.config, from.sim?.view.halted != null || from.sim?.running ? 'run' : cycle, from.selected)
  }
}
