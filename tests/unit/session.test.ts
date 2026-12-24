import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { defaultCaches, defaultConfig, type MachineConfig } from '../../src/core/config.ts'
import { createHandler, type Update } from '../../src/worker/protocol.ts'
import { Session } from '../../src/worker/session.ts'

const kernel = (name: string) => readFileSync(new URL(`../../bench/programs/${name}`, import.meta.url), 'utf8')
const full: MachineConfig = {
  ...defaultConfig, frontEndDepth: 3, caches: defaultCaches,
  predictor: { kind: 'tage', bytes: 1024 }, btb: { entries: 64, ways: 2 }, ras: 8,
}
const open = (source: string, config = full) => {
  const { session } = Session.load(source, config)
  if (!session) throw new Error('did not assemble')
  return session
}

/** Everything but how far the run once got, which stepping back leaves alone on purpose. */
const visible = (session: Session) => ({ ...session.view(), maxCycle: null })

describe('stepping back', () => {
  test.each([
    ['full machine', full],
    ['perfect predictor, which has a trace', { ...full, predictor: { kind: 'perfect', bytes: 1024 } }],
    ['perceptron and random replacement', {
      ...full, predictor: { kind: 'perceptron', bytes: 1024 },
      caches: { ...defaultCaches, l1d: { size: 1024, ways: 4, replacement: 'random' } },
    }],
  ] as [string, MachineConfig][])('restores everything: %s', (_, config) => {
    const [there, back] = [open(kernel('quicksort-random.s'), config), open(kernel('quicksort-random.s'), config)]
    back.step(60_000)
    for (const [steps, cycle] of [[1, 59_999], [2_000, 57_999], [48_000, 9_999], [9_990, 9]] as const) {
      back.stepBack(steps)
      expect(back.cycle).toBe(cycle)
    }
    there.step(9)
    expect(visible(back)).toEqual(visible(there))
    // From here on both must behave the same, so nothing hidden was left behind.
    there.step(40_000)
    back.step(40_000)
    expect(visible(back)).toEqual(visible(there))
    expect(back.diagram(20_000, 50)).toEqual(there.diagram(20_000, 50))
    expect(back.memory(0x80100000, 6_000)).toEqual(there.memory(0x80100000, 6_000))
  })

  test('works from the end, past the beginning, and after snapshots were thinned out', () => {
    const session = open(kernel('sieve.s'))
    session.step(100_000_000)
    const end = session.view()
    expect(end.cycle).toBeGreaterThan(200_000)
    session.stepBack()
    expect(session.view().halt).toBeNull()
    session.step()
    expect(session.view()).toEqual(end)
    session.stepBack(100_000_000)
    expect(session.cycle).toBe(0)
    session.step(100_000_000)
    expect(session.view()).toEqual(end)
  })
})

describe('pipeline diagram', () => {
  test('load-use stall, by hand', () => {
    const session = open('lw t0, 0(gp)\nadd t1, t0, t0\nli a7, 93\necall', defaultConfig)
    session.step(100)
    expect(session.cycle).toBe(4 + 4 + 1)
    const rows = session.diagram(1, 10)
    expect(rows.slice(0, 4).map((r) => [r.start, r.cells.join(' '), r.end])).toEqual([
      [1, 'IF ID EX MEM WB', 'done'],
      [2, 'IF ID ID EX MEM WB', 'done'],
      [3, 'IF IF ID EX MEM WB', 'done'],
      [5, 'IF ID EX MEM WB', 'done'],
    ])
  })

  test('a mispredicted branch squashes two instructions', () => {
    const session = open('beq zero, zero, L\nnop\nL: li a7, 93\necall', defaultConfig)
    session.step(5)
    const rows = session.diagram(1, 10)
    expect(rows.map((r) => [r.start, r.cells.join(' '), r.end])).toEqual([
      [1, 'IF ID EX MEM WB', 'done'],
      [2, 'IF ID', 'squashed'],
      [3, 'IF', 'squashed'],
      [4, 'IF ID EX', 'flight'],
      [5, 'IF ID', 'flight'],
      [6, 'IF', 'flight'],
    ])
  })
})

