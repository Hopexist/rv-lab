import { useState } from 'react'
import { CAUSE_INFO, causeColor, infoOf } from '../causes.ts'
import type { CpiCause } from '../../core/index.ts'
import { Editor } from '../Editor.tsx'
import { count, percent, PREDICTOR_NAMES } from '../names.ts'
import { PROGRAMS } from '../programs.ts'
import { Settings } from '../Settings.tsx'
import { useTheme } from '../useTheme.ts'
import type { Desk } from './desk.ts'

const base = import.meta.env.BASE_URL

export function Top({ screen }: { screen: 'Pipeline' | 'Caches' }) {
  const { theme, next } = useTheme()
  const look = new URLSearchParams(location.search).get('look')
  return (
    <header className="d-top">
      <h1>rv-lab</h1>
      <nav aria-label="Screens">
        {[['Pipeline', `design/${look ?? 'a'}`], ['Caches', 'design/caches'], ['Predictors', ''], ['Benchmarks', '']].map(([name, path]) => (
          <a key={name} href={`${base}${path}`} aria-current={name === screen ? 'page' : undefined}>{name}</a>
        ))}
      </nav>
      <button type="button" onClick={next}>Theme: {theme}</button>
    </header>
  )
}

export function Transport({ desk, mispredicts = true }: { desk: Desk; mispredicts?: boolean }) {
  const { view, send, done } = desk
  return (
    <div className="d-transport">
      <select aria-label="Program" value={desk.program} onChange={(e) => { desk.choose(e.target.value) }}>
        {[...PROGRAMS.keys()].map((name) => <option key={name}>{name}</option>)}
      </select>
      <button type="button" className="primary" onClick={desk.run}>{done ? 'Run again' : 'Run'}</button>
      <button type="button" onClick={() => { send({ type: 'back', cycles: 1 }) }} disabled={!view?.cycle}>Step back</button>
      <button type="button" onClick={() => { send({ type: 'step', cycles: 1 }) }} disabled={done}>Step</button>
      {mispredicts && <button type="button" className="next" onClick={desk.nextMispredict}>Next mispredict</button>}
      {view && (
        <label>
          <span>Cycle <output>{count(view.cycle)}</output> of {count(view.maxCycle)}</span>
          <input type="range" min={0} max={view.maxCycle} value={view.cycle} onChange={(e) => { send({ type: 'go-to', cycle: Number(e.target.value) }) }} />
        </label>
      )}
    </div>
  )
}

/** The machine in one row. The full settings open under it. */
export function Machine({ desk }: { desk: Desk }) {
  const { predictor, frontEndDepth, btb, ras, caches } = desk.config
  const size = (n: number) => (n < 1024 ? `${n} B` : `${n / 1024} KiB`)
  const facts = [
    `${PREDICTOR_NAMES[predictor.kind]}, ${size(predictor.bytes)}`, `${frontEndDepth} extra fetch stages`,
    btb === null ? 'no target buffer' : btb === 'ideal' ? 'ideal target buffer' : `${btb.entries}-entry target buffer`,
    ras ? `${ras}-entry return stack` : 'no return stack', caches ? `${size(caches.l1d.size)} L1, ${size(caches.l2.size)} L2` : 'ideal caches',
  ]
  return (
    <details className="d-machine">
      <summary><b>Machine</b><span className="facts-row">{facts.map((f) => <span key={f}>{f}</span>)}</span><u>Change</u></summary>
      <Settings config={desk.config} onChange={desk.configure} />
    </details>
  )
}

export function Mark({ cause }: { cause: CpiCause }) {
  return <i className="mark" style={{ background: causeColor(cause), color: `var(--on-cause-${cause})` }} aria-hidden="true">{infoOf(cause).mark}</i>
}

export function Explanation({ desk }: { desk: Desk }) {
  return (
    <p className="d-why" aria-live="polite">
      {desk.explanation.length
        ? desk.explanation.map((p, i) => (p.code ? <code key={i}>{p.text}</code> : <span key={i}>{p.text}</span>))
        : 'Choose any cell to see what happened in that cycle, or press Next mispredict.'}
    </p>
  )
}

/** Where every cycle went: one bar with letters, and the same numbers in words. */
export function Cycles({ desk }: { desk: Desk }) {
  const { view } = desk
  if (!view) return null
  const present = CAUSE_INFO.filter(({ cause }) => view.stack[cause] > 0)
  return (
    <section className="d-cycles" aria-label="Where cycles went">
      <h2><strong>{view.retired ? (view.cycle / view.retired).toFixed(2) : '–'}</strong> cycles per instruction</h2>
      <div className="bar" aria-hidden="true">
        {present.map(({ cause, mark }) => <i key={cause} style={{ flexGrow: view.stack[cause], background: causeColor(cause), color: `var(--on-cause-${cause})` }}>{mark}</i>)}
      </div>
      <ul>
        {present.map(({ cause, label }) => <li key={cause}><Mark cause={cause} />{label} <b>{percent(view.stack[cause], view.cycle)}</b></li>)}
      </ul>
    </section>
  )
}

export function Legend() {
  return (
    <ul className="d-legend">
      {CAUSE_INFO.filter((c) => c.mark).map(({ cause, label, meaning }) => <li key={cause} title={meaning}><Mark cause={cause} />{label}</li>)}
    </ul>
  )
}

/** The program for reading, with comments that wrap. "Edit" swaps in the real editor. */
export function Code({ desk }: { desk: Desk }) {
  const [editing, setEditing] = useState(false)
  const open = editing || desk.diagnostics.length > 0
  const here = new Set(desk.group.map((r) => desk.lineOf(r)?.number))
  const from = desk.culprit && desk.lineOf(desk.culprit)?.number
  return (
    <section className="d-code" aria-label="Program">
      <header>
        <h2>Program</h2>
        <button type="button" onClick={() => {
          if (open) desk.run()
          setEditing(!open)
        }}>{open ? 'Assemble and run' : 'Edit'}</button>
      </header>
      {open
        ? <Editor source={desk.source} diagnostics={desk.diagnostics} highlight={0} onChange={desk.setSource} />
        : (
          <ol tabIndex={0} aria-label="Program listing">
            {desk.lines.map((l) => (
              <li key={l.number} data-line={l.number === from ? 'culprit' : here.has(l.number) ? 'here' : undefined}>
                <span className="no">{l.number}</span>
                <span className="text">{l.code && <code>{l.code}</code>}{l.comment && <em>{l.comment}</em>}</span>
              </li>
            ))}
          </ol>
        )}
    </section>
  )
}
