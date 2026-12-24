import { useMemo, useState, type KeyboardEvent } from 'react'
import { defaultCaches, type CacheHierarchyConfig, type MachineConfig } from '../core/index.ts'
import type { CacheView, View } from '../worker/session.ts'
import { addressOf, describeAccess, describeMisses, lastByteOf, latestAccess, markOf, type Access } from './access.ts'
import { SMALL_CACHES } from './desk.ts'
import { Grid, tokens } from './Grid.tsx'
import { count, hex, percent } from './names.ts'

const STATES = ['empty', 'clean', 'dirty']
const ROLES: Record<string, string> = { L1I: 'Instructions', L1D: 'Data', L2: 'Behind both' }
/** Up to this many lines are drawn as cells with text. */
const READABLE = 128

interface Props {
  view: View
  config: MachineConfig
  theme: string
  seeking: number | null
  onCaches: (caches: CacheHierarchyConfig) => void
}

export function Caches({ view, config, theme, seeking, onCaches }: Props) {
  const { caches: setup } = config
  const size = !setup ? '' : setup.line === SMALL_CACHES.line ? 'small' : 'default'
  const access = latestAccess(view.caches)
  const data = view.caches.find((c) => c.name === 'L1D')
  const dirty = view.caches.some((c) => c.state.includes(2))
  return (
    <div className="caches">
      <fieldset className="choice">
        <legend>Cache size</legend>
        <label className="check"><input type="radio" name="size" checked={size === 'small'} onChange={() => { onCaches(SMALL_CACHES) }} />Small, every line readable</label>
        <label className="check"><input type="radio" name="size" checked={size === 'default'} onChange={() => { onCaches(defaultCaches) }} />16 KiB, as in the benchmarks</label>
      </fieldset>
      {!setup ? (
        <section className="notice">
          <h2>The caches are ideal</h2>
          <p>Every access is a hit, so there is nothing to show. Turn on real caches to watch lines arrive and leave.</p>
          <button type="button" className="primary" onClick={() => { onCaches(SMALL_CACHES) }}>Turn on small caches</button>
        </section>
      ) : seeking !== null || !data ? <p className="notice">Running the program…</p> : (
        <>
          <p className="explanation">
            {access ? describeAccess(access, data.lineBytes, setup) : 'Nothing has asked the caches for anything yet. Step or run the program.'} {describeMisses(data)}
          </p>
          {view.caches.map((cache) => <CachePanel key={cache.name} cache={cache} access={access} theme={theme} />)}
          <ul className="legend cache-key" data-size={size}>
            <li><i className="key" data-state="0" />Empty</li>
            <li><i className="key" data-state="1" />Clean, same as memory</li>
            {dirty && <li><i className="key" data-state="2">{size === 'small' && 'D'}</i>Dirty, newer than memory</li>}
            {size === 'small' && <li><code>00b00</code>The last five digits of an address</li>}
            {access && [access.hit, access.l2Hit].map((hit, i) => hit !== null && (
              <li key={i}><i className="key" data-mark={hit ? 'hit' : 'miss'} />Latest access, a {hit ? 'hit' : 'miss'} in {i ? 'L2' : access.cache}</li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}

function CachePanel({ cache, access, theme }: { cache: CacheView; access: Access | null; theme: string }) {
  const { name, sets, ways, state, lines, lineBytes, stats, events } = cache
  const [chosen, setChosen] = useState<number | null>(null)
  const [hovered, setHovered] = useState<number | null>(null)
  const marked = state.findIndex((_, i) => markOf(cache, i, access) !== null)
  // Until the reader picks a line, show the one everybody is looking at.
  const picked = Math.min(chosen ?? Math.max(0, marked), sets * ways - 1)
  const index = hovered ?? picked
  const [set, way] = [Math.floor(index / ways), index % ways]
  const line = lines[index] as number
  const history = events.filter((e) => (state[index] ? e.line === line : (e.line & (sets - 1)) === set)).slice(-6).reverse()
  const total = stats.hits + stats.misses
  const readable = sets * ways <= READABLE
  const move = (event: KeyboardEvent) => {
    const step = { ArrowRight: ways, ArrowLeft: -ways, ArrowDown: 1, ArrowUp: -1 }[event.key]
    if (!step) return
    event.preventDefault()
    const to = picked + step
    if (to < 0 || to >= sets * ways) return
    setChosen(to)
    event.currentTarget.querySelector<HTMLElement>(`[data-index="${to}"]`)?.focus()
  }
  const about = (i: number) => (state[i] ? `${addressOf(lines[i] as number, lineBytes)}, ${STATES[state[i] as number]}` : 'empty')
  return (
    <section className={`cache cache-${name}`} aria-labelledby={`cache-${name}`}>
      <h2 id={`cache-${name}`}>{name} <small>{ROLES[name]}. {count(sets)} sets of {ways} ways, {lineBytes}-byte lines.</small></h2>
      <p className="rate"><strong>{percent(stats.hits, total)}</strong> of {count(total)} accesses hit</p>
      {readable ? (
        <div className="sets" role="grid" aria-label={`${name} lines`} style={{ '--sets': sets } as React.CSSProperties} onKeyDown={move} onMouseLeave={() => { setHovered(null) }}>
          {Array.from({ length: sets }, (_, s) => (
            <div key={s} role="row" className="set">
              {Array.from({ length: ways }, (_, w) => {
                const i = s * ways + w
                const mark = markOf(cache, i, access)
                return (
                  <button key={w} type="button" role="gridcell" data-index={i} data-state={state[i]} data-mark={mark ?? undefined} aria-selected={i === picked} data-chosen={i === chosen || undefined}
                    tabIndex={i === picked ? 0 : -1} data-address={state[i] ? addressOf(lines[i] as number, lineBytes) : 'empty'}
                    aria-label={`Set ${s}, way ${w}: ${about(i)}${mark ? `, latest access, a ${mark}` : ''}`}
                    onClick={() => { setChosen(i) }} onFocus={() => { setChosen(i) }} onMouseEnter={() => { setHovered(i) }}>
                    {name !== 'L2' && state[i] ? <code>{addressOf(lines[i] as number, lineBytes).slice(-5)}</code> : null}
                    <b>{mark}{mark && state[i] === 2 ? ' ' : ''}{state[i] === 2 ? 'D' : ''}</b>
                  </button>
                )
              })}
            </div>
          ))}
        </div>
      ) : (
        <LargeGrid cache={cache} access={access} theme={theme} picked={picked} onPick={setChosen} onHover={setHovered} />
      )}
      <div className="line">
        <label>Set <input type="number" min={0} max={sets - 1} value={set}
          onChange={(e) => { setChosen(Math.min(sets - 1, Math.max(0, Number(e.target.value))) * ways + way) }} /></label>
        <label>Way <input type="number" min={0} max={ways - 1} value={way}
          onChange={(e) => { setChosen(set * ways + Math.min(ways - 1, Math.max(0, Number(e.target.value)))) }} /></label>
        <p>
          {state[index]
            ? <>holds <code>{addressOf(line, lineBytes)}</code> to <code>{lastByteOf(line, lineBytes)}</code>, {STATES[state[index] as number]}, tag <code>{hex((line >>> 0) >>> Math.log2(sets), 1)}</code>.</>
            : 'is empty.'}
          {history.length > 0 && <> Latest events: {history.map((e) => `cycle ${count(e.cycle)} ${e.kind === 'evict' ? 'evicted' : e.kind}${state[index] ? '' : ` ${addressOf(e.line, lineBytes)}`}`).join(', ')}.</>}
        </p>
      </div>
      <dl className="counts">
        {([['Hits', stats.hits], ['Misses', stats.misses], ['First use', stats.compulsory], ['Too small', stats.capacity], ['Set conflict', stats.conflict],
          ['Evictions', stats.evictions], ['Write-backs', stats.writebacks]] as const).map(([label, n]) => <div key={label}><dt>{label}</dt><dd>{count(n)}</dd></div>)}
      </dl>
    </section>
  )
}

interface LargeProps {
  cache: CacheView
  access: Access | null
  theme: string
  picked: number
  onPick: (index: number) => void
  onHover: (index: number | null) => void
}

function LargeGrid({ cache, access, theme, picked, onPick, onHover }: LargeProps) {
  const { name, sets, ways, state } = cache
  const colors = useMemo(() => {
    const [empty, clean, dirty, hit, miss] = tokens(['--cell-empty', '--line-clean', '--line-dirty', '--cause-base', '--cause-mispredict'])
    void theme // the tokens change with it
    return Array.from(state, (s, i) => {
      const mark = markOf(cache, i, access)
      return mark ? (mark === 'hit' ? hit : miss) : [empty, clean, dirty][s] as string
    })
  }, [cache, state, access, theme])
  return (
    <Grid colors={colors} group={ways} cell={sets > 128 ? 11 : 14} selected={picked} theme={theme} onSelect={onPick} onHover={onHover}
      label={`${name}: ${state.filter((s) => s > 0).length} of ${state.length} lines in use, ${state.filter((s) => s === 2).length} dirty. Arrow keys choose a line.`} />
  )
}
