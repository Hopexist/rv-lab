import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import type { MachineConfig } from '../core/index.ts'
import type { DiagramRow } from '../worker/session.ts'
import { Caches } from './Caches.tsx'
import { Desk, TABS, type Tab } from './desk.ts'
import { Diagram } from './Diagram.tsx'
import { goToPlace } from './Editor.tsx'
import { Lab } from './Lab.tsx'
import { CpiStack, DiagramKey, MemoryView, Registers, Stages } from './Machine.tsx'
import { count } from './names.ts'
import { Predictors } from './Predictors.tsx'
import { Program } from './Program.tsx'
import { PROGRAMS } from './programs.ts'
import { explained } from './rows.ts'
import { Machine } from './Settings.tsx'
import { encodeShare } from './share.ts'
import { useTheme } from './useTheme.ts'

const SHORTCUTS = [
  ['Space', 'Run or pause'], ['→', 'Next cycle'], ['←', 'Previous cycle'], ['N', 'Next instruction to finish'],
  ['M', 'Next mispredict'], ['R', 'Back to the start'], ['?', 'Show or hide this list'],
] as const

export function App({ desk: given }: { desk?: Desk }) {
  const [desk] = useState(() => given ?? new Desk(null))
  const { tab, sim, diagnostics, failure, program, source, listing, config, selected, message, seeking, run } =
    useSyncExternalStore(desk.subscribe, desk.get, desk.get)
  const { theme, palette, next: nextTheme } = useTheme()
  const [hovered, setHovered] = useState<DiagramRow | null>(null)
  const [help, setHelp] = useState(false)
  const [editing, setEditing] = useState(false)

  const view = sim?.view
  const running = sim?.running ?? false
  const { finished, edited, broken } = desk
  const wrong = diagnostics[0]
  const status = failure ?? (wrong ? `Line ${wrong.line} does not assemble: ${wrong.message}. The rest of the page still shows the last program that ran.`
    : message || (seeking !== null ? `Running to cycle ${count(seeking)}` : running ? 'Running' : (view?.halted ?? 'Paused')))
  const toggleRun = useCallback(() => {
    desk.toggleRun()
    setEditing(false)
  }, [desk])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement
      if (event.ctrlKey || event.metaKey || event.altKey || target.closest('textarea, select, input:not([type=range], [type=checkbox], [type=radio])')) return
      if (event.key === ' ' && target.closest('button, summary, a, input')) return // Space presses the button
      const act: Record<string, () => void> = {
        ' ': toggleRun,
        ArrowRight: () => { desk.move({ type: 'step', cycles: 1 }) },
        ArrowLeft: () => { desk.move({ type: 'back', cycles: 1 }) },
        n: () => { desk.move({ type: 'step-instruction' }) },
        m: desk.nextMispredict,
        r: () => { desk.move({ type: 'reset' }) },
        '?': () => { setHelp((h) => !h) },
      }
      const run = act[event.key.length === 1 ? event.key.toLowerCase() : event.key]
      if (!run || (target.closest('[role=tablist], [role=grid], input') && event.key.startsWith('Arrow'))) return
      event.preventDefault()
      run()
    }
    addEventListener('keydown', onKey)
    return () => { removeEventListener('keydown', onKey) }
  }, [toggleRun, desk])

  const share = async () => {
    const link = `${location.origin}${location.pathname}#${encodeShare({ source, config })}`
    history.replaceState(null, '', link)
    try {
      await navigator.clipboard.writeText(link)
      desk.say('Link copied. It holds the program and the settings.')
    } catch {
      desk.say('The link is in the address bar. It holds the program and the settings.')
    }
  }

  const { group, culprit } = useMemo(() => explained(sim?.rows ?? [], selected), [sim, selected])
  const lineOf = (row: DiagramRow | undefined) => row && listing?.lineAt(row.pc)?.number
  const here = new Set((hovered ? [hovered] : group).flatMap((r) => lineOf(r) ?? []))
  const explanation = selected && sim?.explanation ? listing?.pieces(sim.explanation) : null

  return (
    <>
      <header className="top">
        <h1>rv-lab</h1>
        <Tabs tab={tab} onTab={desk.open} />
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

      <main id="panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
        {tab === 'Benchmarks' ? <Lab /> : (
          <>
            <div className="controls">
              <select aria-label="Program" value={program} onChange={(e) => {
                setEditing(false)
                desk.choose(e.target.value)
              }}>
                {!program && <option value="">your program</option>}
                {[...PROGRAMS.keys()].map((name) => <option key={name}>{name}</option>)}
              </select>
              <button type="button" className="primary" onClick={toggleRun}>{running ? 'Pause' : edited ? 'Assemble and run' : finished ? 'Run again' : 'Run'}</button>
              <button type="button" onClick={() => { desk.move({ type: 'back', cycles: 1 }) }} disabled={broken || !view?.cycle}>Step back</button>
              <button type="button" onClick={() => { desk.move({ type: 'step', cycles: 1 }) }} disabled={broken || finished}>Step</button>
              <button type="button" onClick={() => { desk.move({ type: 'reset' }) }} disabled={broken}>Reset</button>
              <button type="button" onClick={desk.nextMispredict} disabled={broken}>Next mispredict</button>
              {view && (
                <label className="timeline">
                  <span>Cycle <output>{count(view.cycle)}</output> of {count(view.maxCycle)}</span>
                  <input type="range" disabled={broken} min={0} max={view.maxCycle} value={view.cycle} onChange={(e) => { desk.move({ type: 'go-to', cycle: Number(e.target.value) }) }} />
                </label>
              )}
            </div>
            <div className="machine-row">
              <Machine config={config} onChange={desk.configure} />
              <p className={wrong || failure ? 'status bad' : 'status'} role="status">{status}
                {wrong && tab === 'Pipeline' && <button type="button" onClick={() => { goToPlace(wrong) }}>Go to line {wrong.line}</button>}
              </p>
            </div>
            {view && tab === 'Pipeline' && (
              <>
                <Diagram rows={sim.rows} listing={listing} firstSeq={view.firstSeq} lastSeq={view.lastSeq} now={finished ? -1 : view.cycle + 1}
                  selected={selected} hovered={hovered?.seq ?? null} theme={palette} run={run} onSelect={desk.select} onHover={setHovered}
                  onWindow={(first, rows) => { desk.look({ first, count: rows }) }}>
                  <p className="explanation" aria-live="polite">
                    {explanation?.map(({ code, text }, i) => (code ? <code key={i}>{text}</code> : text))
                      ?? (broken ? 'Fix the program and run it to have cycles explained again.' : 'Choose any cell to see what happened in that cycle, or press Next mispredict.')}
                  </p>
                </Diagram>
                <DiagramKey tip={!broken} />
                <CpiStack view={view} />
                <div className="below">
                  <Program listing={listing} source={source} diagnostics={edited ? [] : diagnostics} edited={edited} open={editing || edited || broken} focus={editing}
                    here={here} culprit={hovered ? undefined : lineOf(culprit)} onChange={desk.edit}
                    onOpen={() => { setEditing(true) }} onClose={() => {
                      if (edited) desk.toggleRun()
                      setEditing(false)
                    }} />
                  <Registers view={view} />
                </div>
                <Stages view={view} listing={listing} />
                <MemoryView start={sim.memoryStart} bytes={sim.memory} onStart={desk.showMemory} />
              </>
            )}
            {view && tab === 'Caches' && <Caches view={view} config={config} theme={palette} seeking={seeking} onCaches={(caches) => { desk.configure({ ...config, caches } satisfies MachineConfig) }} />}
            {view && tab === 'Predictors' && <Predictors view={view} listing={listing} config={config} theme={palette} />}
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
