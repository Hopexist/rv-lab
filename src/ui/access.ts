import type { CacheHierarchyConfig } from '../core/index.ts'
import type { CacheView } from '../worker/session.ts'
import { count, hex } from './names.ts'

/** The most recent access to the caches: one line in L1, and in L2 only if this same access went there. */
export interface Access {
  cycle: number
  /** Name of the L1 cache. */
  cache: string
  line: number
  hit: boolean
  /** Whether L2 had it, or null if L2 was not asked. */
  l2Hit: boolean | null
}

/** L1I and L1D can both be used in one cycle. Data is the more interesting of the two. */
export function latestAccess(caches: readonly CacheView[]): Access | null {
  const last = ['L1D', 'L1I'].flatMap((name) => {
    const event = caches.find((c) => c.name === name)?.events.findLast((e) => e.kind !== 'evict')
    return event ? [{ name, event }] : []
  }).sort((a, b) => b.event.cycle - a.event.cycle)[0]
  if (!last) return null
  const { name, event } = last
  const next = event.kind === 'hit' ? undefined
    : caches.find((c) => c.name === 'L2')?.events.findLast((e) => e.kind !== 'evict' && e.cycle === event.cycle && e.line === event.line)
  return { cycle: event.cycle, cache: name, line: event.line, hit: event.kind === 'hit', l2Hit: next ? next.kind === 'hit' : null }
}

/** The mark a line carries, if the latest access touched it. */
export function markOf(cache: CacheView, index: number, access: Access | null): 'hit' | 'miss' | null {
  if (!access || !cache.state[index] || cache.lines[index] !== access.line) return null
  if (cache.name === access.cache) return access.hit ? 'hit' : 'miss'
  return cache.name === 'L2' && access.l2Hit !== null ? (access.l2Hit ? 'hit' : 'miss') : null
}

export const addressOf = (line: number, lineBytes: number) => hex((line * lineBytes) >>> 0)
export const lastByteOf = (line: number, lineBytes: number) => hex((line * lineBytes + lineBytes - 1) >>> 0)

/** Says what the latest access did. */
export function describeAccess(access: Access, lineBytes: number, { l2Latency, memoryLatency }: CacheHierarchyConfig): string {
  const data = access.cache === 'L1D'
  const asked = `In cycle ${count(access.cycle)} the ${data ? 'data' : 'instruction'} cache was asked for the line at ${addressOf(access.line, lineBytes)}`
  if (access.hit) return `${asked} and had it.`
  if (access.l2Hit === null) return `${asked} and did not have it.`
  return access.l2Hit
    ? `${asked} and did not have it. L2 did, at least ${l2Latency} cycles away.`
    : `${asked} and did not have it. Neither did L2, so it comes from memory, at least ${l2Latency + memoryLatency} cycles away.`
}

/** How the data cache has done so far, and the main reason it missed. */
export function describeMisses({ stats }: CacheView): string {
  const total = stats.hits + stats.misses
  if (!stats.misses) return total ? `So far it has had all ${count(total)} lines the program asked for.` : ''
  const [n, why] = ([
    [stats.compulsory, 'the line had never been used before'],
    [stats.capacity, 'the cache is too small to keep every line in use'],
    [stats.conflict, 'too many lines in use share a set'],
  ] as const).reduce((a, b) => (b[0] > a[0] ? b : a))
  return `The data cache has missed ${count(stats.misses)} of ${count(total)} times so far, ${n === stats.misses ? 'always' : `${count(n)} of them`} because ${why}.`
}
