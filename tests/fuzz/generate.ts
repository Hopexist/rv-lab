import { Rng } from '../../src/core/rng.ts'

const REGS = ['a0', 'a1', 'a2', 'a3', 'a4', 'a5', 't0', 't1']
const ALU = 'add sub sll slt sltu xor srl sra or and'.split(' ')
const MULDIV = 'mul mulh mulhsu mulhu div divu rem remu'.split(' ')
const ALUI = 'addi slti sltiu xori ori andi'.split(' ')
const SHIFTS = ['slli', 'srli', 'srai']
const LOADS = ['lb', 'lh', 'lw', 'lbu', 'lhu']
const STORES = ['sb', 'sh', 'sw']
const BRANCHES = ['beq', 'bne', 'blt', 'bge', 'bltu', 'bgeu']

/**
 * A random program that always terminates: every branch goes forwards except the back edge of a
 * counted loop. s0 (loop), s1 (data base), s2 (jump target), t5, t6 (handler) are never picked at random,
 * so loops, addresses and the trap handler stay intact. A few registers means many hazards.
 */
export function generate(seed: number): string {
  const rng = new Rng(seed)
  const pick = <T>(list: readonly T[]) => list[rng.below(list.length)] as T
  const reg = () => (rng.below(12) === 0 ? 'zero' : pick(REGS))
  const lines = [
    'la t5, handler', 'csrw mtvec, t5', 'la s1, buffer',
    ...REGS.map((r) => `li ${r}, ${pick([0, 1, -1, 2, 7, -0x80000000, 0x7fffffff, rng.next()])}`),
  ]
  let label = 0

  const simple = () => {
    const kind = rng.below(20)
    if (kind < 6) return `${pick(ALU)} ${reg()}, ${reg()}, ${reg()}`
    if (kind < 9) return `${pick(ALUI)} ${reg()}, ${reg()}, ${rng.below(4096) - 2048}`
    if (kind < 10) return `${pick(SHIFTS)} ${reg()}, ${reg()}, ${rng.below(32)}`
    if (kind < 13) return `${pick(LOADS)} ${reg()}, ${rng.below(120)}(s1)`
    if (kind < 16) return `${pick(STORES)} ${reg()}, ${rng.below(120)}(s1)`
    if (kind < 17) return `${pick(MULDIV)} ${reg()}, ${reg()}, ${reg()}`
    if (kind < 18) return `${pick(['lui', 'auipc'])} ${reg()}, ${rng.below(1 << 20)}`
    if (kind < 19) return pick(['fence', 'fence.i', 'ebreak', 'ecall', '.word 0', 'csrr a0, 0x123'])
    return pick([`csrrw ${reg()}, mcause, ${reg()}`, `csrrs ${reg()}, mcause, ${reg()}`, `csrrci ${reg()}, mcause, 5`, `rdcycle ${reg()}`])
  }
  const some = (max: number) => { for (let n = rng.below(max); n > 0; n--) lines.push(simple()) }

  for (let blocks = 3 + rng.below(6); blocks > 0; blocks--) {
    some(5)
    const id = label++
    switch (rng.below(6)) {
      case 0: // forward branch
      case 1:
        lines.push(`${pick(BRANCHES)} ${reg()}, ${reg()}, L${id}`)
        some(4)
        break
      case 2:
        lines.push(`jal ${pick(['zero', 'ra'])}, L${id}`)
        some(3)
        break
      case 3: // indirect jump, sometimes with the odd bit that JALR clears
        lines.push(`la s2, L${id}`, `jalr ${pick(['zero', 'ra'])}, ${rng.below(2)}(s2)`)
        some(3)
        break
      case 4: // counted loop with a branch inside
        lines.push(`li s0, ${1 + rng.below(6)}`, `B${id}:`)
        some(5)
        lines.push(`${pick(BRANCHES)} ${reg()}, ${reg()}, S${id}`)
        some(3)
        lines.push(`S${id}:`, 'addi s0, s0, -1', `bnez s0, B${id}`)
        break
      case 5: // call and return
        lines.push(`call F${id}`, `j L${id}`, `F${id}:`)
        some(3)
        lines.push('ret')
        break
    }
    lines.push(`L${id}:`)
  }
  some(5)
  lines.push(
    'la t5, tohost', 'li t6, 1', 'sw t6, 0(t5)',
    // Skip the trapping instruction and carry on.
    'handler:', 'csrr t6, mepc', 'addi t6, t6, 4', 'csrw mepc, t6', 'mret',
    '.data', 'tohost: .word 0', 'buffer: .space 128',
  )
  return lines.join('\n')
}