test('each lost cycle in the diagram carries its cause', () => {
  const session = open('lw t0, 0(gp)\nadd t1, t0, t0\nbeq zero, zero, L\nnop\nnop\nL: li a7, 93\necall', defaultConfig)
  session.step(100)
  const rows = session.diagram(1, 5)
  expect(rows.map((r) => r.lost.map((c) => c ?? '.').join(' '))).toEqual([
    '. . . . .',
    '. . load-use . . .', // ID twice
    '. load-use . . . .', // held in IF behind it
    '. mispredict',
    'mispredict',
  ])
})

describe('finding and explaining predictions', () => {
  const source = 'li s0, 3\nl: addi s0, s0, -1\nbnez s0, l\nli a7, 93\necall'
  const session = open(source, { ...defaultConfig, predictor: { kind: 'bimodal', bytes: 256 } })
  session.step(100)

  test('steps through the wrong paths, one stop each, then starts over', () => {
    // Taken, taken, not taken against a counter that starts at weakly not taken: wrong, right, wrong.
    const first = session.findMispredict(0)
    const second = session.findMispredict(first?.seq ?? 0)
    expect(second?.seq).toBeGreaterThan(first?.seq ?? 0)
    expect(session.findMispredict(second?.seq ?? 0)).toEqual(first)
    expect(session.explain(first?.seq ?? 0, first?.cycle ?? 0)).toMatch(/bne s0, zero, .* was mispredicted/)
  })

  test('the log says how each prediction was made and how it turned out', () => {
    const log = session.view().predictor.recent
    expect(log.map((p) => [p.how, p.taken, p.actual])).toEqual([
      ['index 0x2, counter 3', true, false],
      ['index 0x2, counter 2', true, true],
      ['index 0x2, counter 1', false, true],
    ])
  })
})

describe('explanations', () => {
  const ask = (source: string, seq: number, cycle: number, config: MachineConfig = defaultConfig) => {
    const session = open(source, config)
    session.step(100_000)
    return session.explain(seq, cycle)
  }

  test('a load-use stall names the load, and the instruction behind it names the one it waits for', () => {
    const source = 'lw t0, 0(gp)\nadd t1, t0, t0\nli a7, 93\necall'
    expect(ask(source, 2, 4)).toMatch(/^add t1, t0, t0 needs the value that lw t0, 0\(gp\) is still loading/)
    expect(ask(source, 3, 4)).toMatch(/^addi a7, zero, 93 waits because add t1, t0, t0/)
    expect(ask(source, 2, 5)).toMatch(/One operand came straight from lw t0, 0\(gp\), then in WB/)
  })

  test('a squash names the branch or jump that caused it', () => {
    const branch = 'beq zero, zero, L\nnop\nL: li a7, 93\necall'
    expect(ask(branch, 2, 3)).toMatch(/fetched by mistake.*beq zero, zero, .* was mispredicted.*2 cycles/)
    expect(ask(branch, 3, 3)).toMatch(/was mispredicted/)
    expect(ask('j L\nnop\nL: li a7, 93\necall', 2, 2)).toMatch(/fetched by mistake.*jal .* jumps elsewhere/)
    expect(ask('fence.i\nnop\nli a7, 93\necall', 2, 5)).toMatch(/fence\.i changes how later instructions run/)
  })

  test('slow arithmetic and cache misses', () => {
    expect(ask('div t0, t1, t2\nnop\nli a7, 93\necall', 1, 20)).toMatch(/^div t0, t1, t2 needs several cycles in EX/)
    // The first cycle of the wait, when only MEM holds the bubble yet.
    expect(ask('div t0, t1, t2\nnop\nli a7, 93\necall', 1, 4)).toMatch(/^div t0, t1, t2 needs several cycles in EX/)
    expect(ask('div t0, t1, t2\nnop\nli a7, 93\necall', 2, 20)).toMatch(/^addi zero.* waits because div/)
    const cold = { ...defaultConfig, caches: defaultCaches }
    expect(ask('li a7, 93\necall', 1, 50, cold)).toMatch(/^addi a7, zero, 93 missed in the instruction cache/)
    expect(ask('lw t0, 0(gp)\nli a7, 93\necall', 1, 150, cold)).toMatch(/^lw t0, 0\(gp\) missed in the data cache/)
  })
})

