import type { DiagramRow } from '../worker/session.ts'

/** One column of the diagram: a cycle, or a run of `span` cycles in which nothing moved. */
export interface Column {
  cycle: number
  span: number
}

/** Waits up to this long are drawn in full. */
const LONGEST_WAIT = 6

/**
 * Lays out the cycles that the rows cover. A long wait, such as a 100-cycle cache miss, would push everything
 * else off the screen, so all but its first cycles share one column.
 */
export function layOutColumns(rows: readonly DiagramRow[]): Column[] {
  if (!rows.length) return []
  const from = Math.min(...rows.map((r) => r.start))
  const to = Math.max(...rows.map((r) => r.start + r.cells.length))
  /** Cycles in which some instruction moved, arrived or left. */
  const moves = new Set<number>()
  for (const row of rows) {
    row.cells.forEach((stage, i) => { if (stage !== row.cells[i - 1]) moves.add(row.start + i) })
    moves.add(row.start + row.cells.length)
  }
  const columns: Column[] = []
  for (let cycle = from; cycle < to;) {
    let end = cycle + 1
    while (end < to && !moves.has(end)) end++
    const drawn = end - cycle > LONGEST_WAIT ? 2 : end - cycle
    for (let i = 0; i < drawn; i++) columns.push({ cycle: cycle + i, span: 1 })
    if (cycle + drawn < end) columns.push({ cycle: cycle + drawn, span: end - cycle - drawn })
    cycle = end
  }
  return columns
}
