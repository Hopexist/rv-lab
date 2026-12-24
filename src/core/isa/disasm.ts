import { decode, encode } from './decode.ts'
import { MNEMONICS, REGISTERS, SPECS } from './ops.ts'

export const hex32 = (x: number) => `0x${(x >>> 0).toString(16).padStart(8, '0')}`

const fenceSet = (bits: number) => [...'iorw'].filter((_, i) => bits & (8 >> i)).join('') || '0'

/** Text for one instruction. Branch and jump targets are printed as absolute addresses, so they need `pc`. */
export function disassemble(word: number, pc = 0): string {
  const { op, rd, rs1, rs2, imm } = decode(word)
  const format = SPECS[op - 1]?.format
  // Reserved FENCE encodings run as NOPs but have no syntax of their own.
  if (!format || (format === 'fence' && (imm > 0xff || encode(op, 0, 0, 0, imm) !== (word | 0)))) {
    return `.word ${hex32(word)}`
  }
  const name = MNEMONICS[op]
  const [d, a, b] = [REGISTERS[rd], REGISTERS[rs1], REGISTERS[rs2]]
  const target = `0x${((pc + imm) >>> 0).toString(16)}`
  switch (format) {
    case 'R': return `${name} ${d}, ${a}, ${b}`
    case 'I': case 'shift': return `${name} ${d}, ${a}, ${imm}`
    case 'load': return `${name} ${d}, ${imm}(${a})`
    case 'S': return `${name} ${b}, ${imm}(${a})`
    case 'B': return `${name} ${a}, ${b}, ${target}`
    case 'U': return `${name} ${d}, 0x${(imm >>> 12).toString(16)}`
    case 'J': return `${name} ${d}, ${target}`
    case 'fence': return `${name} ${fenceSet(imm >> 4)}, ${fenceSet(imm & 15)}`
    case 'none': return `${name}`
  }
}
