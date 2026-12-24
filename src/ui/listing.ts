import { assemble, disassemble } from '../core/index.ts'

export interface SourceLine {
  number: number
  code: string
  comment: string
}

/** A stretch of a sentence. Instructions are set apart from the words around them. */
export interface Piece {
  code: boolean
  text: string
}

export interface Listing {
  lines: SourceLine[]
  /** What the program does, from the comment it opens with. */
  intro: string
  lineAt: (pc: number) => SourceLine | undefined
  /** An instruction as its author wrote it, or `text` if it is not in the program. */
  nameAt: (pc: number, text: string) => string
  /** Splits a sentence of the simulator, putting instructions back into the author's words. */
  pieces: (sentence: string) => Piece[]
}

/** Memory that holds no program. The CPU can fetch it when it guesses wrong. */
const NOTHING = '.word 0x00000000'

const bare = (code: string) => code.trim().replace(/^[\w.$]+:\s*/, '').replace(/\s+/g, ' ')

/** Returns null if the program does not assemble. */
export function listProgram(source: string): Listing | null {
  let program
  try {
    program = assemble(source)
  } catch {
    return null
  }
  const lines = source.replace(/\n$/, '').split('\n').map((text, i) => {
    const hash = text.indexOf('#')
    return { number: i + 1, code: (hash < 0 ? text : text.slice(0, hash)).trimEnd(), comment: hash < 0 ? '' : text.slice(hash + 1).trim() }
  })
  const opening = lines.slice(0, Math.max(0, lines.findIndex((l) => !l.comment || l.code))).map((l) => l.comment).join(' ')
  const { base, data: bytes } = program.text
  const lineAt = (pc: number) => lines[(program.lines[(pc - base) / 4] ?? 0) - 1]
  const nameAt = (pc: number, text: string) => {
    if (text === NOTHING) return '(past the end)'
    const line = lineAt(pc)
    // One line can stand for two instructions. The second is shown as it runs.
    return !line || lineAt(pc - 4) === line ? text : bare(line.code) || text
  }
  const words = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const names = new Map([[NOTHING, nameAt(0, NOTHING)]])
  for (let at = 0; at + 4 <= bytes.byteLength; at += 4) {
    const word = words.getInt32(at, true)
    const text = disassemble(word, base + at)
    names.set(text, nameAt(base + at, text))
  }
  const known = [...names].filter(([text]) => text.includes(' ') || text === 'ecall').sort(([a], [b]) => b.length - a.length)
  const pieces = (sentence: string) => {
    let out: Piece[] = [{ code: false, text: sentence }]
    for (const [text, name] of known) {
      if (!sentence.includes(text)) continue
      out = out.flatMap((p) => (p.code ? [p] : p.text.split(text).flatMap((rest, i) => [...(i ? [{ code: true, text: name }] : []), { code: false, text: rest }])))
    }
    return out.filter((p) => p.text)
  }
  return { lines, intro: opening.match(/^.*?[.!?](?= |$)/)?.[0] ?? opening, lineAt, nameAt, pieces }
}
