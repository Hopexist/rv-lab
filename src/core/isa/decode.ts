import { Op, SPECS, type Spec } from './ops.ts'

export interface Decoded {
  op: Op
  /** Register numbers. A field the format does not have is 0. */
  rd: number
  rs1: number
  rs2: number
  /** Sign-extended immediate. For LUI and AUIPC it is already shifted left by 12. */
  imm: number
  /** CSR number, 0 for other instructions. */
  csr: number
  /** The raw instruction, as int32. */
  word: number
}

export const newDecoded = (): Decoded => ({ op: Op.ILLEGAL, rd: 0, rs1: 0, rs2: 0, imm: 0, csr: 0, word: 0 })

// Candidates by opcode bits 6:2, so a lookup checks at most the 18 instructions sharing an opcode.
const BUCKETS: Spec[][] = Array.from({ length: 32 }, (_, i) => SPECS.filter((s) => ((s.match >> 2) & 31) === i))

function find(word: number): Spec | undefined {
  const bucket = BUCKETS[(word >> 2) & 31] as Spec[]
  for (let i = 0; i < bucket.length; i++) {
    const s = bucket[i] as Spec
    if ((word & s.mask) === s.match) return s
  }
  return undefined
}

/** Decodes into `out`, so a simulation loop can reuse one object. */
export function decode(word: number, out: Decoded = newDecoded()): Decoded {
  word |= 0
  const spec = find(word)
  out.op = spec ? spec.op : Op.ILLEGAL
  out.word = word
  out.rd = out.rs1 = out.rs2 = out.imm = out.csr = 0
  if (!spec) return out

  const rd = (word >> 7) & 31
  const rs1 = (word >> 15) & 31
  const rs2 = (word >> 20) & 31
  switch (spec.format) {
    case 'R':
      out.rd = rd
      out.rs1 = rs1
      out.rs2 = rs2
      break
    case 'I':
    case 'load':
      out.rd = rd
      out.rs1 = rs1
      out.imm = word >> 20
      break
    case 'shift':
      out.rd = rd
      out.rs1 = rs1
      out.imm = rs2
      break
    case 'S':
      out.rs1 = rs1
      out.rs2 = rs2
      out.imm = ((word >> 25) << 5) | rd
      break
    case 'B':
      out.rs1 = rs1
      out.rs2 = rs2
      out.imm = ((word >> 31) << 12) | ((word & 0x80) << 4) | ((word >> 20) & 0x7e0) | ((word >> 7) & 0x1e)
      break
    case 'U':
      out.rd = rd
      out.imm = word & 0xfffff000
      break
    case 'J':
      out.rd = rd
      out.imm = ((word >> 31) << 20) | (word & 0xff000) | ((word >> 9) & 0x800) | ((word >> 20) & 0x7fe)
      break
    case 'fence':
      out.imm = word >>> 20
      break
    case 'csr':
      out.rd = rd
      out.rs1 = rs1
      out.csr = word >>> 20
      break
    case 'csri':
      out.rd = rd
      out.imm = rs1
      out.csr = word >>> 20
      break
    case 'none':
      break
  }
  return out
}

/** Inverse of decode. The caller has already checked that `imm` fits. */
export function encode(op: Op, rd: number, rs1: number, rs2: number, imm: number, csr = 0): number {
  const spec = SPECS[op - 1]
  if (!spec) throw new Error(`cannot encode op ${op}`)
  const { format, match } = spec
  switch (format) {
    case 'R':
      return match | (rd << 7) | (rs1 << 15) | (rs2 << 20)
    case 'I':
    case 'load':
    case 'shift':
    case 'fence':
      return match | (rd << 7) | (rs1 << 15) | (imm << 20)
    case 'S':
      return match | ((imm & 31) << 7) | (rs1 << 15) | (rs2 << 20) | ((imm >> 5) << 25)
    case 'B':
      return (
        match | (rs1 << 15) | (rs2 << 20) |
        ((imm & 0x1e) << 7) | ((imm & 0x800) >> 4) | ((imm & 0x7e0) << 20) | ((imm >> 12) << 31)
      )
    case 'U':
      return match | (rd << 7) | (imm & 0xfffff000)
    case 'J':
      return (
        match | (rd << 7) |
        (imm & 0xff000) | ((imm & 0x800) << 9) | ((imm & 0x7fe) << 20) | ((imm >> 20) << 31)
      )
    case 'csr':
      return match | (rd << 7) | (rs1 << 15) | (csr << 20)
    case 'csri':
      return match | (rd << 7) | (imm << 15) | (csr << 20)
    case 'none':
      return match
  }
}
