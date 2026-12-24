import { useMemo, useState } from 'react'
import type { CacheView, View } from '../worker/session.ts'
import { Grid, tokens } from './Grid.tsx'
import { count, hex, percent } from './names.ts'

const STATES = ['empty', 'clean', 'dirty']

export function Caches({ view, theme, onTurnOn }: { view: View; theme: string; onTurnOn: () => void }) {
  if (!view.caches.length) {
    return (
      <section className="notice">
        <h2>The caches are ideal</h2>
        <p>Every access is a hit, so there is nothing to show. Turn on real caches to watch lines arrive and leave.</p>
        <button type="button" className="primary" onClick={onTurnOn}>Turn on real caches</button>
      </section>
    )
  }
  const key = [
    ['--cell-empty', 'Empty'], ['--stage-ID', 'Clean'], ['--stage-WB', 'Dirty: newer than memory'],
    ['--cause-base', 'Last access, a hit'], ['--cause-mispredict', 'Last access, a miss'],
  ]
  return (
    <div className="caches">
      <div>
        <p>Each column is a set and each square one line. Choose a square to see what it holds, or step the program to watch lines come and go.</p>
        <ul className="legend">{key.map(([color, name]) => <li key={name}><i className="key" style={{ background: `var(${color})` }} />{name}</li>)}</ul>
      </div>
      {view.caches.map((cache) => <CachePanel key={cache.name} cache={cache} theme={theme} />)}
    </div>
  )
}

function CachePanel({ cache, theme }: { cache: CacheView; theme: string }) {
  const [chosen, setChosen] = useState(0)
  const { name, sets, ways, state, lines, lineBytes, stats, events } = cache
  const index = Math.min(chosen, sets * ways - 1)
  const [set, way] = [Math.floor(index / ways), index % ways]
  const last = events.at(-1)
  const colors = useMemo(() => {
    const [empty, clean, dirty, hit, miss] = tokens(['--cell-empty', '--stage-ID', '--stage-WB', '--cause-base', '--cause-mispredict'])
    void theme // the tokens change with it
    return Array.from(state, (s, i) => {
      if (last && s && lines[i] === last.line && last.kind !== 'evict') return last.kind === 'hit' ? hit : miss
      return [empty, clean, dirty][s] as string
    })
  }, [state, lines, last, theme])
  const line = lines[index] as number
  const address = (n: number) => hex((n * lineBytes) >>> 0)
  const history = events.filter((e) => (state[index] ? e.line === line : (e.line & (sets - 1)) === set)).slice(-6).reverse()
  const accesses = stats.hits + stats.misses
  return (
    <section className="cache" aria-labelledby={`cache-${name}`}>
      <h2 id={`cache-${name}`}>{name}</h2>
      <p className="facts">{count(sets)} sets of {ways} ways, {lineBytes}-byte lines. {percent(stats.hits, accesses)} of {count(accesses)} accesses hit.</p>
      <Grid colors={colors} group={ways} cell={sets > 128 ? 11 : 14} selected={index} theme={theme} onSelect={setChosen}
        label={`${name}: ${state.filter((s) => s > 0).length} of ${state.length} lines in use, ${state.filter((s) => s === 2).length} dirty`} />
      <div className="cache-detail">
        <dl className="counts">
          <div><dt>Hits</dt><dd>{count(stats.hits)}</dd></div>
          <div><dt>Misses</dt><dd>{count(stats.misses)}</dd></div>
          <div><dt>first use</dt><dd>{count(stats.compulsory)}</dd></div>
          <div><dt>too small</dt><dd>{count(stats.capacity)}</dd></div>
          <div><dt>set conflict</dt><dd>{count(stats.conflict)}</dd></div>
          <div><dt>Evictions</dt><dd>{count(stats.evictions)}</dd></div>
          <div><dt>Write-backs</dt><dd>{count(stats.writebacks)}</dd></div>
        </dl>
        <div className="line">
          <div className="pick">
            <label>Set <input type="number" min={0} max={sets - 1} value={set}
              onChange={(e) => { setChosen(Math.min(sets - 1, Math.max(0, Number(e.target.value))) * ways + way) }} /></label>
            <label>Way <input type="number" min={0} max={ways - 1} value={way}
              onChange={(e) => { setChosen(set * ways + Math.min(ways - 1, Math.max(0, Number(e.target.value)))) }} /></label>
          </div>
          <p>
            {state[index]
              ? <>Holds <code>{address(line)}</code> to <code>{address(line + 1)}</code>, {STATES[state[index] as number]}. Tag <code>{hex((line >>> 0) >>> Math.log2(sets), 1)}</code>.</>
              : 'This line is empty.'}
          </p>
          {history.length > 0 && (
            <ul>
              {history.map((e, i) => <li key={i}>Cycle {count(e.cycle)}: {e.kind === 'evict' ? 'evicted' : e.kind}{state[index] ? '' : ` ${address(e.line)}`}</li>)}
            </ul>
          )}
        </div>
      </div>
    </section>
  )
}
