import type { KeyboardEvent } from 'react'
import type { DiagramRow } from '../../worker/session.ts'
import { causeColor, infoOf } from '../causes.ts'
import { layOutColumns } from '../columns.ts'
import { Registers } from '../Machine.tsx'
import { useDesk, useFollow } from './desk.ts'
import { Code, Cycles, Explanation, Legend, Machine, Top, Transport } from './parts.tsx'

/** Direction A: the program listing, the diagram and the explanation are one annotated sheet. */
export function Listing() {
  const desk = useDesk({ count: 21, lead: 9 })
  const { rows, group, culprit, selected } = desk
  const columns = layOutColumns(rows)
  const place = new Map(columns.map((c, i) => [c.cycle, i]))
  const last = group.at(-1)
  const intro = desk.lines.slice(0, desk.lines.findIndex((l) => l.code)).map((l) => l.comment)
  const box = useFollow(selected?.cycle ?? 0, group.length > 0)
  const keys = (event: KeyboardEvent) => {
    const by = { ArrowDown: 1, ArrowUp: -1, PageDown: 12, PageUp: -12 }[event.key]
    if (!by) return
    event.preventDefault()
    if (Math.abs(by) > 1) desk.page(by)
    else desk.move(by)
  }
  const seen = new Set<number>()
  const row = (r: DiagramRow) => {
    const line = desk.lineOf(r)
    const inGroup = group.includes(r)
    const comment = line && (!seen.has(line.number) || inGroup) ? line.comment : ''
    if (line) seen.add(line.number)
    return (
      <div key={r.seq} className="row" data-end={r.end} data-role={inGroup ? 'group' : r === culprit ? 'culprit' : undefined} onClick={() => { desk.select(r) }}>
        <span className="name"><span className="no">{line?.number}</span><code>{desk.nameOf(r)}</code></span>
        <em>{comment}</em>
        <span className="cells">
          {r.cells.map((stage, i) => {
            const column = place.get(r.start + i)
            if (column === undefined) return null
            const cause = r.lost[i]
            const folded = (columns[column]?.span ?? 1) > 1
            return (
              <i key={i} data-stage={stage.startsWith('F') ? 'F' : stage} data-on={selected?.seq === r.seq && selected.cycle === r.start + i ? '' : undefined}
                style={{ gridColumn: column + 1, ...(cause ? { background: causeColor(cause), color: `var(--on-cause-${cause})` } : {}) }}
                onClick={(e) => { e.stopPropagation(); desk.select(r, r.start + i) }}>
                {folded ? '···' : cause ? infoOf(cause).mark : stage}
              </i>
            )
          })}
        </span>
      </div>
    )
  }
  const at = selected ? place.get(selected.cycle) ?? 0 : 0
  const note = (
    <div className="note" data-loose={last ? undefined : ''} style={{ '--at': at } as React.CSSProperties}>
      <Explanation desk={desk} />
    </div>
  )
  return (
    <div className="design design-a">
      <Top screen="Pipeline" />
      <main>
        <Transport desk={desk} />
        <Machine desk={desk} />
        <div className="sheet" ref={box} tabIndex={0} role="group" aria-label="Annotated listing: one row per instruction, one column per cycle. Up and Down choose a row." onKeyDown={keys}>
          <div className="wide">
            <div className="row head">
              <p>{intro[0]}</p>
              <span className="cells" aria-hidden="true">{columns.map((c, i) => <b key={c.cycle} style={{ gridColumn: i + 1 }}>{c.span > 1 ? `+${c.span}` : c.cycle % (c.cycle > 99 ? 2 : 1) ? '' : c.cycle}</b>)}</span>
            </div>
            {!last && note}
            {rows.map((r) => (
              <div key={r.seq} className="entry">
                {row(r)}
                {r === last && note}
              </div>
            ))}
          </div>
        </div>
        <Legend />
        <Cycles desk={desk} />
        <div className="below">
          <Code desk={desk} />
          {desk.view && <Registers view={desk.view} />}
        </div>
      </main>
    </div>
  )
}
