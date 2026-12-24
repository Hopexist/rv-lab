import { CSR_NUMBERS } from '../isa/csr.ts'
import { encode } from '../isa/decode.ts'
import { REGISTERS, SPEC_BY_NAME, type Spec } from '../isa/ops.ts'

export const TEXT_BASE = 0x80000000
export const DATA_BASE = 0x80100000
// .text ends where .data begins, which also keeps every label within reach of JAL.
const LIMIT = { text: DATA_BASE - TEXT_BASE, data: 16 << 20 }

export interface Segment {
  base: number
  data: Uint8Array
}

export interface Program {
  entry: number
  text: Segment
  data: Segment
  symbols: Map<string, number>
  /** Source line of each word of .text, counted from 1; 0 for padding. */
  lines: number[]
}

/** Line and column are 1-based. */
export interface Diagnostic {
  line: number
  column: number
  message: string
}

export class AssemblerError extends Error {
  readonly diagnostics: Diagnostic[]
  constructor(diagnostics: Diagnostic[]) {
    super(diagnostics.map((d) => `${d.line}:${d.column}: ${d.message}`).join('\n'))
    this.name = 'AssemblerError'
    this.diagnostics = diagnostics
  }
}

/** A piece of source text and where it starts. */
interface Token {
  text: string
  column: number
}

class SyntaxProblem extends Error {
  readonly column: number
  constructor(at: Token, message: string) {
    super(message)
    this.column = at.column
  }
}

type SectionName = 'text' | 'data'

/** Something pass 1 has placed and pass 2 will fill in. */
interface Item {
  line: number
  section: SectionName
  offset: number
  emit: (view: DataView, offset: number, symbols: Map<string, number>) => void
}

const NAME = '[A-Za-z_.$][\\w.$]*'
const LABEL = new RegExp(`^(\\s*)(${NAME})\\s*:`)
const NUMBER = '[+-]?(?:0x[0-9a-f]+|0b[01]+|0|[1-9]\\d*)'
const NUMBER_ONLY = new RegExp(`^${NUMBER}$`, 'i')
const SYMBOL = new RegExp(`^(${NAME})(?:\\s*([+-])\\s*(0x[0-9a-f]+|0b[01]+|0|[1-9]\\d*))?$`, 'i')
const RELOCATION = /^%(hi|lo)\s*\((.*)\)$/i
const MEMORY = /^(.*)\(\s*(\w+)\s*\)$/

const REGISTER_NUMBER = new Map<string, number>([
  ...REGISTERS.map((name, i): [string, number] => [name, i]),
  ...REGISTERS.map((_, i): [string, number] => [`x${i}`, i]),
  ['fp', 8],
])

function register(token: Token): number {
  const n = REGISTER_NUMBER.get(token.text.toLowerCase())
  if (n === undefined) throw new SyntaxProblem(token, `unknown register "${token.text}"`)
  return n
}

function parseNumber(text: string): number {
  return text.startsWith('-') ? -Number(text.slice(1)) : Number(text.replace('+', ''))
}

/** Splits a value the way LUI + ADDI needs: ADDI sign-extends, so hi is rounded up when lo is negative. */
const lo12 = (value: number) => (value << 20) >> 20
const hi20 = (value: number) => ((value - lo12(value)) >>> 12) & 0xfffff

function evaluate(token: Token, symbols: Map<string, number>): number {
  const { text } = token
  const relocation = RELOCATION.exec(text)
  if (relocation) {
    const value = evaluate({ ...token, text: (relocation[2] as string).trim() }, symbols)
    return relocation[1]?.toLowerCase() === 'hi' ? hi20(value) : lo12(value)
  }
  if (NUMBER_ONLY.test(text)) return parseNumber(text)
  const symbol = SYMBOL.exec(text)
  if (!symbol) throw new SyntaxProblem(token, `invalid expression "${text}"`)
  const base = symbols.get(symbol[1] as string)
  if (base === undefined) throw new SyntaxProblem(token, `undefined symbol "${symbol[1]}"`)
  return base + parseNumber(`${symbol[2] ?? ''}${symbol[3] ?? '0'}`)
}

function inRange(token: Token, value: number, min: number, max: number): number {
  if (value < min || value > max) {
    throw new SyntaxProblem(token, `${token.text} is out of range (${min} to ${max})`)
  }
  return value
}

/** A number that must be known in pass 1 because it decides how much space is used. */
function constant(token: Token, min: number, max: number): number {
  if (!NUMBER_ONLY.test(token.text)) throw new SyntaxProblem(token, `expected a number, got "${token.text}"`)
  return inRange(token, parseNumber(token.text), min, max)
}

const WORD_MIN = -0x80000000
const WORD_MAX = 0xffffffff

