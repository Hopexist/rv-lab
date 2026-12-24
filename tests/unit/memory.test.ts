import { expect, test } from 'vitest'
import { Memory } from '../../src/core/memory.ts'

test('unwritten memory reads as zero', () => {
  expect(new Memory().load32(0x80000000)).toBe(0)
})

test('is little-endian and loads are unsigned below 32 bits', () => {
  const m = new Memory()
  m.store32(0x100, 0x89abcdef)
  expect([0, 1, 2, 3].map((i) => m.load8(0x100 + i))).toEqual([0xef, 0xcd, 0xab, 0x89])
  expect(m.load16(0x102)).toBe(0x89ab)
  expect(m.load32(0x100)).toBe(0x89abcdef | 0)
})

test('narrow stores leave neighbouring bytes alone', () => {
  const m = new Memory()
  m.store32(0, -1)
  m.store8(1, 0x1234)
  expect(m.load32(0)).toBe(0xffff34ff | 0)
  m.store16(2, 0xabcd0000)
  expect(m.load32(0)).toBe(0x000034ff)
})

test('misaligned accesses work across a page and across the top of memory', () => {
  const m = new Memory()
  for (const addr of [0x1fffd, 0x1fffe, 0x1ffff, 0xfffffffe]) {
    m.store32(addr, 0x01020304)
    expect(m.load32(addr)).toBe(0x01020304)
    m.store16(addr + 1, 0xbeef)
    expect(m.load16(addr + 1)).toBe(0xbeef)
  }
})

test('firstDifference finds the lowest differing word, whichever side has the page', () => {
  const [a, b] = [new Memory(), new Memory()]
  a.store32(0x80000000, 1)
  b.store32(0x80000000, 1)
  b.store8(0x50000, 0) // a page that exists but is still all zero is no difference
  expect(a.firstDifference(b)).toBeUndefined()
  a.store8(0x90000005, 1)
  b.store8(0x20007, 1)
  expect([a.firstDifference(b), b.firstDifference(a)]).toEqual([0x20004, 0x20004])
})

test('negative and unsigned forms of an address are the same place', () => {
  const m = new Memory()
  m.store32(-4, 42)
  expect(m.load32(0xfffffffc)).toBe(42)
})
