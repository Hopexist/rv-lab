import { readFileSync, readdirSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { assemble } from '../../src/core/asm/assembler.ts'
import { parseElf } from '../../src/core/asm/elf.ts'
import { defaultCaches, defaultConfig, PREDICTORS, type MachineConfig } from '../../src/core/config.ts'
import { branchTaken } from '../../src/core/isa/alu.ts'
import { Op } from '../../src/core/isa/ops.ts'
import { createPipeline } from '../../src/core/machine.ts'
import { generate } from '../fuzz/generate.ts'
import { imageOf, lockstep } from '../helpers.ts'

const DIR = new URL('../elf/', import.meta.url)
const elfs = readdirSync(DIR).filter((n) => n.endsWith('.elf')).map((n) => parseElf(readFileSync(new URL(n, DIR))))
const btb = { entries: 16, ways: 2 }

test.each(PREDICTORS)('%s: 51 official tests pass in lockstep with each kind of BTB', (kind) => {
  expect(elfs).toHaveLength(51)
  for (const elf of elfs) {
    for (const over of [{ btb: null, ras: 0 }, { btb, ras: 4, frontEndDepth: 7 }, { btb: 'ideal', ras: 16, caches: defaultCaches }] as const) {
      const p = lockstep(elf, { predictor: { kind, bytes: 1024 }, ...over })
      expect(p.halt).toEqual({ kind: 'exit', code: 0 })
      if (kind === 'perfect') {
        expect([p.stats.branchMispredicts, p.stats.jumpMispredicts]).toEqual([0, 0])
        expect(p.cpiStack()).toMatchObject({ mispredict: 0, 'id-redirect': 0 })
      }
    }
  }
})

const fib = (n: number) => `
    li sp, 0x80200000
    li a0, ${n}
    call fib
    li a7, 93
    ecall
  fib:
    li t0, 2
    blt a0, t0, done
    addi sp, sp, -12
    sw ra, 0(sp)
    sw s0, 4(sp)
    sw a0, 8(sp)
    addi a0, a0, -1
    call fib
    mv s0, a0
    lw a0, 8(sp)
    addi a0, a0, -2
    call fib
    add a0, a0, s0
    lw ra, 0(sp)
    lw s0, 4(sp)
    addi sp, sp, 12
  done:
    ret`

describe('speculative state is repaired exactly', () => {
  test('the RAS never misses while the call depth fits, whatever gets squashed', () => {
    for (const frontEndDepth of [0, 5, 15]) {
      for (const config of [null, btb]) {
        const p = lockstep(imageOf(assemble(fib(12))), { frontEndDepth, btb: config, ras: 16, predictor: { kind: 'gshare', bytes: 1024 } })
        expect(p.halt).toEqual({ kind: 'exit', code: 144 })
        expect(p.stats.branchMispredicts).toBeGreaterThan(20)
        expect(p.stats.jumpMispredicts).toBe(0)
      }
    }
  })

  test('every retired branch was predicted with exactly the outcomes of the branches before it', () => {
    // With an ideal BTB every branch is recognised in IF, so nothing may be missing from the history.
    const machine: MachineConfig = { ...defaultConfig, maxCycles: 300_000, btb: 'ideal', ras: 16, predictor: { kind: 'gshare', bytes: 1024 } }
    const check = (source: string, frontEndDepth: number) => {
      const program = assemble(source)
      const p = createPipeline(imageOf(program, program.symbols.get('tohost')), { ...machine, frontEndDepth })
      let [lo, hi, checked] = [0, 0, 0]
      while (!p.halt) {
        const s = p.stages.at(-1)
        const branch = s?.valid && s.d.op >= Op.BEQ && s.d.op <= Op.BGEU
        if (s && branch) {
          expect([s.historyLo, s.historyHi]).toEqual([lo, hi])
          hi = (hi << 1) | (lo >>> 31)
          lo = (lo << 1) | (branchTaken(s.d.op, s.a, s.b) ? 1 : 0)
          checked++
        }
        p.tick()
      }
      return { checked, wrong: p.stats.branchMispredicts }
    }
    for (const frontEndDepth of [0, 3, 15]) {
      const { checked, wrong } = check(fib(11), frontEndDepth)
      expect(wrong).toBeGreaterThan(20)
      expect(checked).toBe(287) // fib(11) makes 2 x 144 - 1 calls, with one branch each
    }
    // Random programs put branches at every distance from each other, and add traps and CSR flushes.
    // A branch to the very next instruction is left out: guessing its direction wrong still fetches the right path,
    // so there is no squash, and the branches just behind it keep the history they were predicted with.
    let [branches, wrong] = [0, 0]
    for (let seed = 1; seed <= 2_000; seed++) {
      const source = generate(seed)
      if (/^b\w+ .*, ([LS]\d+)\n\1:/m.test(source)) continue
      const result = check(source, seed % 4)
      branches += result.checked
      wrong += result.wrong
    }
    expect(branches).toBeGreaterThan(5_000)
    expect(wrong).toBeGreaterThan(500)
  })
})
