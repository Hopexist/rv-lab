import type { KeyboardEvent } from 'react'
import type { DiagramRow } from '../../worker/session.ts'
import { causeColor, infoOf } from '../causes.ts'
import { layOutColumns } from '../columns.ts'
import { Registers } from '../Machine.tsx'
import { useDesk, useFollow } from './desk.ts'
import { Code, Cycles, Explanation, Legend, Machine, Top, Transport } from './parts.tsx'

/** Direction C: the explanation is the headline. What it talks about is large, the rest is context. */
export function Sentence() {
  const desk = useDesk({ count: 18, lead: 7 })
  const { rows, group, culprit, selected } = desk
  const columns = layOutColumns(rows)
  const place = new Map(columns.map((c, i) => [c.cycle, i]))
  const box = useFollow(selected?.cycle ?? 0, group.length > 0)
  const keys = (event: KeyboardEvent) => {
    const by = { ArrowDown: 1, ArrowUp: -1, PageDown: 12, PageUp: -12 }[event.key]
    if (!by) return
    event.preventDefault()
    if (Math.abs(by) > 1) desk.page(by)
    else desk.move(by)
  }
  const row = (r: DiagramRow) => {
    const focus = group.includes(r) || r === culprit
    return (
      <div key={r.seq} className="row" data-focus={focus || undefined} data-end={r.end} title={focus ? undefined : desk.nameOf(r)} onClick={() => { desk.select(r) }}>
        <span className="name">{focus && <code>{desk.nameOf(r)}</code>}</span>
        <span className="cells">
          {r.cells.map((stage, i) => {
            const column = place.get(r.start + i)
            if (column === undefined) return null
            const cause = r.lost[i]
            return (
              <i key={i} data-stage={stage.startsWith('F') ? 'F' : stage} data-lost={cause ? '' : undefined}
                data-on={selected?.seq === r.seq && selected.cycle === r.start + i ? '' : undefined}
                style={{ gridColumn: column + 1, ...(cause ? { backgroundColor: causeColor(cause), color: `var(--on-cause-${cause})` } : {}) }}
                onClick={(e) => { e.stopPropagation(); desk.select(r, r.start + i) }}>
                {focus && (cause ? infoOf(cause).mark : stage)}
              </i>
            )
          })}
        </span>
      </div>
    )
  }
  return (
    <div className="design design-c">
      <Top screen="Pipeline" />
      <section className="band">
        <Explanation desk={desk} />
        <button type="button" onClick={desk.nextMispredict}>Next mispredict</button>
      </section>
      <main>
        <Transport desk={desk} />
        <Machine desk={desk} />
        <div className="split">
          <div>
            <div className="focus" ref={box} tabIndex={0} role="group" aria-label="Pipeline diagram around the chosen instruction. Up and Down choose another one and change the explanation above." onKeyDown={keys}>
              <div className="row axis" aria-hidden="true"><span className="name" /><span className="cells">{columns.map((c, i) => <b key={c.cycle} style={{ gridColumn: i + 1 }}>{c.span > 1 ? `+${c.span}` : c.cycle % 2 ? '' : c.cycle}</b>)}</span></div>
              {rows.map(row)}
            </div>
            <Legend />
          </div>
          <aside><Cycles desk={desk} /><Code desk={desk} /></aside>
        </div>
        {desk.view && <Registers view={desk.view} />}
      </main>
    </div>
  )
}
