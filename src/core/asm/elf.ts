import type { Segment } from './assembler.ts'

export class ElfError extends Error {
  override name = 'ElfError'
}

export interface ElfImage {
  entry: number
  /** File contents only: bytes past the end of `data` are zero, as unwritten memory already is. */
  segments: Segment[]
  /** Address of the `tohost` symbol, if there is one. */
  tohost: number | undefined
}

const ET_EXEC = 2
const EM_RISCV = 243
const PT_LOAD = 1
const SHT_SYMTAB = 2

/** Reads a statically linked ELF32 RISC-V executable. Throws ElfError if it is anything else. */
export function parseElf(file: Uint8Array): ElfImage {
  const slice = (offset: number, size: number) => {
    if (offset + size > file.length) throw new ElfError('ELF file is truncated')
    return file.subarray(offset, offset + size)
  }
  const view = (offset: number, size: number) => {
    const bytes = slice(offset, size)
    return new DataView(bytes.buffer, bytes.byteOffset, size)
  }

  const header = view(0, 52)
  if (header.getUint32(0) !== 0x7f454c46) throw new ElfError('not an ELF file')
  if (header.getUint8(4) !== 1 || header.getUint8(5) !== 1) throw new ElfError('only 32-bit little-endian ELF files work')
  if (header.getUint16(16, true) !== ET_EXEC) throw new ElfError('not an executable ELF file')
  if (header.getUint16(18, true) !== EM_RISCV) throw new ElfError('not a RISC-V ELF file')

  const table = (offsetAt: number, sizeAt: number, countAt: number, minimum: number) => {
    const offset = header.getUint32(offsetAt, true)
    const size = header.getUint16(sizeAt, true)
    return Array.from({ length: header.getUint16(countAt, true) }, (_, i) => view(offset + i * size, minimum))
  }

  const segments = table(28, 42, 44, 32)
    .filter((h) => h.getUint32(0, true) === PT_LOAD)
    .map((h) => ({ base: h.getUint32(8, true), data: slice(h.getUint32(4, true), h.getUint32(16, true)) }))

  const sections = table(32, 46, 48, 40)
  let tohost: number | undefined
  for (const section of sections) {
    if (section.getUint32(4, true) !== SHT_SYMTAB) continue
    const strings = sections[section.getUint32(24, true)]
    if (!strings) throw new ElfError('ELF symbol table has no string table')
    const names = slice(strings.getUint32(16, true), strings.getUint32(20, true))
    const symbols = view(section.getUint32(16, true), section.getUint32(20, true))
    for (let at = 0; at + 16 <= symbols.byteLength; at += 16) {
      const name = symbols.getUint32(at, true)
      if ([...'tohost\0'].every((c, i) => names[name + i] === c.charCodeAt(0))) tohost = symbols.getUint32(at + 4, true)
    }
  }
  return { entry: header.getUint32(24, true), segments, tohost }
}
