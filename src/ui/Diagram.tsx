import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react'
import { infoOf } from './causes.ts'
import { layOutColumns, type Column } from './columns.ts'
import type { Selection } from '../worker/protocol.ts'
import type { DiagramRow } from '../worker/session.ts'

const ROW = 22
const HEADER = 24
const WIDE_CELL = 26

interface Props {
  rows: DiagramRow[]
  firstSeq: number
  lastSeq: number
  /** Cycle the pipeline is about to work on. */
  now: number
  selected: Selection | null
  hovered: number | null
  /** Changes with the color theme, so the canvas is drawn again. */
  theme: string
  onSelect: (selection: Selection) => void
  onHover: (row: DiagramRow | null) => void
  onWindow: (first: number | null, count: number) => void
}

/** The cell a reader most likely wants explained: a lost cycle if the row has one. */
export function tellingCycle(row: DiagramRow): number {
  const lost = row.lost.findLastIndex((cause) => cause !== null)
  return row.start + (lost >= 0 ? lost : Math.min(2, row.cells.length - 1))
}

/** Instructions down, cycles across. Only the visible rows are asked for and drawn. */
export function Diagram(props: Props) {
  const { rows, firstSeq, lastSeq, now, selected, hovered, theme, onSelect, onHover, onWindow } = props
  const scroller = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  /** Following the newest instruction, until the reader scrolls away. */
  const follow = useRef(true)
  const count = Math.max(1, Math.floor((size.height - HEADER) / ROW))
  const total = lastSeq - firstSeq + 1
  const columns = useMemo(() => layOutColumns(rows), [rows])
  const narrow = size.width < 520
  const textWidth = narrow ? 156 : 216
  const cell = narrow ? 20 : WIDE_CELL

  useEffect(() => {
    const element = scroller.current
    if (!element) return
    const observer = new ResizeObserver(() => { setSize({ width: element.clientWidth, height: element.clientHeight }) })
    observer.observe(element)
    return () => { observer.disconnect() }
  }, [])

  const report = useCallback(() => {
    const element = scroller.current
    if (!element || !size.height) return
    onWindow(follow.current ? null : firstSeq + Math.round(element.scrollTop / ROW), count)
  }, [count, firstSeq, onWindow, size.height])
  useEffect(report, [report])

  // Keep the newest instruction in view while following.
  useLayoutEffect(() => {
    const element = scroller.current
    if (element && follow.current) element.scrollTop = element.scrollHeight
  }, [total, size.height])

  // Bring a selection from elsewhere into view.
  const selectedSeq = selected?.seq
  useEffect(() => {
    const element = scroller.current
    if (!element || selectedSeq === undefined) return
    const top = (selectedSeq - firstSeq) * ROW
    if (top >= element.scrollTop && top <= element.scrollTop + (count - 2) * ROW) return
    follow.current = false
    element.scrollTop = Math.max(0, top - 4 * ROW)
  }, [selectedSeq, firstSeq, count])

  useEffect(() => {
    const element = canvas.current
    const context = element?.getContext('2d')
    if (!element || !context || !size.width) return
    const ratio = window.devicePixelRatio || 1
    element.width = size.width * ratio
    element.height = size.height * ratio
    context.scale(ratio, ratio)
    draw(context, { rows, columns, size, textWidth, cell, now, selected, hovered })
  }, [rows, columns, size, textWidth, cell, now, selected, hovered, theme])

  const rowAt = (event: MouseEvent) => {
    const box = canvas.current?.getBoundingClientRect()
    return box ? rows[Math.floor((event.clientY - box.top - HEADER) / ROW)] : undefined
  }
  const click = (event: MouseEvent) => {
    const row = rowAt(event)
    const box = canvas.current?.getBoundingClientRect()
    if (!row || !box) return
    const column = columns[Math.floor((event.clientX - box.left - textWidth) / cell)]
    const inside = column && column.cycle >= row.start && column.cycle < row.start + row.cells.length
    onSelect({ seq: row.seq, cycle: inside ? column.cycle : tellingCycle(row) })
  }
  const move = (event: KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1, PageDown: count, PageUp: -count }[event.key]
    if (step === undefined || !rows.length) return
    event.preventDefault()
    const at = rows.findIndex((r) => r.seq === selected?.seq)
    const next = at < 0 ? rows[0] : rows[at + step]
    if (next) onSelect({ seq: next.seq, cycle: tellingCycle(next) })
    else scroller.current?.scrollBy({ top: step * ROW })
  }

  return (
    <div
      ref={scroller}
      className="diagram-scroll"
      tabIndex={0}
      role="group"
      aria-label="Pipeline diagram: one row per instruction, one column per cycle. Up and Down choose an instruction and explain it below."
      onKeyDown={move}
      onScroll={(event) => {
        const { scrollTop, scrollHeight, clientHeight } = event.currentTarget
        follow.current = scrollTop + clientHeight >= scrollHeight - ROW
        report()
      }}
    >
      <canvas
        ref={canvas}
        style={{ width: size.width, height: size.height }}
        onClick={click}
        onMouseMove={(event) => { onHover(rowAt(event) ?? null) }}
        onMouseLeave={() => { onHover(null) }}
      />
      <div style={{ height: Math.max(0, total * ROW + HEADER - size.height) }} />
    </div>
  )
}