// Pseudo-instructions: operand count, then the real instructions they become.
// Operands are Tokens, so errors in an expansion still point at what the user typed.
type Expansion = [string, ...(Token | string)[]][]
const PSEUDO: Record<string, [number, (a: Token, b: Token, c: Token) => Expansion]> = {
  nop: [0, () => [['addi', 'zero', 'zero', '0']]],
  li: [2, (rd, value) => {
    const n = constant(value, WORD_MIN, WORD_MAX) | 0
    const [hi, lo] = [hi20(n), lo12(n)]
    if (n === lo) return [['addi', rd, 'zero', `${lo}`]]
    const lui: Expansion = [['lui', rd, `${hi}`]]
    return lo === 0 ? lui : [...lui, ['addi', rd, rd, `${lo}`]]
  }],
  la: [2, (rd, s) => [
    ['lui', rd, { ...s, text: `%hi(${s.text})` }],
    ['addi', rd, rd, { ...s, text: `%lo(${s.text})` }],
  ]],
  mv: [2, (rd, rs) => [['addi', rd, rs, '0']]],
  not: [2, (rd, rs) => [['xori', rd, rs, '-1']]],
  neg: [2, (rd, rs) => [['sub', rd, 'zero', rs]]],
  seqz: [2, (rd, rs) => [['sltiu', rd, rs, '1']]],
  snez: [2, (rd, rs) => [['sltu', rd, 'zero', rs]]],
  sltz: [2, (rd, rs) => [['slt', rd, rs, 'zero']]],
  sgtz: [2, (rd, rs) => [['slt', rd, 'zero', rs]]],
  beqz: [2, (rs, to) => [['beq', rs, 'zero', to]]],
  bnez: [2, (rs, to) => [['bne', rs, 'zero', to]]],
  blez: [2, (rs, to) => [['bge', 'zero', rs, to]]],
  bgez: [2, (rs, to) => [['bge', rs, 'zero', to]]],
  bltz: [2, (rs, to) => [['blt', rs, 'zero', to]]],
  bgtz: [2, (rs, to) => [['blt', 'zero', rs, to]]],
  bgt: [3, (a, b, to) => [['blt', b, a, to]]],
  ble: [3, (a, b, to) => [['bge', b, a, to]]],
  bgtu: [3, (a, b, to) => [['bltu', b, a, to]]],
  bleu: [3, (a, b, to) => [['bgeu', b, a, to]]],
  j: [1, (to) => [['jal', 'zero', to]]],
  call: [1, (to) => [['jal', 'ra', to]]],
  tail: [1, (to) => [['jal', 'zero', to]]],
  jr: [1, (rs) => [['jalr', 'zero', rs, '0']]],
  csrr: [2, (rd, csr) => [['csrrs', rd, csr, 'zero']]],
  rdcycle: [1, (rd) => [['csrrs', rd, 'cycle', 'zero']]],
  csrw: [2, (csr, rs) => [['csrrw', 'zero', csr, rs]]],
  csrs: [2, (csr, rs) => [['csrrs', 'zero', csr, rs]]],
  csrc: [2, (csr, rs) => [['csrrc', 'zero', csr, rs]]],
  csrwi: [2, (csr, n) => [['csrrwi', 'zero', csr, n]]],
  csrsi: [2, (csr, n) => [['csrrsi', 'zero', csr, n]]],
  csrci: [2, (csr, n) => [['csrrci', 'zero', csr, n]]],
  ret: [0, () => [['jalr', 'zero', 'ra', '0']]],
}

/** Splits on commas and records where each operand starts. */
function splitOperands(text: string, column: number): Token[] {
  if (!text.trim()) return []
  let start = 0
  return text.split(',').map((part) => {
    const token = { text: part.trim(), column: column + start + (part.length - part.trimStart().length) }
    if (!token.text) throw new SyntaxProblem({ text: '', column: column + start }, 'missing operand')
    start += part.length + 1
    return token
  })
}

function checkCount(name: Token, operands: Token[], ...allowed: number[]): void {
  if (allowed.includes(operands.length)) return
  const last = allowed.at(-1)
  throw new SyntaxProblem(
    name,
    `${name.text} takes ${allowed.join(' or ')} operand${last === 1 ? '' : 's'}, got ${operands.length}`,
  )
}

