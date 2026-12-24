import { expect, test } from 'vitest'
import { ElfError, parseElf } from '../../src/core/asm/elf.ts'

/** Smallest useful file: one loadable segment, and a symbol table naming `tohost`. */
function build(edit: (view: DataView) => void = () => {}): Uint8Array {
  // 0 header | 52 program header | 84 code (8) | 92 strings (16) | 108 symbols (32) | 140 section headers (120)
  const bytes = new Uint8Array(260)
  const view = new DataView(bytes.buffer)
  const u32s = (at: number, ...values: number[]) => { values.forEach((v, i) => { view.setUint32(at + i * 4, v, true) }) }
  const u16s = (at: number, ...values: number[]) => { values.forEach((v, i) => { view.setUint16(at + i * 2, v, true) }) }
  bytes.set([0x7f, 0x45, 0x4c, 0x46, 1, 1, 1])
  u16s(16, 2, 243)
  u32s(20, 1, 0x80000004, 52, 140, 0)
  u16s(40, 52, 32, 1, 40, 3, 0)
  u32s(52, 1, 84, 0x80000000, 0x80000000, 8, 16, 5, 4) // PT_LOAD, memsz larger than filesz
  bytes.set([1, 2, 3, 4, 5, 6, 7, 8], 84)
  bytes.set(new TextEncoder().encode('\0tohost\0'), 92)
  u32s(124, 1, 0x80001000, 8, 0)
  u32s(180, 0, 2, 0, 0, 108, 32, 2, 0, 4, 16) // SHT_SYMTAB, strings in section 2
  u32s(220, 0, 3, 0, 0, 92, 16, 0, 0, 1, 0) // SHT_STRTAB
  edit(view)
  return bytes
}

test('reads the entry point, loadable segments and tohost', () => {
  expect(parseElf(build())).toEqual({
    entry: 0x80000004,
    segments: [{ base: 0x80000000, data: new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]) }],
    tohost: 0x80001000,
  })
})

test('tohost is optional, and non-loadable segments are skipped', () => {
  expect(parseElf(build((v) => { v.setUint8(93, 0x78) })).tohost).toBeUndefined()
  expect(parseElf(build((v) => { v.setUint32(52, 4, true) })).segments).toEqual([])
})

test.each<[string, RegExp, (view: DataView) => void]>([
  ['wrong magic', /not an ELF file/, (v) => { v.setUint8(0, 0) }],
  ['64-bit', /32-bit little-endian/, (v) => { v.setUint8(4, 2) }],
  ['big-endian', /32-bit little-endian/, (v) => { v.setUint8(5, 2) }],
  ['relocatable object', /not an executable/, (v) => { v.setUint16(16, 1, true) }],
  ['another CPU', /not a RISC-V/, (v) => { v.setUint16(18, 62, true) }],
  ['segment past the end of the file', /truncated/, (v) => { v.setUint32(68, 1000, true) }],
  ['headers past the end of the file', /truncated/, (v) => { v.setUint32(28, 0xfffffff0, true) }],
])('rejects %s', (_, message, edit) => {
  expect(() => parseElf(build(edit))).toThrow(ElfError)
  expect(() => parseElf(build(edit))).toThrow(message)
})

test('a file cut short at any point is rejected cleanly', () => {
  const whole = build()
  for (let length = 0; length < whole.length; length++) {
    expect(() => parseElf(whole.slice(0, length))).toThrow(ElfError)
  }
})
