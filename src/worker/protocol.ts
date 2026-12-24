import type { Diagnostic, MachineConfig } from '../core/index.ts'
import { Session, type DiagramRow, type View } from './session.ts'

/** What the page sends to the worker. */
export type Request =
  | { type: 'load'; source: string; config: MachineConfig }
  | { type: 'step'; cycles: number }
  | { type: 'step-instruction' }
  | { type: 'back'; cycles: number }
  | { type: 'go-to'; cycle: number }
  /** Asks for the next wrong path after an instruction. The answer is a `found` update. */
  | { type: 'find-mispredict'; after: number }
  | { type: 'run' }
  | { type: 'pause' }
  | { type: 'reset' }
  /** Which part of the diagram and of memory to send along with every update. */
  | { type: 'watch'; diagram: DiagramWindow; memory: number; selected: Selection | null }

export interface DiagramWindow {
  /** First instruction to show, or null to follow the newest. */
  first: number | null
  count: number
}

/** A cell of the diagram the user asked about. */
export interface Selection {
  seq: number
  cycle: number
}

export const MEMORY_BYTES = 256

/** What the worker sends back. */
export type Update =
  | { type: 'state'; view: View; rows: DiagramRow[]; memoryStart: number; memory: number[]; running: boolean; explanation: string | null }
  | { type: 'found'; selection: Selection | null }
  | { type: 'rejected'; diagnostics: Diagnostic[] }

const SLICE_MS = 30

/**
 * Runs the simulator side of the protocol. `defer` calls back after letting waiting messages in, which
 * is what makes pausing possible.
 */
export function createHandler(
  post: (update: Update) => void, defer: (callback: () => void) => void, now: () => number,
): (request: Request) => void {
  let session: Session | null = null
  let loaded: { source: string; config: MachineConfig } | null = null
  let diagram: DiagramWindow = { first: null, count: 40 }
  let memoryStart = 0x80100000
  let selected: Selection | null = null
  /** Changes whenever a run must stop, so that a slice already scheduled does nothing. */
  let run = 0
  let running = false

  const update = () => {
    if (!session) return
    const view = session.view()
    const first = diagram.first ?? Math.max(1, view.lastSeq - diagram.count + 1)
    post({
      type: 'state', view, rows: session.diagram(first, diagram.count), memoryStart,
      memory: session.memory(memoryStart, MEMORY_BYTES), running,
      explanation: selected && session.explain(selected.seq, selected.cycle),
    })
  }
  const slice = (id: number) => {
    if (id !== run || !session) return
    const end = now() + SLICE_MS
    while (!session.halted && now() < end) session.step(500)
    if (session.halted) running = false
    update()
    if (running) defer(() => slice(id))
  }
  const load = () => {
    if (!loaded) return
    const { result, session: next } = Session.load(loaded.source, loaded.config)
    session = next
    if (result.ok) update()
    else post({ type: 'rejected', diagnostics: result.diagnostics })
  }

  return (request) => {
    if (request.type === 'watch') {
      diagram = request.diagram
      memoryStart = request.memory
      selected = request.selected
      if (!running) update()
      return
    }
    if (request.type === 'find-mispredict') {
      post({ type: 'found', selection: session?.findMispredict(request.after) ?? null })
      return
    }
    run++
    running = false
    switch (request.type) {
      case 'load':
        loaded = { source: request.source, config: request.config }
        load()
        return
      case 'reset':
        load()
        return
      case 'run': {
        running = true
        slice(run)
        return
      }
      case 'step': session?.step(request.cycles); break
      case 'step-instruction': session?.stepInstruction(); break
      case 'back': session?.stepBack(request.cycles); break
      case 'go-to': session?.goTo(request.cycle); break
      case 'pause': break
    }
    update()
  }
}
