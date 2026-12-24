import { execFileSync } from 'node:child_process'
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { isMainThread, parentPort, Worker } from 'node:worker_threads'
import {
  assemble, createPipeline, defaultCaches, defaultConfig, PREDICTORS,
  type MachineConfig, type PredictorKind,
} from '../src/core/index.ts'

/** Runs every experiment in PLAN.md 3.3 and writes bench/results/. Run it with `npm run bench`. */

const PROGRAMS = new URL('./programs/', import.meta.url)
const RESULTS = new URL('./results/', import.meta.url)

interface Job {
  kernel: string
  config: MachineConfig
}

/** One simulation. Every rate and average is worked out from these. */
type Row = Record<string, string | number>

function simulate({ kernel, config }: Job): Row {
  const program = assemble(readFileSync(new URL(`${kernel}.s`, PROGRAMS), 'utf8'))
  const p = createPipeline({ entry: program.entry, segments: [program.text, program.data] }, config)
  p.run()
  if (p.halt?.kind !== 'exit' || p.halt.code !== 0) throw new Error(`${kernel} stopped with ${JSON.stringify(p.halt)}`)
  p.checkAccounting()
  const { branches, branchMispredicts, indirectJumps, jumpMispredicts } = p.stats
  const { btb } = config
  return {
    kernel,
    predictor: config.predictor.kind,
    budgetBytes: config.predictor.bytes,
    storageBits: p.frontEnd.direction.storageBits,
    frontEndDepth: config.frontEndDepth,
    btb: btb === null ? 'none' : btb === 'ideal' ? 'ideal' : `${btb.entries}x${btb.ways}`,
    ras: config.ras,
    caches: config.caches ? 'default' : 'ideal',
    instructions: p.retired,
    cycles: p.cycle,
    branches,
    branchMispredicts,
    indirectJumps,
    jumpMispredicts,
    mpki: round((1000 * (branchMispredicts + jumpMispredicts)) / p.retired),
    ipc: round(p.retired / p.cycle),
    ...Object.fromEntries(Object.entries(p.cpiStack()).map(([cause, cycles]) => [`cycles:${cause}`, cycles])),
  }
}

const round = (x: number) => Number(x.toFixed(4))
const KIB = 1024

if (isMainThread) {
  await main()
} else {
  parentPort?.on('message', (job: Job) => parentPort?.postMessage(simulate(job)))
}

async function main(): Promise<void> {
  const kernels = readdirSync(PROGRAMS).map((file) => file.replace(/\.s$/, '')).sort()
  /** Ideal caches and BTB, so that only the direction predictor differs. */
  const study: MachineConfig = { ...defaultConfig, frontEndDepth: 7, btb: 'ideal', ras: 16 }
  const realBtb = { entries: 512, ways: 4 }
  const at = (kind: PredictorKind, kib = 4) => ({ predictor: { kind, bytes: kib * KIB } })
  const each = (configs: MachineConfig[], names = kernels) =>
    configs.flatMap((config) => names.map((kernel) => ({ kernel, config })))

  const reference = PREDICTORS.map((kind) => ({ ...study, ...at(kind) }))
  const sized = PREDICTORS.filter((kind) => !['not-taken', 'btfn', 'perfect'].includes(kind))
  const experiments: Record<string, Job[]> = {
    // The speedups of experiment 4 come from these runs too.
    accuracy: each(reference),
    budget: each([1, 4, 16, 64].flatMap((kib) => sized.map((kind) => ({ ...study, ...at(kind, kib) })))),
    depth: each([0, 3, 7, 11, 15].flatMap((frontEndDepth) => reference.map((c) => ({ ...c, frontEndDepth })))),
    'cpi-stacks': each((['not-taken', 'bimodal', 'tage', 'perfect'] as const).map((kind) => (
      { ...study, ...at(kind), btb: realBtb, caches: defaultCaches }))),
    'btb-ras': each([
      { ...study, ...at('tage'), btb: realBtb },
      { ...study, ...at('tage'), btb: realBtb, ras: 0 },
      { ...study, ...at('tage'), btb: null },
      { ...study, ...at('tage'), btb: null, ras: 0 },
    ], ['fibonacci', 'interpreter']),
  }

  const started = performance.now()
  const rows = await runAll([...new Map(Object.values(experiments).flat().map((job) => [JSON.stringify(job), job])).entries()])
  const commit = sourceCommit()
  mkdirSync(RESULTS, { recursive: true })
  for (const [name, jobs] of Object.entries(experiments)) {
    const table = jobs.map((job) => rows.get(JSON.stringify(job)) as Row)
    const columns = Object.keys(table[0] as Row)
    const lines = table.map((row) => `  ${JSON.stringify(row)}`).join(',\n')
    writeFileSync(new URL(`${name}.json`, RESULTS), `{"experiment":"${name}","commit":"${commit}","rows":[\n${lines}\n]}\n`)
    writeFileSync(
      new URL(`${name}.csv`, RESULTS),
      [['commit', ...columns], ...table.map((row) => [commit, ...columns.map((c) => row[c])])].map((l) => l.join(',')).join('\n') + '\n',
    )
  }
  summarise(experiments['accuracy'] as Job[], rows)
  console.log(`${rows.size} simulations in ${((performance.now() - started) / 1000).toFixed(0)} s, source commit ${commit}`)
}

/** The last commit that touched the simulator, this file or the kernels. */
function sourceCommit(): string {
  const git = (...args: string[]) => execFileSync('git', args, { cwd: new URL('..', import.meta.url), encoding: 'utf8' }).trim()
  const sources = ['src/core', 'bench/cli.ts', 'bench/programs']
  return git('log', '-1', '--format=%h', '--abbrev=10', '--', ...sources) + (git('status', '--porcelain', '--', ...sources) ? '-dirty' : '')
}

/** Shares the simulations out over the CPU's cores. The results do not depend on the order. */
async function runAll(jobs: [string, Job][]): Promise<Map<string, Row>> {
  const rows = new Map<string, Row>()
  let next = 0
  const threads = Math.min(jobs.length, Math.max(1, availableParallelism() - 1))
  await Promise.all(Array.from({ length: threads }, () => new Promise<void>((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url))
    let key = ''
    const feed = () => {
      const job = jobs[next++]
      if (!job) {
        void worker.terminate()
        resolve()
        return
      }
      key = job[0]
      worker.postMessage(job[1])
    }
    worker.on('message', (row: Row) => {
      rows.set(key, row)
      feed()
    })
    worker.on('error', reject)
    feed()
  })))
  return rows
}

function summarise(jobs: Job[], rows: Map<string, Row>): void {
  const table: Record<string, Record<string, number>> = {}
  for (const job of jobs) {
    const row = rows.get(JSON.stringify(job)) as Row
    ;(table[job.kernel] ??= {})[job.config.predictor.kind] = Number(row['mpki'])
  }
  console.log('Mispredicts per 1,000 instructions, 4 KiB, ideal BTB and caches, F = 7')
  console.table(table)
}
