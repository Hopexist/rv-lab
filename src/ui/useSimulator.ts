import { useCallback, useEffect, useRef, useState } from 'react'
import type { Diagnostic, MachineConfig } from '../core/index.ts'
import type { DiagramWindow, Request, Selection, Update } from '../worker/protocol.ts'

export type SimState = Extract<Update, { type: 'state' }>

export interface Watch {
  diagram: DiagramWindow
  memory: number
  selected: Selection | null
}

/** Runs the simulator in a Web Worker and keeps the latest state it sent. */
export function useSimulator() {
  const worker = useRef<Worker | null>(null)
  const [state, setState] = useState<SimState | null>(null)
  const [diagnostics, setDiagnostics] = useState<Diagnostic[]>([])
  /** Answer to the last search. A new object each time, even for the same place. */
  const [found, setFound] = useState<Extract<Update, { type: 'found' }> | null>(null)
  const [failure, setFailure] = useState<string | null>(null)

  useEffect(() => {
    const w = new Worker(new URL('../worker/worker.ts', import.meta.url), { type: 'module' })
    w.onmessage = ({ data }: MessageEvent<Update>) => {
      if (data.type === 'rejected') {
        setDiagnostics(data.diagnostics)
      } else if (data.type === 'found') {
        setFound(data)
      } else {
        setDiagnostics([])
        setState(data)
      }
    }
    w.onerror = (event) => { setFailure(event.message || 'The simulator could not start.') }
    worker.current = w
    return () => { w.terminate() }
  }, [])

  const send = useCallback((request: Request) => { worker.current?.postMessage(request) }, [])
  const load = useCallback((source: string, config: MachineConfig) => {
    setFailure(null)
    send({ type: 'load', source, config })
  }, [send])
  const watch = useCallback((w: Watch) => { send({ type: 'watch', ...w }) }, [send])
  return { state, found, diagnostics, failure, send, load, watch }
}
