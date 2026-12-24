import { useId, useState } from 'react'

interface Point { x: string; y: number | null }
export interface Series { name: string; color: string; points: Point[] }
interface Bar {
  name: string
  color: string
  value: number
}
interface Part extends Bar {
  /** The letter this cause has in the pipeline diagram, and the color to write it in. */
  mark: string
  ink: string
}

const nice = (max: number) => {
  if (max <= 0) return { top: 1, step: 0.25 }
  const power = 10 ** Math.floor(Math.log10(max / 4))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s * 4 >= max) as number
  return { top: step * Math.ceil(max / step - 1e-9), step }
}

function Legend({ items }: { items: { name: string; color: string; mark?: string; ink?: string }[] }) {
  return <ul className="legend">{items.map((s) => <li key={s.name}><i className="key" style={{ background: s.color, color: s.ink }} aria-hidden="true">{s.mark}</i>{s.name}</li>)}</ul>
}

/** The same numbers as the chart above it, for anyone who cannot or does not want to read the picture. */
function DataTable({ columns, rows }: { columns: string[]; rows: (string | number)[][] }) {
  return (
    <details>
      <summary>Show as a table</summary>
      <div className="scroll-x" tabIndex={0} role="group" aria-label="Chart data">
        <table>
          <thead><tr>{columns.map((c) => <th key={c} scope="col">{c}</th>)}</tr></thead>
          <tbody>{rows.map((row) => <tr key={row[0]}>{row.map((v, i) => (i ? <td key={i}>{v}</td> : <th key={i} scope="row">{v}</th>))}</tr>)}</tbody>
        </table>
      </div>
    </details>
  )
}

interface LinesProps { title: string; note: string; xLabel: string; yLabel: string; series: Series[]; digits: number }

export function Lines({ title, note, xLabel, yLabel, series, digits }: LinesProps) {
  const id = useId()
  const [at, setAt] = useState<number | null>(null)
  const [W, H, L, R, T, B] = [640, 280, 48, 16, 12, 44]
  const xs = series[0]?.points.map((p) => p.x) ?? []
  const { top, step } = nice(Math.max(0, ...series.flatMap((s) => s.points.map((p) => p.y ?? 0))))
  const x = (i: number) => L + (i * (W - L - R)) / Math.max(1, xs.length - 1)
  const y = (v: number) => T + (1 - v / top) * (H - T - B)
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step)
  return (
    <section className="chart plotted" aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      <p className="facts">{note}</p>
      <Legend items={series} />
      <div className="plot">
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${yLabel} by ${xLabel.toLowerCase()}`} onMouseLeave={() => { setAt(null) }}>
          {ticks.map((t) => (
            <g key={t}><line className={t ? 'grid-line' : 'axis'} x1={L} x2={W - R} y1={y(t)} y2={y(t)} /><text x={L - 8} y={y(t)} dy="0.32em" textAnchor="end">{Number(t.toFixed(3))}</text></g>
          ))}
          {xs.map((label, i) => <text key={label} x={x(i)} y={H - B + 18} textAnchor="middle">{label}</text>)}
          <text x={(L + W - R) / 2} y={H - 6} textAnchor="middle">{xLabel}</text>
          {at !== null && <line className="axis" x1={x(at)} x2={x(at)} y1={T} y2={H - B} />}
          {series.map((s) => {
            const points = s.points.flatMap((p, i) => (p.y === null ? [] : [[x(i), y(p.y)] as const]))
            return (
              <g key={s.name}>
                <polyline points={points.map((p) => p.join(',')).join(' ')} fill="none" stroke={s.color} strokeWidth={2} />
                {points.map(([cx, cy]) => <circle key={cx} cx={cx} cy={cy} r={4} fill={s.color} className="dot" />)}
              </g>
            )
          })}
          {xs.map((label, i) => <rect key={label} x={x(i) - (W - L - R) / xs.length / 2} y={T} width={(W - L - R) / xs.length} height={H - T - B} fill="transparent" onMouseEnter={() => { setAt(i) }} />)}
        </svg>
        {at !== null && (
          <div className="tooltip" style={{ left: `${(100 * x(at)) / W}%`, transform: at > xs.length / 2 ? 'translateX(calc(-100% - 12px))' : 'translateX(12px)' }}>
            <b>{xLabel}: {xs[at]}</b>
            {[...series].sort((a, b) => (b.points[at]?.y ?? 0) - (a.points[at]?.y ?? 0)).map((s) => (
              <div key={s.name}><i className="key" style={{ background: s.color }} />{s.name} <span>{s.points[at]?.y?.toFixed(digits)}</span></div>
            ))}
          </div>
        )}
      </div>
      <DataTable columns={[xLabel, ...series.map((s) => s.name)]} rows={xs.map((label, i) => [label, ...series.map((s) => s.points[i]?.y?.toFixed(digits) ?? '')])} />
    </section>
  )
}

export function Bars({ title, note, groups }: { title: string; note: string; groups: { name: string; bars: Bar[] }[] }) {
  const id = useId()
  const top = Math.max(1, ...groups.flatMap((g) => g.bars.map((b) => b.value)))
  const names = groups[0]?.bars ?? []
  return (
    <section className="chart" aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      <p className="facts">{note}</p>
      <Legend items={names} />
      <div className="bars">
        {groups.map((g) => (
          <div key={g.name} className="bar-group">
            <span className="bar-name">{g.name}</span>
            <div>
              {g.bars.map((b) => (
                <div key={b.name} className="bar" title={`${g.name}, ${b.name}: ${b.value.toFixed(2)}`}>
                  <i style={{ width: `${(82 * b.value) / top}%`, background: b.color }} /><span>{b.value.toFixed(b.value < 10 ? 2 : 1)}</span>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
      <DataTable columns={['Program', ...names.map((b) => b.name)]} rows={groups.map((g) => [g.name, ...g.bars.map((b) => b.value.toFixed(2))])} />
    </section>
  )
}

export function Stacks({ title, note, unit, bars }: { title: string; note: string; unit: string; bars: { name: string; parts: Part[] }[] }) {
  const id = useId()
  const total = (b: { parts: Part[] }) => b.parts.reduce((n, p) => n + p.value, 0)
  const parts = bars[0]?.parts.filter((_, i) => bars.some((b) => (b.parts[i]?.value ?? 0) > 0)) ?? []
  return (
    <section className="chart" aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      <p className="facts">{note} Each bar is scaled to its own total, shown on the right in {unit}. Parts under 0.4% are only in the table.</p>
      <Legend items={parts} />
      <div className="bars">
        {bars.map((b) => (
          <div key={b.name} className="bar-group stacked">
            <span className="bar-name">{b.name}</span>
            <div className="stack">
              {b.parts.filter((p) => p.value > 0.004 * total(b)).map((p) => (
                <i key={p.name} title={`${b.name}. ${p.name}: ${p.value.toFixed(3)} ${unit}`} style={{ flexGrow: p.value, background: p.color, color: p.ink }}>{p.value > 0.03 * total(b) && p.mark}</i>
              ))}
            </div>
            <span className="bar-total">{total(b).toFixed(2)}</span>
          </div>
        ))}
      </div>
      <DataTable columns={['Program', ...parts.map((p) => p.name), 'Total']}
        rows={bars.map((b) => [b.name, ...parts.map((p) => (b.parts.find((q) => q.name === p.name)?.value ?? 0).toFixed(3)), total(b).toFixed(3)])} />
    </section>
  )
}
