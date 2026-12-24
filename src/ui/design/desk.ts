import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { assemble, type MachineConfig } from '../../core/index.ts'
import type { Selection } from '../../worker/protocol.ts'
import type { DiagramRow } from '../../worker/session.ts'
import { tellingCycle } from '../Diagram.tsx'
import { EXAMPLE, PROGRAMS } from '../programs.ts'
import { siteConfig } from '../share.ts'
import { useSimulator } from '../useSimulator.ts'

/** A line of the program, split so that code and comment can be set differently. */
export interface SourceLine {
  number: number
  code: string
  comment: string
}

/** Everything the three mockups share: the live simulator, the program and what is chosen. */
export function useDesk({ count, lead, program: first = EXAMPLE, config: firstConfig = siteConfig }: { count: number; lead: number; program?: string; config?: MachineConfig }) {
  const { state, found, diagnostics, send, load, watch } = useSimulator()
  const [program, setProgram] = useState(first)
  const [source, setSource] = useState(PROGRAMS.get(first) as string)
  const [loaded, setLoaded] = useState(source)
  const [config, setConfig] = useState(firstConfig)
  const [selected, setSelected] = useState<Selection | null>(null)
  const [top, setTop] = useState<number | null>(null)
  const [initial] = useState({ source, config })

  useEffect(() => {
    load(initial.source, initial.config)
    send({ type: 'run' })
  }, [initial, load, send])
  useEffect(() => { watch({ diagram: { first: top, count }, memory: 0x80100000, selected }) }, [watch, top, count, selected])

  const [answered, setAnswered] = useState(found)
  if (found !== answered) {
    setAnswered(found)
    if (found?.selection) {
      setSelected(found.selection)
      setTop(Math.max(1, found.selection.seq - lead))
    }
  }
  /** Each finished run opens on its first mispredict. `stale` is the last state of the run before it. */
  const greet = useRef<{ stale: typeof state } | null>({ stale: null })
  const view = state?.view
  const done = view?.halted != null
  useEffect(() => {
    if (!greet.current || !done || state === greet.current.stale) return
    greet.current = null
    send({ type: 'find-mispredict', after: 0 })
  }, [state, done, send])

  const start = useCallback((nextSource: string, nextConfig: MachineConfig) => {
    setSource(nextSource)
    setLoaded(nextSource)
    setConfig(nextConfig)
    setSelected(null)
    setTop(null)
    greet.current = { stale: state }
    load(nextSource, nextConfig)
    send({ type: 'run' })
  }, [load, send, state])

  const lines = useMemo<SourceLine[]>(() => loaded.replace(/\n$/, '').split('\n').map((text, i) => {
    const hash = text.indexOf('#')
    return { number: i + 1, code: (hash < 0 ? text : text.slice(0, hash)).trimEnd(), comment: hash < 0 ? '' : text.slice(hash + 1).trim() }
  }), [loaded])
  const addresses = useMemo(() => {
    try { return assemble(loaded).lines } catch { return [] }
  }, [loaded])
  const lineOf = useCallback((row: DiagramRow) => lines[(addresses[(row.pc - 0x80000000) / 4] ?? 0) - 1], [lines, addresses])

  const rows = state?.rows ?? []
  const select = (row: DiagramRow, cycle = tellingCycle(row)) => { setSelected({ seq: row.seq, cycle }) }
  const move = (by: number) => {
    const next = rows[rows.findIndex((r) => r.seq === selected?.seq) + by]
    if (next) select(next)
    else page(by)
  }
  const page = (by: number) => {
    if (view) setTop((t) => Math.min(Math.max(view.firstSeq, view.lastSeq - count + 1), Math.max(view.firstSeq, (t ?? view.lastSeq) + by)))
  }
  const at = rows.findIndex((r) => r.seq === selected?.seq)
  const chosen = rows[at]
  const end = (r: DiagramRow) => r.start + r.cells.length - 1
  const thrown = chosen?.end === 'squashed' && selected?.cycle === end(chosen)
  /** The chosen instruction, or everything thrown away together with it. */
  const group = !chosen ? [] : thrown ? rows.filter((r) => r.end === 'squashed' && end(r) === selected.cycle) : [chosen]
  /** The branch or other instruction that threw the group away. */
  const culprit = thrown ? rows.findLast((r) => r.seq < (group[0] as DiagramRow).seq && r.end !== 'squashed') : undefined
  const cause = chosen && selected ? chosen.lost[selected.cycle - chosen.start] ?? null : null

  /** An instruction as the reader wrote it, or disassembled if it is not in the program. */
  const nameOf = (row: DiagramRow) => lineOf(row)?.code.trim().replace(/^\w+:\s*/, '') ?? row.text
  /** The explanation in pieces, with instructions as the reader wrote them. */
  const explanation = useMemo(() => {
    const text = state?.explanation
    if (!text) return []
    const known = [...new Map((state?.rows ?? []).map((r) => [r.text, r])).values()].sort((a, b) => b.text.length - a.text.length)
    let pieces: { code: boolean; text: string }[] = [{ code: false, text }]
    for (const row of known) {
      pieces = pieces.flatMap((p) => p.code ? [p] : p.text.split(row.text).flatMap((rest, i) =>
        [...(i ? [{ code: true, text: lineOf(row)?.code.trim() ?? row.text }] : []), { code: false, text: rest }]))
    }
    return pieces.filter((p) => p.text)
  }, [state, lineOf])

  return {
    state, view, rows, selected, select, move, page, group, culprit, cause, explanation, nameOf, lineOf, lines, send,
    program, source, config, setSource, diagnostics: source === loaded ? diagnostics : [], done,
    choose: (name: string) => { setProgram(name); start(PROGRAMS.get(name) as string, config) },
    configure: (next: MachineConfig) => { start(source, next) },
    run: () => { start(source, config) },
    nextMispredict: () => { send({ type: 'find-mispredict', after: selected?.seq ?? 0 }) },
  }
}
/** Keeps the chosen cell in sight when the diagram is wider than the screen. */
export function useFollow(column: number, ready: boolean) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const element = box.current
    const cell = element?.querySelector<HTMLElement>('[data-on]')
    const name = element?.querySelector<HTMLElement>('.name')
    if (!element || !cell || !name) return
    const left = name.getBoundingClientRect().right
    const right = element.getBoundingClientRect().right
    const { left: from, right: to } = cell.getBoundingClientRect()
    if (from < left || to > right) element.scrollLeft += from - left - (right - left) * 0.65
  }, [column, ready])
  return box
}
export type Desk = ReturnType<typeof useDesk>
