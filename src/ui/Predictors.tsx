import { useMemo } from 'react'
import type { MachineConfig } from '../core/index.ts'
import type { Prediction, PredictorView, View } from '../worker/session.ts'
import { Grid, tokens } from './Grid.tsx'
import type { Listing } from './listing.ts'
import { count, hex, percent, PREDICTOR_NAMES } from './names.ts'

const outcome = (taken: boolean) => (taken ? 'taken' : 'not taken')

function verdict({ taken, actual }: Prediction): string {
  if (actual === null) return 'never finished'
  return actual === taken ? 'right' : `wrong, it was ${outcome(actual)}`
}

interface Props {
  view: View
  listing: Listing | null
  config: MachineConfig
  theme: string
}

export function Predictors({ view, listing, config, theme }: Props) {
  const { predictor, stats, retired } = view
  const { recent, tables, history, storageBits, btb, btbEntries, ras } = predictor
  const misses = stats.branchMispredicts + stats.jumpMispredicts
  return (
    <div className="predictors">
      <section aria-labelledby="predictor-title">
        <h2 id="predictor-title">{PREDICTOR_NAMES[config.predictor.kind]}</h2>
        <p className="facts">
          {count(storageBits)} bits of storage. {count(stats.branchMispredicts)} of {count(stats.branches)} branches
          mispredicted ({percent(stats.branchMispredicts, stats.branches)}), or {retired ? ((1000 * misses) / retired).toFixed(2) : '0'} mispredicts per 1,000 instructions, counting jumps.
        </p>
        <h3>Global history</h3>
        <p className="history" aria-label={`Outcomes of the last 32 branches, newest last: ${history}`}>
          {[...history].map((bit, i) => <span key={i} data-bit={bit}>{bit}</span>)}
        </p>
        <p className="hint">1 is taken, 0 is not taken. The newest branch is on the right.</p>
      </section>

      <section aria-labelledby="recent-title">
        <h2 id="recent-title">Latest predictions</h2>
        {recent.length === 0
          ? <p>No branch has been predicted yet. Step or run the program.</p>
          : (
            <div className="scroll-x" tabIndex={0} role="group" aria-label="Latest predictions">
              <table className="recent">
                <thead><tr><th scope="col">Cycle</th><th scope="col">Branch</th><th scope="col">How</th><th scope="col">Predicted</th><th scope="col">Result</th></tr></thead>
                <tbody>
                  {recent.slice(0, 16).map((p) => (
                    <tr key={p.seq} data-verdict={p.actual === null ? 'open' : p.actual === p.taken ? 'right' : 'wrong'}>
                      <td>{count(p.cycle)}</td><td><code>{listing?.pieces(p.text).map((piece) => piece.text) ?? p.text}</code></td><td>{p.how}</td><td>{outcome(p.taken)}</td><td>{verdict(p)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
      </section>

      {tables.map((table) => <Table key={table.name} table={table} theme={theme} />)}

      <section aria-labelledby="targets-title">
        <h2 id="targets-title">Targets</h2>
        <h3>Return address stack</h3>
        <p>{ras.length ? ras.map((a) => hex(a)).join(', ') : config.ras ? 'Empty.' : 'Turned off.'}</p>
        <h3>Branch target buffer</h3>
        {config.btb === 'ideal' ? <p>Ideal: every target is known in advance.</p>
          : !btbEntries ? <p>Turned off.</p>
          : (
            <>
              <p>{btb.length} of {btbEntries} entries {btb.length === 64 ? 'shown' : 'in use'}.</p>
              <ul className="btb">{btb.map((e) => <li key={e.pc}><code>{hex(e.pc)}</code> goes to <code>{hex(e.target)}</code></li>)}</ul>
            </>
          )}
      </section>
    </div>
  )
}

function Table({ table, theme }: { table: PredictorView['tables'][number]; theme: string }) {
  const { name, entries, max, start, cells } = table
  const colors = useMemo(() => {
    void theme // the tokens change with it
    const [low, middle, high] = tokens(['--cell-low', '--cell-empty', '--cell-high'])
    // Distance from the starting value, on either side of it.
    return cells.map((v) => {
      if (v === start) return middle
      const reach = v > start ? max - start : Math.max(1, name === 'weights' ? max : start)
      const share = Math.round(25 + 75 * Math.min(1, Math.abs(v - start) / reach))
      return `color-mix(in oklab, ${v > start ? high : low} ${share}%, ${middle})`
    })
  }, [cells, max, start, name, theme])
  const used = cells.filter((v) => v !== start).length
  const group = Math.ceil(entries / cells.length)
  return (
    <section className="table" aria-label={name}>
      <h2>{name[0]?.toUpperCase()}{name.slice(1)}</h2>
      <p className="facts">
        {count(entries)} entries, from {name === 'weights' ? -max : 0} to {max}, starting at {start}.
        {group > 1 && ` Each cell stands for ${group} entries and shows the one that moved furthest.`}
      </p>
      <Grid colors={colors} group={1} cell={12} theme={theme} label={`${name}: ${used} of ${cells.length} cells have moved from their starting value`} />
    </section>
  )
}
