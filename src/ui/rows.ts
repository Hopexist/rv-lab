import type { Selection } from '../worker/protocol.ts'
import type { DiagramRow } from '../worker/session.ts'

/** The cell a reader most likely wants explained: a lost cycle if the row has one. */
export function tellingCycle(row: DiagramRow): number {
  const lost = row.lost.findLastIndex((cause) => cause !== null)
  return row.start + (lost >= 0 ? lost : Math.min(2, row.cells.length - 1))
}

const lastCycle = (row: DiagramRow) => row.start + row.cells.length - 1

/**
 * What the explanation of a cell is about: the instruction itself, or everything that was thrown away
 * together with it and the instruction that caused it.
 */
export function explained(rows: readonly DiagramRow[], selected: Selection | null): { group: DiagramRow[]; culprit: DiagramRow | undefined } {
  const chosen = rows.find((r) => r.seq === selected?.seq)
  if (!chosen || !selected) return { group: [], culprit: undefined }
  if (chosen.end !== 'squashed' || selected.cycle !== lastCycle(chosen)) return { group: [chosen], culprit: undefined }
  const group = rows.filter((r) => r.end === 'squashed' && lastCycle(r) === selected.cycle)
  return { group, culprit: rows.findLast((r) => r.seq < (group[0] as DiagramRow).seq && r.end !== 'squashed') }
}

/** Rows of one height with a note of another height after row `after`, or no note if that is negative. */
export interface Spacing {
  row: number
  after: number
  note: number
}

export const topOf = (index: number, { row, after, note }: Spacing) => index * row + (after >= 0 && index > after ? note : 0)

/** The first row that is at least partly below `offset`. */
export function rowAt(offset: number, { row, after, note }: Spacing): number {
  const noteTop = (after + 1) * row
  if (after < 0 || offset < noteTop) return Math.floor(offset / row)
  return Math.max(after + 1, Math.floor((offset - note) / row))
}
