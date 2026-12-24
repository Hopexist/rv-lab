import { expect, test } from 'vitest'
import { layOutColumns } from '../../src/ui/columns.ts'
import type { DiagramRow } from '../../src/worker/session.ts'

const row = (start: number, cells: string) =>
  ({ seq: start, pc: 0, text: '', start, cells: cells.split(' '), lost: [], forwards: [], end: 'done' }) satisfies DiagramRow

test('short waits are drawn in full', () => {
  const columns = layOutColumns([row(1, 'IF ID EX EX EX MEM WB'), row(2, 'IF ID ID ID EX MEM WB')])
  expect(columns).toEqual([1, 2, 3, 4, 5, 6, 7, 8].map((cycle) => ({ cycle, span: 1 })))
})

test('a long wait keeps two cycles and folds the rest, without losing any', () => {
  const wait = Array.from({ length: 110 }, () => 'MEM').join(' ')
  const columns = layOutColumns([row(5, `IF ID EX ${wait} WB`)])
  expect(columns).toEqual([
    { cycle: 5, span: 1 }, { cycle: 6, span: 1 }, { cycle: 7, span: 1 },
    { cycle: 8, span: 1 }, { cycle: 9, span: 1 }, { cycle: 10, span: 108 }, { cycle: 118, span: 1 },
  ])
  expect(columns.reduce((n, c) => n + c.span, 0)).toBe(114)
})

test('another instruction moving during the wait is not folded away', () => {
  const wait = Array.from({ length: 30 }, () => 'MEM').join(' ')
  const columns = layOutColumns([row(1, `${wait} WB`), row(15, 'IF ID')])
  for (const cycle of [15, 16, 17]) expect(columns).toContainEqual({ cycle, span: 1 })
  expect(layOutColumns([])).toEqual([])
})
