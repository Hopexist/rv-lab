import { defaultCaches, PREDICTORS, REPLACEMENTS, type CacheHierarchyConfig, type MachineConfig, type PredictorKind, type Replacement } from '../core/index.ts'
import { SMALL_CACHES } from './desk.ts'
import { bytes, PREDICTOR_NAMES } from './names.ts'

const BTBS: Record<string, MachineConfig['btb']> = {
  none: null, '64 entries': { entries: 64, ways: 2 }, '512 entries': { entries: 512, ways: 4 }, ideal: 'ideal',
}
const btbName = (btb: MachineConfig['btb']) =>
  Object.keys(BTBS).find((k) => JSON.stringify(BTBS[k]) === JSON.stringify(btb)) ?? 'custom'

interface Props {
  config: MachineConfig
  onChange: (config: MachineConfig) => void
}

function Settings({ config, onChange }: Props) {
  const set = (change: Partial<MachineConfig>) => { onChange({ ...config, ...change }) }
  const { caches } = config
  const setCaches = (change: Partial<CacheHierarchyConfig>) => { if (caches) set({ caches: { ...caches, ...change } }) }
  const btb = btbName(config.btb)
  const cacheSize = caches === null ? 'ideal' : caches.line === SMALL_CACHES.line ? 'tiny' : 'default'
  return (
    <fieldset className="settings" aria-label="Machine">
      <label>Predictor
        <select value={config.predictor.kind} onChange={(e) => { set({ predictor: { ...config.predictor, kind: e.target.value as PredictorKind } }) }}>
          {PREDICTORS.map((kind) => <option key={kind} value={kind}>{PREDICTOR_NAMES[kind]}</option>)}
        </select>
      </label>
      <label>Budget
        <select value={config.predictor.bytes} onChange={(e) => { set({ predictor: { ...config.predictor, bytes: Number(e.target.value) } }) }}>
          {[...new Set([256, 1024, 4096, 16384, 65536, config.predictor.bytes])].sort((a, b) => a - b)
            .map((n) => <option key={n} value={n}>{bytes(n)}</option>)}
        </select>
      </label>
      <label>Extra fetch stages
        <input type="number" min={0} max={15} value={config.frontEndDepth}
          onChange={(e) => { set({ frontEndDepth: Math.min(15, Math.max(0, Math.trunc(Number(e.target.value)))) }) }} />
      </label>
      <label>Branch target buffer
        <select value={btb} onChange={(e) => { set({ btb: BTBS[e.target.value] ?? null }) }}>
          {btb === 'custom' && <option>custom</option>}
          {Object.keys(BTBS).map((name) => <option key={name}>{name}</option>)}
        </select>
      </label>
      <label>Return stack
        <select value={config.ras} onChange={(e) => { set({ ras: Number(e.target.value) }) }}>
          {[...new Set([0, 4, 16, config.ras])].sort((a, b) => a - b).map((n) => <option key={n} value={n}>{n ? `${n} entries` : 'none'}</option>)}
        </select>
      </label>
      <label>Caches
        <select value={cacheSize} onChange={(e) => { set({ caches: { ideal: null, default: defaultCaches, tiny: SMALL_CACHES }[e.target.value] ?? null }) }}>
          <option value="ideal">ideal, never miss</option>
          <option value="default">16 KiB L1, 128 KiB L2</option>
          <option value="tiny">256 B L1, 2 KiB L2</option>
        </select>
      </label>
      {caches && (
        <>
          <label>Replacement
            <select value={caches.l1d.replacement} onChange={(e) => {
              const replacement = e.target.value as Replacement
              const { l1i, l1d, l2 } = caches
              setCaches({ l1i: { ...l1i, replacement }, l1d: { ...l1d, replacement }, l2: { ...l2, replacement } })
            }}>
              {REPLACEMENTS.map((r) => <option key={r}>{r}</option>)}
            </select>
          </label>
          <label>Writes
            <select value={caches.writePolicy} onChange={(e) => { setCaches({ writePolicy: e.target.value as CacheHierarchyConfig['writePolicy'] }) }}>
              <option>write-back</option>
              <option>write-through</option>
            </select>
          </label>
        </>
      )}
    </fieldset>
  )
}

/** The machine in one row. The settings open under it. */
export function Machine({ config, onChange }: Props) {
  const { predictor, frontEndDepth, btb, ras, caches } = config
  const facts = [
    `${PREDICTOR_NAMES[predictor.kind]}, ${bytes(predictor.bytes)}`,
    `${frontEndDepth} extra fetch stage${frontEndDepth === 1 ? '' : 's'}`,
    btb === null ? 'no target buffer' : btb === 'ideal' ? 'ideal target buffer' : `${btb.entries}-entry target buffer`,
    ras ? `${ras}-entry return stack` : 'no return stack',
    caches ? `${bytes(caches.l1d.size)} L1, ${bytes(caches.l2.size)} L2` : 'ideal caches',
  ]
  return (
    <details className="machine">
      <summary><b>Machine</b><span className="machine-facts">{facts.map((f) => <span key={f}>{f}</span>)}</span><u>Change</u></summary>
      <Settings config={config} onChange={onChange} />
    </details>
  )
}
