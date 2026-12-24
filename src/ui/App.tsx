import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { assemble, defaultCaches, type MachineConfig } from '../core/index.ts'
import type { Selection } from '../worker/protocol.ts'
import type { DiagramRow } from '../worker/session.ts'
import { Caches } from './Caches.tsx'
import { CAUSE_INFO, causeColor } from './causes.ts'
import { Diagram } from './Diagram.tsx'
import { Editor } from './Editor.tsx'
import { Lab } from './Lab.tsx'
import { CpiStack, MemoryView, Registers, Stages } from './Machine.tsx'
import { count } from './names.ts'
import { Predictors } from './Predictors.tsx'
import { EXAMPLE, PROGRAMS } from './programs.ts'
import { Settings } from './Settings.tsx'
import { encodeShare, siteConfig, type Shared } from './share.ts'
import { useSimulator } from './useSimulator.ts'
import { useTheme } from './useTheme.ts'

const TABS = ['Pipeline', 'Caches', 'Predictors', 'Benchmarks'] as const
type Tab = (typeof TABS)[number]

const SHORTCUTS = [
  ['Space', 'Run or pause'], ['→', 'Next cycle'], ['←', 'Previous cycle'], ['N', 'Next instruction to finish'],
  ['M', 'Next mispredict'], ['R', 'Back to the start'], ['?', 'Show or hide this list'],
] as const

