import { useMemo } from 'react'
import { defaultCaches, type CacheHierarchyConfig } from '../../core/index.ts'
import type { CacheView } from '../../worker/session.ts'
import { Caches } from '../Caches.tsx'
import { count, hex, percent } from '../names.ts'
import { siteConfig } from '../share.ts'
import { useTheme } from '../useTheme.ts'
import { useDesk } from './desk.ts'
import { Top, Transport } from './parts.tsx'

/** Small enough that every line can show the address it holds. */
const SMALL: CacheHierarchyConfig = {
  ...defaultCaches, line: 16,
  l1i: { size: 256, ways: 2, replacement: 'lru' }, l1d: { size: 256, ways: 2, replacement: 'lru' }, l2: { size: 2048, ways: 4, replacement: 'lru' },
}
const ROLE: Record<string, string> = { L1I: 'Instructions', L1D: 'Data', L2: 'Behind both' }

/** A first view for the Caches tab that is never empty. */
export function CachesFirst() {
  const config = useMemo(() => ({ ...siteConfig, caches: SMALL }), [])
  const desk = useDesk({ count: 1, lead: 0, program: 'quicksort-random', config })
  const { palette } = useTheme()
  const { view } = desk
  const small = desk.config.caches?.line === 16
  const data = view?.caches.find((c) => c.name === 'L1D')?.stats
  const look = new URLSearchParams(location.search).get('look') ?? 'a'
  return (
    <div className={`design design-${look} design-caches`}>
      <Top screen="Caches" />
      <main>
        <Transport desk={desk} mispredicts={false} />
        <fieldset className="choice">
          <legend>Cache size</legend>
          <label><input type="radio" name="size" checked={small} onChange={() => { desk.configure({ ...desk.config, caches: SMALL }) }} /> Small: every line is readable</label>
          <label><input type="radio" name="size" checked={!small} onChange={() => { desk.configure({ ...desk.config, caches: defaultCaches }) }} /> 16 KiB, as in the benchmarks</label>
        </fieldset>
        {data && data.misses > 0 && (
          <p className="d-why">
            The data cache missed {count(data.misses)} times in {count(data.hits + data.misses)} accesses.
            {data.capacity > data.compulsory
              ? ` ${count(data.capacity)} of those misses fetched a line that had been here before and was pushed out, because the cache is too small for this program.`
              : ` ${data.compulsory === data.misses ? 'All' : count(data.compulsory)} of those misses were the first use of a line, which no cache size can avoid.`}
          </p>
        )}
        {view && (small
          ? <div className="levels">{view.caches.map((c) => <Level key={c.name} cache={c} />)}<p className="end">Memory, {SMALL.memoryLatency} cycles further away. D marks a line that was changed and not written back yet.</p></div>
          : <Caches view={view} theme={palette} onTurnOn={() => undefined} />)}
      </main>
    </div>
  )
}

function Level({ cache }: { cache: CacheView }) {
  const { name, sets, ways, state, lines, lineBytes, stats, events } = cache
  const last = events.findLast((e) => e.kind !== 'evict')
  const causes = [['First use', stats.compulsory], ['Too small', stats.capacity], ['Set conflict', stats.conflict]] as const
  return (
    <section className={`level level-${name}`} aria-label={name}>
      <h2>{name} <small>{ROLE[name]}</small></h2>
      <p className="rate"><strong>{percent(stats.hits, stats.hits + stats.misses)}</strong> of {count(stats.hits + stats.misses)} accesses hit</p>
      <ol className="lines" style={{ '--sets': sets } as React.CSSProperties}>
        {Array.from(state, (s, i) => {
          const now = s && last && lines[i] === last.line ? last.kind : undefined
          const address = hex(((lines[i] as number) * lineBytes) >>> 0)
          return (
            <li key={i} data-state={s} data-now={now} title={s ? `Set ${Math.floor(i / ways)}, ${address}, ${s === 2 ? 'dirty' : 'clean'}` : `Set ${Math.floor(i / ways)}, empty`}>
              {s ? <>{name === 'L2' ? '' : <code>{address.slice(-5)}</code>}<b>{now ? (now === 'hit' ? 'hit' : 'miss') : s === 2 ? 'D' : ''}</b></> : null}
            </li>
          )
        })}
      </ol>
      <dl>{causes.map(([label, n]) => <div key={label}><dt>{label}</dt><dd>{count(n)}</dd></div>)}<div><dt>Written back</dt><dd>{count(stats.writebacks)}</dd></div></dl>
    </section>
  )
}