/** Checks the operand count and applies the short forms of real instructions. */
function normalize(name: Token, spec: Spec, ops: Token[]): Token[] {
  const literal = (text: string): Token => ({ text, column: name.column })
  const [a, b] = ops
  switch (spec.format) {
    case 'R': case 'I': case 'shift': case 'B': case 'csr': case 'csri':
      checkCount(name, ops, 3)
      return ops
    case 'J':
      checkCount(name, ops, 1, 2)
      return a && !b ? [literal('ra'), a] : ops
    case 'load':
      if (spec.name !== 'jalr') checkCount(name, ops, 2)
      else {
        checkCount(name, ops, 1, 2, 3)
        if (a && !b) return [literal('ra'), a, literal('0')]
      }
      return ops
    case 'S': case 'U':
      checkCount(name, ops, 2)
      return ops
    case 'fence':
      checkCount(name, ops, 0, 2)
      return a ? ops : [literal('iorw'), literal('iorw')]
    case 'none':
      checkCount(name, ops, 0)
      return ops
  }
}

function fenceSet(token: Token): number {
  if (token.text === '0') return 0
  if (!/^i?o?r?w?$/.test(token.text)) {
    throw new SyntaxProblem(token, `"${token.text}" is not a fence set (letters from iorw, in that order, or 0)`)
  }
  return [...'iorw'].reduce((bits, c, i) => (token.text.includes(c) ? bits | (8 >> i) : bits), 0)
}

function csrNumber(token: Token): number {
  const n = CSR_NUMBERS.get(token.text.toLowerCase())
  if (n !== undefined) return n
  if (!NUMBER_ONLY.test(token.text)) throw new SyntaxProblem(token, `unknown CSR "${token.text}"`)
  return constant(token, 0, 0xfff)
}

/** `operands` has already been through normalize(), so each format's operands are present. */
function encodeInstruction(spec: Spec, operands: Token[], pc: number, symbols: Map<string, number>): number {
  const [a, b, c] = operands as [Token, Token, Token]
  const immediate = (t: Token, min: number, max: number) => inRange(t, evaluate(t, symbols), min, max)
  const offsetTo = (t: Token, reach: number) => {
    const offset = (evaluate(t, symbols) - pc) | 0
    if (offset & 1) throw new SyntaxProblem(t, `target ${t.text} is an odd address`)
    if (offset < -reach || offset >= reach) {
      throw new SyntaxProblem(t, `target ${t.text} is out of range (${offset} bytes away, limit ${reach})`)
    }
    return offset
  }
  const address = (t: Token): [number, number] => {
    const m = MEMORY.exec(t.text)
    if (!m) throw new SyntaxProblem(t, `expected offset(register), got "${t.text}"`)
    const text = (m[1] as string).trim() || '0'
    return [register({ ...t, text: m[2] as string }), immediate({ ...t, text }, -2048, 2047)]
  }

  const { op } = spec
  switch (spec.format) {
    case 'R':
      return encode(op, register(a), register(b), register(c), 0)
    case 'I':
      return encode(op, register(a), register(b), 0, immediate(c, -2048, 2047))
    case 'shift':
      return encode(op, register(a), register(b), 0, immediate(c, 0, 31))
    case 'load': {
      const [rs1, imm] = operands.length === 3 ? [register(b), immediate(c, -2048, 2047)] : address(b)
      return encode(op, register(a), rs1, 0, imm)
    }
    case 'S': {
      const [rs1, imm] = address(b)
      return encode(op, 0, rs1, register(a), imm)
    }
    case 'B':
      return encode(op, 0, register(a), register(b), offsetTo(c, 4096))
    case 'U':
      return encode(op, register(a), 0, 0, immediate(b, 0, 0xfffff) << 12)
    case 'J':
      return encode(op, register(a), 0, 0, offsetTo(b, 1 << 20))
    case 'fence':
      return encode(op, 0, 0, 0, (fenceSet(a) << 4) | fenceSet(b))
    case 'csr':
      return encode(op, register(a), register(c), 0, 0, csrNumber(b))
    case 'csri':
      return encode(op, register(a), 0, 0, immediate(c, 0, 31), csrNumber(b))
    case 'none':
      return encode(op, 0, 0, 0, 0)
  }
}

