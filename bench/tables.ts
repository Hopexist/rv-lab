/**
 * Writes the tables and figures in README.md and docs/FINDINGS.md from bench/results/, between marker comments.
 * Run by `npm run bench`. A test checks that the documents are up to date.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { PREDICTORS, type PredictorKind } from '../src/core/index.ts'
import { PREDICTOR_NAMES } from '../src/ui/names.ts'

type Row = Record<string, string | number>

export const DOCUMENTS = ['README.md', 'docs/FINDINGS.md'].map((path) => new URL(`../${path}`, import.meta.url))

const rowsOf = (experiment: string) =>
  (JSON.parse(readFileSync(new URL(`results/${experiment}.json`, import.meta.url), 'utf8')) as { rows: Row[] }).rows
const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length
const geomean = (values: number[]) => Math.exp(mean(values.map(Math.log)))
const table = (head: string[], body: string[][]) =>
  [head, head.map((_, i) => (i ? '---:' : '---')), ...body].map((cells) => `| ${cells.join(' | ')} |`).join('\n')

function tables(): Record<string, string> {
  const [accuracy, budget, depth, stacks, targets] = ['accuracy', 'budget', 'depth', 'cpi-stacks', 'btb-ras'].map(rowsOf) as [Row[], Row[], Row[], Row[], Row[]]
  const kernels = [...new Set(accuracy.map((r) => String(r['kernel'])))]
  const pick = (rows: Row[], where: Row, value: string) => {
    const found = rows.filter((r) => Object.entries(where).every(([k, v]) => r[k] === v))
    if (found.length !== 1) throw new Error(`${found.length} rows match ${JSON.stringify(where)}`)
    return Number((found[0] as Row)[value])
  }
  const each = (rows: Row[], where: Row, value: string) => kernels.map((kernel) => pick(rows, { ...where, kernel }, value))
  const names = (kinds: readonly PredictorKind[]) => kinds.map((k) => PREDICTOR_NAMES[k])
  const speedups = (predictor: string) => kernels.map((kernel) =>
    pick(accuracy, { kernel, predictor: 'not-taken' }, 'cycles') / pick(accuracy, { kernel, predictor }, 'cycles'))
  const sized = PREDICTORS.filter((p) => budget.some((r) => r['predictor'] === p))
  const sizes = [1024, 4096, 16384, 65536]
  const depths = [0, 3, 7, 11, 15]
  const tage = stacks.filter((r) => r['predictor'] === 'tage')
  const share = (r: Row, cause: string) => `${((100 * Number(r[`cycles:${cause}`])) / Number(r['cycles'])).toFixed(0)}%`

  return {
    headline: table(['Predictor, 4 KiB', 'Mispredicts per 1,000 instructions', 'Instructions per cycle', 'Speedup over always not taken'], PREDICTORS.map((p) => [
      PREDICTOR_NAMES[p], mean(each(accuracy, { predictor: p }, 'mpki')).toFixed(1),
      geomean(each(accuracy, { predictor: p }, 'ipc')).toFixed(2), `${geomean(speedups(p)).toFixed(2)}×`,
    ])),
    accuracy: table(['Kernel', ...names(PREDICTORS)], [
      ...kernels.map((kernel) => [kernel, ...PREDICTORS.map((predictor) => pick(accuracy, { kernel, predictor }, 'mpki').toFixed(1))]),
      ['**Mean**', ...PREDICTORS.map((predictor) => `**${mean(each(accuracy, { predictor }, 'mpki')).toFixed(1)}**`)],
    ]),
    budget: table(['Mean', ...sizes.map((s) => `${s / 1024} KiB`)], sized.map((predictor) =>
      [PREDICTOR_NAMES[predictor], ...sizes.map((budgetBytes) => mean(each(budget, { predictor, budgetBytes }, 'mpki')).toFixed(2))])),
    'budget-kernels': table(['1 KiB → 64 KiB', ...names(sized)], kernels.map((kernel) => [kernel, ...sized.map((predictor) =>
      [1024, 65536].map((budgetBytes) => pick(budget, { kernel, predictor, budgetBytes }, 'mpki').toFixed(1)).join(' → '))])),
    depth: table(['Geometric mean', ...depths.map((d) => `F = ${d}`)], PREDICTORS.map((predictor) =>
      [PREDICTOR_NAMES[predictor], ...depths.map((frontEndDepth) => geomean(each(depth, { predictor, frontEndDepth }, 'ipc')).toFixed(3))])),
    'depth-kernels': table(['F = 0 → F = 15', ...names(PREDICTORS)], kernels.map((kernel) => [kernel, ...PREDICTORS.map((predictor) =>
      [0, 15].map((frontEndDepth) => pick(depth, { kernel, predictor, frontEndDepth }, 'ipc').toFixed(2)).join(' → '))])),
    speedup: table(['Kernel', ...names(PREDICTORS)], [
      ...kernels.map((kernel, k) => [kernel, ...PREDICTORS.map((p) => (speedups(p)[k] as number).toFixed(2))]),
      ['**Geometric mean**', ...PREDICTORS.map((p) => `**${geomean(speedups(p)).toFixed(2)}**`)],
    ]),
    stacks: table(['Kernel', 'Cycles per instruction', 'Useful work', 'Mispredict', 'Data cache', 'Load-use', 'Multiply, divide'], tage.map((r) => [
      String(r['kernel']), (Number(r['cycles']) / Number(r['instructions'])).toFixed(2),
      ...['base', 'mispredict', 'dcache', 'load-use', 'muldiv'].map((cause) => share(r, cause)),
    ])),
    targets: table(['Kernel', 'BTB', 'Return stack', 'Cycles', 'Indirect jumps mispredicted'], targets.map((r) => [
      String(r['kernel']), r['btb'] === 'none' ? 'off' : 'on', r['ras'] === 0 ? 'off' : 'on', Number(r['cycles']).toLocaleString('en-US'),
      `${Number(r['jumpMispredicts']).toLocaleString('en-US')} of ${Number(r['indirectJumps']).toLocaleString('en-US')}`,
    ])),
  }
}

/** Figures used inside sentences. */
function figures(): Record<string, string> {
  const [accuracy, budget, depth, stacks, targets] = ['accuracy', 'budget', 'depth', 'cpi-stacks', 'btb-ras'].map(rowsOf) as [Row[], Row[], Row[], Row[], Row[]]
  const values = (rows: Row[], where: Row, value: string) =>
    rows.filter((r) => Object.entries(where).every(([k, v]) => r[k] === v)).map((r) => Number(r[value]))
  const mpki = (predictor: string) => mean(values(accuracy, { predictor }, 'mpki'))
  const ipc = (predictor: string, frontEndDepth = 7) => geomean(values(depth, { predictor, frontEndDepth }, 'ipc'))
  const speed = (predictor: string, over: string) => geomean(values(accuracy, { predictor }, 'cycles').map((c, i) =>
    (values(accuracy, { predictor: over }, 'cycles')[i] as number) / c))
  const gap = (f: number) => ipc('tage', f) - ipc('not-taken', f)
  const gain = (predictor: string) => {
    const at = (budgetBytes: number) => mean(values(budget, { predictor, budgetBytes }, 'mpki'))
    return 1 - at(65536) / at(1024)
  }
  const percent = (x: number) => `${(100 * x).toFixed(0)}%`
  const one = (where: Row, value: string) => values(targets, where, value)[0] as number
  const list = { kernel: 'linked-list', predictor: 'tage' }
  const jump = { kernel: 'interpreter', btb: 'none', ras: 16 }
  /** The one value a column has in every row. Fails if the experiment ever mixes several. */
  const only = (rows: Row[], column: string) => {
    const found = new Set(rows.map((r) => r[column]))
    if (found.size !== 1) throw new Error(`${column} has ${found.size} values`)
    return String([...found][0])
  }
  return {
    programs: String(new Set(accuracy.map((r) => r['kernel'])).size),
    stages: only(accuracy, 'frontEndDepth'),
    penalty: String(2 + Number(only(accuracy, 'frontEndDepth'))), // PLAN.md 2.1: a mispredict costs 2 + F
    speedup: speed('tage', 'not-taken').toFixed(1),
    'largest-gain': percent(Math.max(...PREDICTORS.filter((p) => values(budget, { predictor: p }, 'mpki').length).map(gain))),
    'speedup-bimodal': speed('bimodal', 'not-taken').toFixed(1),
    'gap-0': gap(0).toFixed(2),
    'gap-15': gap(15).toFixed(2),
    'gap-ratio': (gap(15) / gap(0)).toFixed(1),
    'fewer-mispredicts': percent(1 - mpki('tage') / mpki('bimodal')),
    'tage-over-bimodal': percent(speed('tage', 'bimodal') - 1),
    'perfect-over-tage': percent(speed('perfect', 'tage') - 1),
    'list-memory': percent((values(stacks, list, 'cycles:dcache')[0] as number) / (values(stacks, list, 'cycles')[0] as number)),
    'no-stack': percent(one({ kernel: 'fibonacci', btb: '512x4', ras: 0 }, 'cycles') / one({ kernel: 'fibonacci', btb: '512x4', ras: 16 }, 'cycles') - 1),
    'lucky-jumps': (one(jump, 'indirectJumps') - one(jump, 'jumpMispredicts')).toLocaleString('en-US'),
    jumps: one(jump, 'indirectJumps').toLocaleString('en-US'),
  }
}

/** The document with every marked table and figure replaced by the current one. */
export function fill(text: string): string {
  const [all, single] = [tables(), figures()]
  return text.replace(/(<!-- =([\w-]+) -->).*?(<!-- = -->)/g, (_, open: string, name: string, close: string) => {
    const made = single[name]
    if (!made) throw new Error(`no figure is called "${name}"`)
    return open + made + close
  }).replace(/(<!-- table:([\w-]+) -->\n)[^]*?(<!-- end -->)/g, (_, open: string, name: string, close: string) => {
    const made = all[name]
    if (!made) throw new Error(`no table is called "${name}"`)
    return `${open}\n${made}\n\n${close}`
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  for (const url of DOCUMENTS) writeFileSync(url, fill(readFileSync(url, 'utf8')))
}
