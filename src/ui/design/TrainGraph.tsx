import { useEffect, useRef, type KeyboardEvent } from 'react'
import type { DiagramRow } from '../../worker/session.ts'
import { causeColor, infoOf } from '../causes.ts'
import { stageNames } from '../../worker/session.ts'
import { layOutColumns } from '../columns.ts'
import { Registers } from '../Machine.tsx'
import { useDesk } from './desk.ts'
import { Code, Cycles, Explanation, Legend, Machine, Mark, Top, Transport } from './parts.tsx'

const STEP = 32
const HEAD = 46
const NAMES: Record<string, string> = { IF: 'Fetch', ID: 'Decode', EX: 'Execute', MEM: 'Memory', WB: 'Write back' }

/** Direction B: stages are stations, cycles run across, and every instruction is a train. */
export function TrainGraph() {
  const desk = useDesk({ count: 90, lead: 25 })
  const { rows, group, culprit, selected } = desk
  const box = useRef<HTMLDivElement>(null)
  const stations = stageNames(desk.config.frontEndDepth)
  const gap = Math.max(20, Math.min(46, Math.floor(290 / (stations.length - 1))))
  const columns = layOutColumns(rows)
  const place = new Map(columns.map((c, i) => [c.cycle, i]))
  const x = (cycle: number) => (place.get(cycle) ?? 0) * STEP + STEP / 2 + 6
  const y = (stage: string) => HEAD + stations.indexOf(stage) * gap
  const width = columns.length * STEP + 24
  const height = HEAD + (stations.length - 1) * gap + 20
  const target = selected && place.has(selected.cycle) ? x(selected.cycle) : null
  useEffect(() => {
    const element = box.current
    if (element && target !== null) element.scrollLeft = target - element.clientWidth * 0.4
  }, [target])
  const keys = (event: KeyboardEvent) => {
    const by = { ArrowDown: 1, ArrowUp: -1 }[event.key]
    if (!by) return
    event.preventDefault()
    desk.move(by)
  }
  const strong = (r: DiagramRow) => group.includes(r) || r === culprit
  const train = (r: DiagramRow) => {
    const points = r.cells.map((stage, i) => ({ x: x(r.start + i), y: y(stage), cause: r.lost[i] ?? null, cycle: r.start + i, shown: place.has(r.start + i) })).filter((p) => p.shown)
    const first = points[0]
    if (!first) return null
    return (
      <g key={r.seq} className="train" data-end={r.end} data-strong={strong(r) || undefined} onClick={() => { desk.select(r) }}>
        <title>{desk.nameOf(r)}</title>
        <polyline className="hit" points={points.map((p) => `${p.x},${p.y}`).join(' ')} />
        <polyline className="track" points={points.map((p) => `${p.x},${p.y}`).join(' ')} />
        {points.slice(1).map((p, i) => (p.cause && p.y === points[i]?.y ? <line key={i} className="held" x1={(points[i] as { x: number }).x} y1={p.y} x2={p.x} y2={p.y} style={{ stroke: causeColor(p.cause) }} /> : null))}
        {points.map((p, i) => p.cause ? (
          <g key={i} onClick={(e) => { e.stopPropagation(); desk.select(r, p.cycle) }}>
            <circle cx={p.x} cy={p.y} r={10} style={{ fill: causeColor(p.cause) }} className={selected?.seq === r.seq && selected.cycle === p.cycle ? 'on' : undefined} />
            <text x={p.x} y={p.y + 4.5} style={{ fill: `var(--on-cause-${p.cause})` }}>{infoOf(p.cause).mark}</text>
          </g>
        ) : <circle key={i} className={i === points.length - 1 && r.end === 'done' ? 'terminus' : 'stop'} cx={p.x} cy={p.y} r={i === points.length - 1 && r.end === 'done' ? 6 : 3.5} />)}
        <text className="name" x={first.x} y={HEAD - 12}>{r.text.startsWith('.word') ? 'data' : desk.nameOf(r).split(' ')[0]?.slice(0, 5)}</text>
      </g>
    )
  }
  return (
    <div className="design design-b">
      <Top screen="Pipeline" />
      <main>
        <Transport desk={desk} />
        <Machine desk={desk} />
        <div className="board">
          <div className="stations" style={{ height }} aria-hidden="true">
            {stations.map((s) => <span key={s} style={{ top: y(s) }}><b>{s}</b> <small>{NAMES[s] ?? 'Extra fetch'}</small></span>)}
          </div>
          <div className="graph" ref={box} tabIndex={0} role="group" onKeyDown={keys}
            aria-label="Pipeline graph: one line per instruction, going down through the stages as cycles pass from left to right. Up and Down choose an instruction and explain it below.">
            <svg width={width} height={height}>
              {columns.map((c, i) => <g key={c.cycle}><line className="tick" x1={i * STEP + STEP / 2 + 6} x2={i * STEP + STEP / 2 + 6} y1={HEAD - 6} y2={height - 12} />{(c.cycle % 2 === 0 || c.span > 1) && <text className="cycle" x={i * STEP + STEP / 2 + 6} y={14}>{c.span > 1 ? `+${c.span}` : c.cycle}</text>}</g>)}
              {stations.map((s) => <line key={s} className="rail" x1={0} x2={width} y1={y(s)} y2={y(s)} />)}
              {rows.filter((r) => !strong(r)).map(train)}
              {rows.filter(strong).map(train)}
            </svg>
          </div>
        </div>
        <div className="plate">{desk.cause && <Mark cause={desk.cause} />}<Explanation desk={desk} /></div>
        <div className="below">
          <Code desk={desk} />
          <div><Cycles desk={desk} /><h2>Reasons for lost cycles</h2><Legend /></div>
          {desk.view && <Registers view={desk.view} />}
        </div>
      </main>
    </div>
  )
}