test('forwarding: the newest producer wins', () => {
  const session = open('li t0, 1\nli t0, 2\nadd t1, t0, t0\nadd t2, t0, t1\nli a7, 93\necall', defaultConfig)
  session.step(100)
  expect(session.diagram(3, 2).map((r) => r.forwards)).toEqual([
    [{ stage: 'MEM', seq: 2 }],
    [{ stage: 'WB', seq: 2 }, { stage: 'MEM', seq: 3 }],
  ])
})

test('cache events follow the simulation in both directions', () => {
  const session = open(kernel('matmul.s'))
  session.step(5_000)
  const before = session.view().caches
  expect(before[1]?.events.some((e) => e.kind === 'miss')).toBe(true)
  session.step(3_000)
  session.stepBack(3_000)
  expect(session.view().caches).toEqual(before)
})

test('a program that never ends stops at the cycle limit', () => {
  const session = open('loop: j loop', { ...full, maxCycles: 3_000 })
  session.step(1_000_000)
  expect(session.view()).toMatchObject({ cycle: 3_000, halted: 'Stopped at the cycle limit' })
})

describe('worker protocol', () => {
  function connect() {
    const updates: Update[] = []
    const waiting: (() => void)[] = []
    let time = 0
    const send = createHandler((u) => updates.push(u), (f) => waiting.push(f), () => (time += 5))
    const state = () => {
      const last = updates.at(-1)
      if (last?.type !== 'state') throw new Error('no state')
      return last
    }
    return { send, updates, waiting, state }
  }

  test('load, step, step back, run, pause and reset', () => {
    const { send, waiting, state } = connect()
    send({ type: 'load', source: kernel('matmul.s'), config: full })
    expect(state().view.cycle).toBe(0)
    send({ type: 'step', cycles: 300 })
    const at300 = state().view
    send({ type: 'step', cycles: 1 })
    send({ type: 'back', cycles: 1 })
    expect(state().view).toEqual({ ...at300, maxCycle: 301 })

    send({ type: 'run' })
    expect(state().running).toBe(true)
    waiting.shift()?.()
    const paused = state().view.cycle
    expect(paused).toBeGreaterThan(300)
    send({ type: 'pause' })
    waiting.shift()?.() // the slice that was already scheduled must do nothing
    expect(state()).toMatchObject({ running: false, view: { cycle: paused } })

    send({ type: 'run' })
    while (waiting.length) waiting.shift()?.()
    expect(state()).toMatchObject({ running: false, view: { halt: { kind: 'exit', code: 0 } } })
    send({ type: 'reset' })
    expect(state().view.cycle).toBe(0)
  })

  test('source errors come back with their line', () => {
    const { send, updates } = connect()
    send({ type: 'load', source: 'nop\nbogus t0', config: full })
    expect(updates).toMatchObject([{ type: 'rejected', diagnostics: [{ line: 2 }] }])
  })

  test('the diagram follows the newest instruction or stays where it is put', () => {
    const { send, state } = connect()
    send({ type: 'load', source: kernel('matmul.s'), config: full })
    send({ type: 'step', cycles: 2_000 })
    expect(state().rows.at(-1)?.seq).toBe(state().view.lastSeq)
    send({ type: 'watch', diagram: { first: 100, count: 7 }, memory: 0x80000000, selected: { seq: 100, cycle: state().rows[0]?.start ?? 0 } })
    expect(state().rows.map((r) => r.seq)).toEqual([100, 101, 102, 103, 104, 105, 106])
    expect(state().memory).toHaveLength(256)
    expect(state().explanation).toBeNull() // that cycle belongs to another instruction
  })
})
