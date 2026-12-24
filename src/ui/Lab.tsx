import { useEffect, useMemo, useState } from 'react'
import { PREDICTORS, type CpiCause, type PredictorKind } from '../core/index.ts'
import { CAUSE_INFO, causeColor } from './causes.ts'
import { Bars, Lines, Stacks } from './charts.tsx'
import { PREDICTOR_NAMES } from './names.ts'

interface Row {
  kernel: string
  predictor: PredictorKind
  budgetBytes: number
  frontEndDepth: number
  instructions: number
  cycles: number
  mpki: number
  ipc: number
  [key: `cycles:${string}`]: number
}
interface Results {
  commit: string
  accuracy: Row[]
  budget: Row[]
  depth: Row[]
  stacks: Row[]
}

async function fetchResults(): Promise<Results> {
  const [accuracy, budget, depth, stacks] = await Promise.all([
    import('../../bench/results/accuracy.json'), import('../../bench/results/budget.json'),
    import('../../bench/results/depth.json'), import('../../bench/results/cpi-stacks.json'),
  ])
  const rows = (m: { default: { rows: unknown[] } }) => m.default.rows as Row[]
  return { commit: accuracy.default.commit, accuracy: rows(accuracy), budget: rows(budget), depth: rows(depth), stacks: rows(stacks) }
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length
const geomean = (xs: number[]) => Math.exp(mean(xs.map(Math.log)))
const ALL = 'all'
const BUDGETS = [1024, 4096, 16384, 65536]
const DEPTHS = [0, 3, 7, 11, 15]
/** Colors belong to predictors, so a filter never repaints the ones that stay. */
const SERIES: readonly PredictorKind[] = ['tage', 'gshare', 'local', 'bimodal', 'perceptron', 'tournament', 'one-bit', 'btfn']
const seriesColor = (kind: PredictorKind) => (SERIES.includes(kind) ? `var(--series-${SERIES.indexOf(kind) + 1})` : kind === 'perfect' ? 'var(--ink)' : 'var(--ink-2)')

export function Lab() {
  const [results, setResults] = useState<Results | null>(null)
  const [failed, setFailed] = useState(false)
  const [chosen, setChosen] = useState<readonly PredictorKind[]>(['bimodal', 'gshare', 'tage'])
  const [kernel, setKernel] = useState(ALL)
  const [budget, setBudget] = useState(4096)
  const [depth, setDepth] = useState(7)
  useEffect(() => { fetchResults().then(setResults, () => { setFailed(true) }) }, [])

  const data = useMemo(() => {
    if (!results) return null
    const here = (rows: Row[]) => rows.filter((r) => kernel === ALL || r.kernel === kernel)
    const kinds = PREDICTORS.filter((k) => chosen.includes(k))
    const mpki = (rows: Row[]) => (rows.length ? mean(rows.map((r) => r.mpki)) : null)
    const ipc = (rows: Row[]) => (rows.length ? geomean(rows.map((r) => r.ipc)) : null)
    const series = (kind: PredictorKind, points: { x: string; y: number | null }[]) =>
      ({ name: PREDICTOR_NAMES[kind], color: seriesColor(kind), points })
    const atBudget = (kind: PredictorKind) =>
      // Predictors without tables have no budget, so they are the same at every one.
      here([...results.budget, ...results.accuracy.filter((r) => ['not-taken', 'btfn', 'perfect'].includes(r.predictor)).flatMap((r) => BUDGETS.map((budgetBytes) => ({ ...r, budgetBytes })))])
        .filter((r) => r.predictor === kind)
    const base = new Map(results.depth.filter((r) => r.predictor === 'not-taken' && r.frontEndDepth === depth).map((r) => [r.kernel, r.cycles]))
    return {
      kinds,
      kernels: [...new Set(results.accuracy.map((r) => r.kernel))],
      table: kinds.map((kind) => {
        const deep = here(results.depth).filter((r) => r.predictor === kind && r.frontEndDepth === depth)
        return {
          kind,
          mpki: mpki(atBudget(kind).filter((r) => r.budgetBytes === budget)),
          ipc: ipc(deep),
          speedup: deep.length ? geomean(deep.map((r) => (base.get(r.kernel) as number) / r.cycles)) : null,
        }
      }),
      perKernel: here(results.accuracy).length
        ? [...new Set(here(results.accuracy).map((r) => r.kernel))].map((name) => ({
            name,
            bars: kinds.map((kind) => ({
              name: PREDICTOR_NAMES[kind], color: seriesColor(kind),
              value: atBudget(kind).find((r) => r.kernel === name && r.budgetBytes === budget)?.mpki ?? 0,
            })),
          }))
        : [],
      byBudget: kinds.map((kind) => series(kind, BUDGETS.map((b) => ({ x: `${b / 1024} KiB`, y: mpki(atBudget(kind).filter((r) => r.budgetBytes === b)) })))),
      byDepth: kinds.map((kind) => series(kind, DEPTHS.map((f) => ({ x: String(f), y: ipc(here(results.depth).filter((r) => r.predictor === kind && r.frontEndDepth === f)) })))),
      stacks: here(results.stacks).filter((r) => chosen.includes(r.predictor)).sort((a, b) => a.kernel.localeCompare(b.kernel)).map((r) => ({
        name: `${r.kernel}, ${PREDICTOR_NAMES[r.predictor]}`,
        parts: CAUSE_INFO.map(({ cause, label, mark }) => ({ name: label, mark, color: causeColor(cause), ink: `var(--on-cause-${cause})`, value: (r[`cycles:${cause as CpiCause}`] ?? 0) / r.instructions })),
      })),
    }
  }, [results, chosen, kernel, budget, depth])

  if (failed) return <section className="notice"><h2>The results did not load</h2><p>Reload the page to try again.</p></section>
  if (!results || !data) return <p className="notice">Loading results…</p>

  const exportCsv = () => {
    const rows = [...new Map([...results.accuracy, ...results.budget, ...results.depth, ...results.stacks].map((r) => [JSON.stringify(r), r])).values()]
      .filter((r) => chosen.includes(r.predictor) && (kernel === ALL || r.kernel === kernel))
    const columns = Object.keys(results.accuracy[0] ?? {}) as (keyof Row)[]
    const csv = [['commit', ...columns].join(','), ...rows.map((r) => [results.commit, ...columns.map((c) => r[c])].join(','))].join('\n')
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([`${csv}\n`], { type: 'text/csv' }))
    link.download = 'rv-lab-results.csv'
    link.click()
    URL.revokeObjectURL(link.href)
  }
  const where = kernel === ALL ? `mean of all ${data.kernels.length} kernels` : kernel
  const studyDepth = results.accuracy[0]?.frontEndDepth

  return (
    <div className="lab">
      <form className="filters" onSubmit={(e) => { e.preventDefault() }}>
        <fieldset>
          <legend>Predictors</legend>
          {PREDICTORS.map((kind) => (
            <label key={kind} className="check">
              <input type="checkbox" checked={chosen.includes(kind)}
                onChange={(e) => { setChosen(e.target.checked ? [...chosen, kind] : chosen.filter((k) => k !== kind)) }} />
              <i className="key" style={{ background: seriesColor(kind) }} aria-hidden="true" />{PREDICTOR_NAMES[kind]}
            </label>
          ))}
        </fieldset>
        <label>Program
          <select value={kernel} onChange={(e) => { setKernel(e.target.value) }}>
            <option value={ALL}>All {data.kernels.length} kernels</option>
            {data.kernels.map((k) => <option key={k}>{k}</option>)}
          </select>
        </label>
        <label>Budget
          <select value={budget} onChange={(e) => { setBudget(Number(e.target.value)) }}>
            {BUDGETS.map((b) => <option key={b} value={b}>{b / 1024} KiB</option>)}
          </select>
        </label>
        <label>Extra fetch stages
          <select value={depth} onChange={(e) => { setDepth(Number(e.target.value)) }}>{DEPTHS.map((f) => <option key={f}>{f}</option>)}</select>
        </label>
        <button type="button" onClick={exportCsv} disabled={!chosen.length}>Export CSV</button>
      </form>

      {!data.kinds.length ? <p className="notice">Choose at least one predictor.</p> : (
        <>
          <section aria-labelledby="lab-summary">
            <h2 id="lab-summary">Side by side, {where}</h2>
            <div className="scroll-x" tabIndex={0} role="group" aria-label="Summary">
              <table className="summary">
                <thead><tr><th scope="col">Predictor</th><th scope="col">Mispredicts per 1,000 instructions, {budget / 1024} KiB</th><th scope="col">Instructions per cycle, {depth} extra stages</th><th scope="col">Speedup over always not taken</th></tr></thead>
                <tbody>
                  {data.table.map((r) => (
                    <tr key={r.kind}><th scope="row">{PREDICTOR_NAMES[r.kind]}</th><td>{r.mpki?.toFixed(2)}</td><td>{r.ipc?.toFixed(3)}</td><td>{r.speedup?.toFixed(2)}×</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="hint">
              Speedup compares with always guessing not taken on the same pipeline, with {depth} extra fetch stages
              {kernel === ALL ? `, as a geometric mean over ${data.kernels.length} small programs` : ''}.
            </p>
          </section>
          <Bars title={`Mispredicts per 1,000 instructions at ${budget / 1024} KiB`} note={`${studyDepth} extra fetch stages, ideal target buffer and caches. Lower is better.`} groups={data.perKernel} />
          <Lines title={`Speed against pipeline depth, ${where}`} note="4 KiB predictors. A deeper front end makes each wrong guess cost more. Higher is better." xLabel="Extra fetch stages" yLabel="Instructions per cycle" series={data.byDepth} digits={3} />
          <Lines title={`Mispredicts against storage, ${where}`} note={`${studyDepth} extra fetch stages. Lower is better.`} xLabel="Predictor storage" yLabel="Mispredicts per 1,000 instructions" series={data.byBudget} digits={2} />
          {data.stacks.length > 0
            ? <Stacks title="Where cycles go with real caches" note={`4 KiB predictors, ${results.stacks[0]?.frontEndDepth} extra fetch stages, 512-entry target buffer.`} unit="cycles per instruction" bars={data.stacks} />
            : <p className="notice">Cycle breakdowns were measured for always not taken, bimodal, TAGE-lite and perfect prediction. Choose one of those to see them.</p>}
        </>
      )}
      <p className="hint">Every number comes from <code>bench/results/</code>, produced by <code>npm run bench</code> at commit <code>{results.commit}</code>. They describe this project&apos;s own model, not a real chip.</p>
    </div>
  )
}