/** `shared` is the program and settings from a link, if the page was opened with one. */
export function App({ shared = null }: { shared?: Shared | null }) {
  const { state, found, diagnostics, failure, send, load, watch } = useSimulator()
  const { theme, palette, next: nextTheme } = useTheme()
  const [tab, setTab] = useState<Tab>('Pipeline')
  const [program, setProgram] = useState(shared ? '' : EXAMPLE)
  const [source, setSource] = useState(shared?.source ?? (PROGRAMS.get(EXAMPLE) as string))
  const [loadedSource, setLoadedSource] = useState(source)
  const [config, setConfig] = useState<MachineConfig>(shared?.config ?? siteConfig)
  const [diagram, setDiagram] = useState<{ first: number | null; count: number }>({ first: null, count: 24 })
  const [memory, setMemory] = useState(0x80100000)
  const [selected, setSelected] = useState<Selection | null>(null)
  const [hovered, setHovered] = useState<DiagramRow | null>(null)
  const [help, setHelp] = useState(false)
  const [message, setMessage] = useState('')

  /** Restarts the program, and runs it if asked. */
  const start = useCallback((nextSource: string, nextConfig: MachineConfig, run: boolean) => {
    setSource(nextSource)
    setLoadedSource(nextSource)
    setConfig(nextConfig)
    setSelected(null)
    setMessage('')
    load(nextSource, nextConfig)
    if (run) send({ type: 'run' })
  }, [load, send])

  // The first screen shows a finished run.
  useEffect(() => {
    load(shared?.source ?? (PROGRAMS.get(EXAMPLE) as string), shared?.config ?? siteConfig)
    send({ type: 'run' })
  }, [load, send, shared])
  useEffect(() => { watch({ diagram, memory, selected }) }, [watch, diagram, memory, selected])

  const [answered, setAnswered] = useState(found)
  if (found !== answered) {
    setAnswered(found)
    if (found?.selection) setSelected(found.selection)
    setMessage(found?.selection ? '' : 'No mispredicts so far. Run further, or try a program with less regular branches.')
  }

  // The first screen explains a mispredict straight away, so nobody has to go looking for one.
  const greeted = useRef(shared !== null)
  const done = state?.view.halted != null
  useEffect(() => {
    if (greeted.current || !done) return
    greeted.current = true
    send({ type: 'find-mispredict', after: 0 })
  }, [done, send])

  const view = state?.view
  const running = state?.running ?? false
  const finished = view?.halted != null
  const edited = source !== loadedSource
  /** The program did not assemble, so what is on screen belongs to the one before it. */
  const broken = !edited && diagnostics.length > 0
  const status = failure ?? (broken ? 'The program did not assemble. Fix the lines listed under the editor. The rest still shows the last program that ran.'
    : message || (running ? 'Running' : (view?.halted ?? 'Paused')))
  const toggleRun = useCallback(() => {
    if (running) send({ type: 'pause' })
    else if (edited || finished) start(source, config, true)
    else send({ type: 'run' })
  }, [running, edited, finished, send, start, source, config])
  const nextMispredict = useCallback(() => { send({ type: 'find-mispredict', after: selected?.seq ?? 0 }) }, [send, selected])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement
      if (event.ctrlKey || event.metaKey || event.altKey || target.closest('textarea, select, input:not([type=range], [type=checkbox])')) return
      if (event.key === ' ' && target.closest('button, summary, a, input')) return // Space presses the button
      const act: Record<string, () => void> = {
        ' ': toggleRun,
        ArrowRight: () => { send({ type: 'step', cycles: 1 }) },
        ArrowLeft: () => { send({ type: 'back', cycles: 1 }) },
        n: () => { send({ type: 'step-instruction' }) },
        m: nextMispredict,
        r: () => { send({ type: 'reset' }) },
        '?': () => { setHelp((h) => !h) },
      }
      const run = act[event.key.length === 1 ? event.key.toLowerCase() : event.key]
      if (!run || (target.closest('[role=tablist], input') && event.key.startsWith('Arrow'))) return
      event.preventDefault()
      run()
    }
    addEventListener('keydown', onKey)
    return () => { removeEventListener('keydown', onKey) }
  }, [toggleRun, nextMispredict, send])

  const share = async () => {
    const link = `${location.origin}${location.pathname}#${encodeShare({ source, config })}`
    history.replaceState(null, '', link)
    try {
      await navigator.clipboard.writeText(link)
      setMessage('Link copied. It holds the program and the settings.')
    } catch {
      setMessage('The link is in the address bar. It holds the program and the settings.')
    }
  }

  const lines = useMemo(() => {
    try {
      return assemble(loadedSource).lines
    } catch {
      return []
    }
  }, [loadedSource])
  const focusRow = hovered ?? state?.rows.find((r) => r.seq === selected?.seq)
  const highlight = focusRow && !edited ? (lines[(focusRow.pc - 0x80000000) / 4] ?? 0) : 0
  const onWindow = useCallback((first: number | null, rows: number) => {
    setDiagram((d) => (d.first === first && d.count === rows ? d : { first, count: rows }))
  }, [])

  return (
    <>
      <header className="top">
        <h1>rv-lab</h1>
        <p>A RISC-V processor you can watch, one cycle at a time</p>
        <div className="top-actions">
          <button type="button" onClick={() => void share()}>Copy link</button>
          <button type="button" onClick={nextTheme}>Theme: {theme}</button>
          <button type="button" aria-expanded={help} onClick={() => { setHelp(!help) }}>Shortcuts</button>
        </div>
      </header>
      {help && (
        <dl className="shortcuts">
          {SHORTCUTS.map(([key, meaning]) => <div key={key}><dt><kbd>{key}</kbd></dt><dd>{meaning}</dd></div>)}
        </dl>
      )}
      <Tabs tab={tab} onTab={setTab} />

      <main id="panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
        {tab === 'Benchmarks' ? <Lab /> : (
          <>
            <div className="controls">
              <label>Program
                <select value={program} onChange={(e) => {
                  setProgram(e.target.value)
                  start(PROGRAMS.get(e.target.value) ?? source, config, true)
                }}>
                  {!program && <option value="">your program</option>}
                  {[...PROGRAMS.keys()].map((name) => <option key={name}>{name}</option>)}
                </select>
              </label>
              <button type="button" className="primary" onClick={toggleRun}>{running ? 'Pause' : edited ? 'Assemble and run' : finished ? 'Run again' : 'Run'}</button>
              <button type="button" onClick={() => { send({ type: 'back', cycles: 1 }) }} disabled={broken || !view?.cycle}>Step back</button>
              <button type="button" onClick={() => { send({ type: 'step', cycles: 1 }) }} disabled={broken || finished}>Step</button>
              <button type="button" onClick={() => { send({ type: 'reset' }) }} disabled={broken}>Reset</button>
              <button type="button" onClick={nextMispredict} disabled={broken}>Next mispredict</button>
              {view && (
                <label className="timeline">
                  <span>Cycle <output>{count(view.cycle)}</output> of {count(view.maxCycle)}</span>
                  <input type="range" disabled={broken} min={0} max={view.maxCycle} value={view.cycle} onChange={(e) => { send({ type: 'go-to', cycle: Number(e.target.value) }) }} />
                </label>
              )}
              <p className="status" role="status">{status}</p>
            </div>
            <Settings config={config} onChange={(next) => { start(source, next, finished || running) }} />
            {view && state && tab === 'Pipeline' && (
              <div className="workbench">
                <Editor source={source} diagnostics={edited ? [] : diagnostics} highlight={highlight}
                  onChange={(text) => { setSource(text); setProgram('') }} />
                <div className="stage">
                  <Diagram rows={state.rows} firstSeq={view.firstSeq} lastSeq={view.lastSeq} now={finished ? -1 : view.cycle + 1}
                    selected={selected} hovered={hovered?.seq ?? null} theme={palette} onSelect={setSelected} onHover={setHovered} onWindow={onWindow} />
                  <ul className="legend">
                    {CAUSE_INFO.filter((c) => c.mark).map(({ cause, label, mark, meaning }) => (
                      <li key={cause} title={meaning}><i className="key" style={{ background: causeColor(cause), color: `var(--on-cause-${cause})` }}>{mark}</i>{label}</li>
                    ))}
                  </ul>
                  <p className="explanation" aria-live="polite">{state.explanation ?? 'Choose any cell to see what happened in that cycle, or press Next mispredict.'}</p>
                  <Stages view={view} />
                </div>
                <div className="side">
                  <CpiStack view={view} />
                  <Registers view={view} />
                </div>
                <MemoryView start={state.memoryStart} bytes={state.memory} onStart={setMemory} />
              </div>
            )}
            {view && tab === 'Caches' && <Caches view={view} theme={palette} onTurnOn={() => { start(source, { ...config, caches: defaultCaches }, true) }} />}
            {view && tab === 'Predictors' && <Predictors view={view} config={config} theme={palette} />}
          </>
        )}
      </main>
      <footer>
        Cycle counts follow this project&apos;s own documented design, not any real chip. <a href="https://github.com/Hopexist/rv-lab">Source and method</a>
      </footer>
    </>
  )
}

function Tabs({ tab, onTab }: { tab: Tab; onTab: (tab: Tab) => void }) {
  return (
    <div className="tabs" role="tablist" aria-label="Screens" onKeyDown={(event) => {
      const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key]
      if (!step) return
      event.preventDefault()
      const next = TABS[(TABS.indexOf(tab) + step + TABS.length) % TABS.length] as Tab
      onTab(next)
      document.getElementById(`tab-${next}`)?.focus()
    }}>
      {TABS.map((name) => (
        <button key={name} id={`tab-${name}`} type="button" role="tab" aria-selected={tab === name} aria-controls="panel"
          tabIndex={tab === name ? 0 : -1} onClick={() => { onTab(name) }}>{name}</button>
      ))}
    </div>
  )
}
