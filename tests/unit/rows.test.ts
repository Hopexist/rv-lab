import { expect, test } from 'vitest'
import { listProgram } from '../../src/ui/listing.ts'
import { rowAt, topOf } from '../../src/ui/rows.ts'

test('rowAt finds the row that topOf put at an offset, with and without a note between the rows', () => {
  for (const spacing of [{ row: 23, after: -1, note: 80 }, { row: 23, after: 4, note: 80 }]) {
    for (let index = 0; index < 12; index++) {
      const top = topOf(index, spacing)
      expect([rowAt(top, spacing), rowAt(top + 22, spacing)]).toEqual([index, index])
    }
  }
  // The note belongs to no row, so the next one down is the first to show.
  expect(rowAt(5 * 23 + 10, { row: 23, after: 4, note: 80 })).toBe(5)
})

test('a sentence gets the words of the program, and the second half of a line keeps its own', () => {
  const listing = listProgram('# Counts. Then stops.\nmain:\n  li a0, 0x12345\nagain: bnez  a0, again # loop\n  ecall\n')
  expect(listing?.intro).toBe('Counts.')
  expect(listing?.lineAt(0x80000008)).toEqual({ number: 4, code: 'again: bnez  a0, again', comment: 'loop' })
  expect([0, 4, 8].map((at) => listing?.nameAt(0x80000000 + at, 'as it runs'))).toEqual(['li a0, 0x12345', 'as it runs', 'bnez a0, again'])
  expect(listing?.pieces('Then bne a0, zero, 0x80000008 waits.')).toEqual([
    { code: false, text: 'Then ' }, { code: true, text: 'bnez a0, again' }, { code: false, text: ' waits.' },
  ])
  expect(listProgram('nonsense')).toBeNull()
})