interface Picture {
  rows: DiagramRow[]
  columns: Column[]
  size: { width: number; height: number }
  textWidth: number
  cell: number
  now: number
  selected: Selection | null
  hovered: number | null
}

function draw(c: CanvasRenderingContext2D, { rows, columns, size, textWidth, cell: CELL, now, selected, hovered }: Picture): void {
  const style = getComputedStyle(document.documentElement)
  const token = (name: string) => style.getPropertyValue(name).trim()
  const [surface, ink, ink2, line, tint] = ['--surface', '--ink', '--ink-2', '--line', '--tint'].map(token) as [string, string, string, string, string]
  const mono = token('--mono')
  const x = (i: number) => textWidth + i * CELL
  const y = (i: number) => HEADER + i * ROW
  const shown = Math.ceil((size.width - textWidth) / CELL)
  c.fillStyle = surface
  c.fillRect(0, 0, size.width, size.height)
  c.textBaseline = 'middle'

  c.font = `11px ${mono}`
  c.textAlign = 'center'
  columns.slice(0, shown).forEach(({ cycle, span }, i) => {
    c.fillStyle = line
    c.fillRect(x(i), HEADER - 4, 1, size.height)
    if (cycle === now && span === 1) {
      c.fillStyle = tint
      c.fillRect(x(i) + 1, HEADER, CELL - 1, size.height)
    }
    c.fillStyle = cycle === now ? ink : ink2
    // Numbers wider than a column are shown on every second or fourth one.
    const every = cycle >= 10_000 ? 4 : cycle >= 100 ? 2 : 1
    if (span > 1) c.fillText(`+${span}`, x(i) + CELL / 2, HEADER / 2)
    else if (cycle % every === 0 || cycle === now) c.fillText(String(cycle), x(i) + CELL / 2, HEADER / 2)
  })

  const index = new Map(columns.map((column, i) => [column.cycle, i]))
  const place = (cycle: number) => {
    const exact = index.get(cycle)
    return exact ?? columns.findIndex((k) => cycle >= k.cycle && cycle < k.cycle + k.span)
  }
  const producers = new Set(rows.find((r) => r.seq === (hovered ?? selected?.seq))?.forwards.map((f) => f.seq))

  rows.forEach((row, r) => {
    const top = y(r)
    const active = row.seq === selected?.seq || row.seq === hovered
    if (active || producers.has(row.seq)) {
      c.fillStyle = tint
      c.fillRect(0, top, size.width, ROW)
    }
    c.textAlign = 'left'
    c.font = `${active ? '600 ' : ''}${CELL < WIDE_CELL ? 10 : 12}px ${mono}`
    c.fillStyle = row.end === 'squashed' ? ink2 : ink
    c.save()
    c.beginPath()
    c.rect(0, top, textWidth - 8, ROW)
    c.clip()
    c.fillText(row.text, 8, top + ROW / 2)
    if (row.end === 'squashed') c.fillRect(8, top + ROW / 2, c.measureText(row.text).width, 1)
    c.restore()

    c.textAlign = 'center'
    c.font = `600 ${CELL < WIDE_CELL ? 8 : 10}px ${mono}`
    row.cells.forEach((stage, i) => {
      const column = index.get(row.start + i)
      if (column === undefined || column >= shown) return
      const cause = row.lost[i]
      const folded = (columns[column] as Column).span > 1
      c.fillStyle = cause ? token(`--cause-${cause}`) : token(`--stage-${stage.startsWith('F') ? 'F' : stage}`)
      const [left, height] = [x(column) + 1, ROW - 4]
      c.beginPath()
      c.roundRect(left, top + 2, CELL - 2, height, 2)
      c.fill()
      c.fillStyle = cause ? token(`--on-cause-${cause}`) : token(stage === 'MEM' || stage === 'WB' ? `--on-stage-${stage}` : '--on-stage')
      const label = cause ? infoOf(cause).mark : stage
      c.fillText(folded ? '···' : label, x(column) + CELL / 2, top + ROW / 2 + 0.5)
      if (selected?.seq === row.seq && place(selected.cycle) === column) {
        c.strokeStyle = ink
        c.lineWidth = 2
        c.strokeRect(left, top + 2, CELL - 2, height)
      }
    })
  })

  // Forwarding: a line from the stage that held the value to the start of EX.
  const target = rows.find((r) => r.seq === (hovered ?? selected?.seq))
  if (!target) return
  const execute = target.cells.indexOf('EX')
  const to = place(target.start + execute)
  if (execute < 0 || to < 0) return
  const targetRow = rows.indexOf(target)
  c.strokeStyle = ink
  c.fillStyle = ink
  c.lineWidth = 1.5
  for (const { seq } of target.forwards) {
    const from = rows.findIndex((r) => r.seq === seq)
    if (from < 0) continue
    const [centre, end] = [x(to) + CELL / 2, y(targetRow) + 2]
    c.beginPath()
    c.moveTo(centre, y(from) + ROW - 3)
    c.lineTo(centre, end)
    c.stroke()
    c.beginPath()
    c.moveTo(centre - 4, end - 5)
    c.lineTo(centre + 4, end - 5)
    c.lineTo(centre, end + 1)
    c.fill()
  }
}