/** Two passes: the first places everything and records labels, the second encodes. Throws AssemblerError. */
export function assemble(source: string): Program {
  const symbols = new Map<string, number>()
  const size = { text: 0, data: 0 }
  const base = { text: TEXT_BASE, data: DATA_BASE }
  const items: Item[] = []
  const diagnostics: Diagnostic[] = []
  let section: SectionName = 'text'

  const guard = (line: number, body: () => void) => {
    try {
      body()
    } catch (e) {
      if (!(e instanceof SyntaxProblem)) throw e
      // Both halves of an expanded `la` can fail on the same operand; report it once.
      const last = diagnostics.at(-1)
      if (last?.line === line && last.column === e.column && last.message === e.message) return
      diagnostics.push({ line, column: e.column, message: e.message })
    }
  }

  const place = (line: number, at: Token, bytes: number, emit?: Item['emit']) => {
    if (size[section] + bytes > LIMIT[section]) {
      throw new SyntaxProblem(at, `.${section} is too large (limit ${LIMIT[section]} bytes)`)
    }
    if (emit) items.push({ line, section, offset: size[section], emit })
    size[section] += bytes
  }

  const directive = (line: number, name: Token, operands: Token[]) => {
    const values = (bytes: 1 | 4) => {
      if (!operands.length) throw new SyntaxProblem(name, `${name.text} needs at least one value`)
      for (const t of operands) {
        place(line, name, bytes, (view, offset, table) => {
          const value = evaluate(t, table)
          if (bytes === 1) view.setInt8(offset, inRange(t, value, -128, 255))
          else view.setInt32(offset, inRange(t, value, WORD_MIN, WORD_MAX), true)
        })
      }
    }
    switch (name.text.toLowerCase()) {
      case '.text':
      case '.data':
        checkCount(name, operands, 0)
        section = name.text.toLowerCase() === '.text' ? 'text' : 'data'
        return
      case '.word':
        return values(4)
      case '.byte':
        return values(1)
      case '.space':
        checkCount(name, operands, 1)
        return place(line, name, constant(operands[0] as Token, 0, WORD_MAX))
      case '.align': {
        // The operand is a power of two, as in the GNU assembler for RISC-V.
        checkCount(name, operands, 1)
        const unit = 2 ** constant(operands[0] as Token, 0, 16)
        const padding = -size[section] & (unit - 1)
        const fill = section === 'text'
        return place(line, name, padding, (view, offset) => {
          const end = offset + padding
          if (fill) for (let at = (offset + 3) & ~3; at + 4 <= end; at += 4) view.setInt32(at, 0x13, true)
        })
      }
      default:
        throw new SyntaxProblem(name, `unknown directive "${name.text}"`)
    }
  }

  const instruction = (line: number, name: Token, operands: Token[]) => {
    const mnemonic = name.text.toLowerCase()
    const pseudo = Object.hasOwn(PSEUDO, mnemonic) ? PSEUDO[mnemonic] : undefined
    if (!pseudo && !SPEC_BY_NAME.has(mnemonic)) {
      throw new SyntaxProblem(name, `unknown instruction "${name.text}"`)
    }
    if (section !== 'text') throw new SyntaxProblem(name, 'instructions are only allowed in .text')
    if (size.text & 3) throw new SyntaxProblem(name, 'instruction is not 4-byte aligned; add .align 2 before it')

    let expansion: Expansion = [[mnemonic, ...operands]]
    if (pseudo) {
      checkCount(name, operands, pseudo[0])
      expansion = pseudo[1](...(operands as [Token, Token, Token]))
    }
    for (const [real, ...parts] of expansion) {
      const spec = SPEC_BY_NAME.get(real) as Spec
      const tokens = parts.map((p) => (typeof p === 'string' ? { text: p, column: name.column } : p))
      const final = normalize(name, spec, tokens)
      place(line, name, 4, (view, offset, table) => {
        view.setInt32(offset, encodeInstruction(spec, final, TEXT_BASE + offset, table), true)
      })
    }
  }

  source.split(/\r?\n/).forEach((raw, index) => {
    const line = index + 1
    let text = raw.replace(/(#|\/\/).*$/, '')
    let column = 1
    guard(line, () => {
      for (let m = LABEL.exec(text); m; m = LABEL.exec(text)) {
        const label = { text: m[2] as string, column: column + (m[1] as string).length }
        if (symbols.has(label.text)) throw new SyntaxProblem(label, `"${label.text}" is already defined`)
        symbols.set(label.text, base[section] + size[section])
        text = text.slice(m[0].length)
        column += m[0].length
      }
      const m = /^(\s*)(\S+)/.exec(text)
      if (!m) return
      const name = { text: m[2] as string, column: column + (m[1] as string).length }
      const handle = name.text.startsWith('.') ? directive : instruction
      handle(line, name, splitOperands(text.slice(m[0].length), column + m[0].length))
    })
  })
  if (diagnostics.length) throw new AssemblerError(diagnostics)

  const bytes = { text: new Uint8Array(size.text), data: new Uint8Array(size.data) }
  const view = { text: new DataView(bytes.text.buffer), data: new DataView(bytes.data.buffer) }
  for (const item of items) guard(item.line, () => { item.emit(view[item.section], item.offset, symbols) })
  if (diagnostics.length) throw new AssemblerError(diagnostics)

  const lines = new Array<number>(Math.ceil(size.text / 4)).fill(0)
  for (const { section, offset, line } of items) if (section === 'text') lines[offset >> 2] = line
  return {
    entry: TEXT_BASE,
    text: { base: TEXT_BASE, data: bytes.text },
    data: { base: DATA_BASE, data: bytes.data },
    symbols,
    lines,
  }
}
