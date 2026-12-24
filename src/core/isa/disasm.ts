import { CSR_NAMES } from './csr.ts'
import { decode, encode } from './decode.ts'
import { MNEMONICS, REGISTERS, SPECS } from './ops.ts'

export const hex32 = (x: number) => `0x${(x >>> 0).toString(16).padStart(8, '0')}`

const fenceSet = (bits: number) => [...'iorw'].filter((_, i) => bits & (8 >> i)).join('') || '0'

/** Text for one instruction. Branch and jump targets are printed as absolute addresses, so they need `pc`. */
export function disassemble(word: number, pc = 0): string {
  const { op, rd, rs1, rs2, imm, csr } = decode(word)
  const format = SPECS[op - 1]?.format
  // FENCE and FENCE.I run with reserved fields set, but there is no syntax for that.
  const reserved = (format === 'fence' && imm > 0xff) || (format && encode(op, rd, rs1, rs2, imm, csr) !== (word | 0))
  if (!format || reserved) {
    return `.word ${hex32(word)}`
  }
  const name = MNEMONICS[op]
  const [d, a, b] = [REGISTERS[rd], REGISTERS[rs1], REGISTERS[rs2]]
  const target = `0x${((pc + imm) >>> 0).toString(16)}`
  const csrName = CSR_NAMES.get(csr) ?? `0x${csr.toString(16)}`
  switch (format) {
    case 'R': return `${name} ${d}, ${a}, ${b}`
    case 'I': case 'shift': return `${name} ${d}, ${a}, ${imm}`
    case 'load': return `${name} ${d}, ${imm}(${a})`
    case 'S': return `${name} ${b}, ${imm}(${a})`
    case 'B': return `${name} ${a}, ${b}, ${target}`
    case 'U': return `${name} ${d}, 0x${(imm >>> 12).toString(16)}`
    case 'J': return `${name} ${d}, ${target}`
    case 'fence': return `${name} ${fenceSet(imm >> 4)}, ${fenceSet(imm & 15)}`
    case 'csr': return `${name} ${d}, ${csrName}, ${a}`
    case 'csri': return `${name} ${d}, ${csrName}, ${imm}`
    case 'none': return `${name}`
  }
}
