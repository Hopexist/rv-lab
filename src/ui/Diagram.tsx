import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import type { Selection } from '../worker/protocol.ts'
import type { DiagramRow } from '../worker/session.ts'
import { infoOf } from './causes.ts'
import { layOutColumns, type Column } from './columns.ts'
import type { Listing } from './listing.ts'
import { explained, rowAt, tellingCycle, topOf, type Spacing } from './rows.ts'

/** Rows asked for beyond each edge, so that scrolling by less than that shows no gap. */
const SPARE = 2

interface Props {
  rows: DiagramRow[]
  listing: Listing | null
  firstSeq: number
  lastSeq: number
  /** Cycle the pipeline is about to work on. */
  now: number
  selected: Selection | null
  hovered: number | null
  /** Changes with the color theme, so the canvas is drawn again. */
  theme: string
  /** Changes when the program starts over. */
  run: number
  onSelect: (selection: Selection) => void
  onHover: (row: DiagramRow | null) => void
  onWindow: (first: number | null, count: number) => void
  /** The explanation, written in under the rows it is about. */
  children: ReactNode
}

/** The measurements of the diagram, which tokens.css sets for each width of window. */
function measure(element: HTMLElement) {
  const style = getComputedStyle(element)
  const px = (name: string) => Number.parseFloat(style.getPropertyValue(`--diagram-${name}`))
  return {
    row: px('row'), head: px('head'), gutter: px('gutter'), name: px('name'), comment: px('comment'), cell: px('cell'),
    text: { cell: px('cell-text'), code: px('code-text'), comment: px('comment-text'), number: px('number-text') },
  }
}
type Measures = ReturnType<typeof measure>
/** Stands in until the page is there to be measured. */
const UNMEASURED: Measures = { row: 1, head: 0, gutter: 0, name: 0, comment: 0, cell: 1, text: { cell: 0, code: 0, comment: 0, number: 0 } }

/** The program listing with its timing: instructions down, cycles across. Only the visible rows are asked for and drawn. */
export function Diagram(props: Props) {
  const { rows, listing, firstSeq, lastSeq, now, selected, hovered, theme, run, onSelect, onHover, onWindow, children } = props
  const scroller = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const noteBox = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 0, height: 0, measures: UNMEASURED })
  const [note, setNote] = useState(0)
  const [scroll, setScroll] = useState({ top: 0, left: 0 })
  const [fonts, setFonts] = useState(0)
  /** Following the newest instruction, until the reader scrolls away. */
  const follow = useRef(true)
  const { measures } = size
  const { row: ROW, head: HEADER, name: nameWidth, comment: commentWidth, cell } = measures
  const textWidth = nameWidth + commentWidth
  const total = lastSeq - firstSeq + 1
  const capacity = Math.max(1, Math.ceil((size.height - HEADER) / ROW))

  // The rows the explanation is about. They are remembered, because they can scroll out of the rows at hand.
  const key = selected ? `${run}:${selected.seq}:${selected.cycle}` : ''
  const { group, culprit } = useMemo(() => explained(rows, selected), [rows, selected])
  const [about, setAbout] = useState({ key: '', first: 0, last: -1 })
  const [first, last] = [(culprit ?? group[0])?.seq, group.at(-1)?.seq]
  if (first !== undefined && last !== undefined && (about.key !== key || first < about.first || last > about.last)) {
    const known = about.key === key ? about : { first, last }
    setAbout({ key, first: Math.min(first, known.first), last: Math.max(last, known.last) })
  }
  // Going back in time can leave the chosen instruction behind.
  const exists = selected !== null && selected.seq <= lastSeq
  const placed = exists && about.key === key
  const lastAbout = Math.min(about.last, lastSeq)
  const spacing: Spacing = { row: ROW, after: placed ? lastAbout - firstSeq : -1, note }
  const topOfSeq = (seq: number) => HEADER + topOf(seq - firstSeq, spacing) - scroll.top

  // Rows on screen. If the ones asked for are still on their way, the old ones stand in for them.
  const onScreen = rows.filter((r) => topOfSeq(r.seq) > HEADER - ROW && topOfSeq(r.seq) < size.height)
  const shift = onScreen.length || !rows[0] ? 0 : HEADER - topOfSeq(rows[0].seq)
  const visible = onScreen.length ? onScreen : rows.slice(0, capacity)
  const [from, to] = [visible[0]?.seq, visible.at(-1)?.seq]
  const columns = useMemo(
    () => (from === undefined || to === undefined ? [] : layOutColumns(rows.filter((r) => r.seq >= from && r.seq <= to))),
    [rows, from, to],
  )
  const width = Math.max(size.width, textWidth + columns.length * cell)
  const noteTop = placed ? topOfSeq(lastAbout) + ROW + shift : size.height - note
  const column = columns.findIndex((c) => selected && selected.cycle >= c.cycle && selected.cycle < c.cycle + c.span)
  const pointer = textWidth + column * cell + cell / 2 - scroll.left

  useEffect(() => {
    const [element, box] = [scroller.current, noteBox.current]
    if (!element || !box) return
    const observer = new ResizeObserver(() => {
      setSize({ width: element.clientWidth, height: element.clientHeight, measures: measure(element) })
      setNote(box.offsetHeight)
    })
    observer.observe(element)
    observer.observe(box)
    // A canvas does not redraw by itself when its fonts arrive.
    const arrived = () => { setFonts((n) => n + 1) }
    document.fonts.addEventListener('loadingdone', arrived)
    return () => {
      observer.disconnect()
      document.fonts.removeEventListener('loadingdone', arrived)
    }
  }, [])

  const firstShown = firstSeq + Math.max(0, rowAt(scroll.top, spacing) - SPARE)
  const report = useCallback(() => {
    if (size.height) onWindow(follow.current ? null : firstShown, capacity + 2 * SPARE)
  }, [capacity, firstShown, onWindow, size.height])
  useEffect(report, [report])

  useEffect(() => { follow.current = true }, [run])
  // Keep the newest instruction in view while following.
  useLayoutEffect(() => {
    const element = scroller.current
    if (!element || !follow.current || selected) return
    element.scrollTop = element.scrollHeight
    element.scrollLeft = element.scrollWidth
  }, [total, size.height, width, selected])

  // Bring a selection from elsewhere near, so that its rows are asked for.
  const selectedSeq = selected?.seq
  const near = selectedSeq !== undefined && rows.some((r) => r.seq === selectedSeq)
  useEffect(() => {
    const element = scroller.current
    if (!element || selectedSeq === undefined || near || about.key === key) return
    follow.current = false
    element.scrollTop = Math.max(0, (selectedSeq - firstSeq - 8) * ROW)
  }, [selectedSeq, firstSeq, near, about.key, key, ROW])

  // Then settle: the chosen row stays where it was, unless that would hide part of its explanation.
  const settled = useRef('')
  const before = useRef<{ spacing: Spacing; top: number }>(null)
  const { after } = spacing
  useLayoutEffect(() => {
    const element = scroller.current
    if (!element || !placed || !note || !size.height || selectedSeq === undefined || settled.current === key) return
    settled.current = key
    follow.current = false
    // The height in `note` can be from before the sheet had its width, when every word had a line of its own.
    const now: Spacing = { row: ROW, after, note: noteBox.current?.offsetHeight ?? note }
    const index = selectedSeq - firstSeq
    const was = before.current && topOf(index, before.current.spacing) - before.current.top
    const room = size.height - HEADER
    const end = topOf(after, now) + ROW + now.note
    let top = was !== null && was >= 0 && was < room ? topOf(index, now) - was : (about.first - firstSeq - (commentWidth ? 8 : 5)) * ROW
    top = Math.min(top, (about.first - firstSeq) * ROW)
    // A phone has no room for much else.
    if (cell < 27) top = (about.first - firstSeq - 2) * ROW
    element.scrollTop = Math.max(0, top, end - room)
  }, [key, placed, note, size, after, selectedSeq, firstSeq, about.first, commentWidth, cell, ROW, HEADER])
  // Sideways too. The columns depend on the rows in view, so the chosen one can move after the first try.
  const chosenX = textWidth + column * cell
  useLayoutEffect(() => {
    const element = scroller.current
    if (!element || column < 0) return
    const x = chosenX - element.scrollLeft
    if (x < textWidth + Math.min(3 * cell, element.scrollLeft) || x > size.width - cell) element.scrollLeft = Math.round((chosenX - textWidth - (size.width - textWidth) * 0.7) / cell) * cell
  }, [key, column, chosenX, textWidth, size.width, cell])
  useEffect(() => { before.current = { spacing: { row: ROW, after, note }, top: scroll.top } }, [after, note, scroll.top, ROW])

  useEffect(() => {
    const element = canvas.current
    const context = element?.getContext('2d')
    if (!element || !context || !size.width) return
    const ratio = window.devicePixelRatio || 1
    const [w, h] = [Math.round(size.width * ratio), Math.round(size.height * ratio)]
    if (element.width !== w || element.height !== h) [element.width, element.height] = [w, h]
    context.setTransform(ratio, 0, 0, ratio, 0, 0)
    draw(context, {
      rows: visible, columns, size, now, selected, hovered, listing, left: scroll.left,
      top: (seq) => topOfSeq(seq) + shift, marked: new Set(group.map((r) => r.seq)), culprit: culprit?.seq, paint: paints(`${theme}${fonts}`),
    })
  })

  const at = (event: MouseEvent) => {
    const box = canvas.current?.getBoundingClientRect()
    if (!box) return undefined
    const [x, y] = [event.clientX - box.left, event.clientY - box.top]
    const row = y < HEADER ? undefined : visible.find((r) => y >= topOfSeq(r.seq) + shift && y < topOfSeq(r.seq) + shift + ROW)
    return { row, column: x < textWidth ? undefined : columns[Math.floor((x + scroll.left - textWidth) / cell)] }
  }
  const click = (event: MouseEvent) => {
    const { row, column } = at(event) ?? {}
    if (!row) return
    const inside = column && column.cycle >= row.start && column.cycle < row.start + row.cells.length
    onSelect({ seq: row.seq, cycle: inside ? column.cycle : tellingCycle(row) })
  }
  const move = (event: KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1, PageDown: capacity, PageUp: -capacity }[event.key]
    if (step === undefined || !rows.length) return
    event.preventDefault()
    const index = rows.findIndex((r) => r.seq === selected?.seq)
    const next = index < 0 ? visible[0] : rows[Math.max(0, Math.min(rows.length - 1, index + step))]
    if (next && next.seq !== selected?.seq) onSelect({ seq: next.seq, cycle: tellingCycle(next) })
    else scroller.current?.scrollBy({ top: step * ROW })
  }

  return (
    <div
      ref={scroller}
      className="sheet"
      tabIndex={0}
      role="group"
      aria-label="Pipeline diagram: one row per instruction, one column per cycle. Up and Down choose an instruction and explain it."
      onKeyDown={move}
      onScroll={(event) => {
        const { scrollTop, scrollLeft, scrollHeight, clientHeight } = event.currentTarget
        follow.current = !selected && scrollTop + clientHeight >= scrollHeight - ROW
        setScroll({ top: scrollTop, left: scrollLeft })
      }}
    >
      <div style={{ width, height: Math.max(size.height, HEADER + total * ROW + note) }}>
        <div className="sheet-view" style={{ width: size.width || undefined, height: size.height || undefined }}>
          <canvas
            ref={canvas}
            style={{ width: size.width, height: size.height }}
            onClick={click}
            onMouseMove={(event) => { onHover(at(event)?.row ?? null) }}
            onMouseLeave={() => { onHover(null) }}
          />
          <p className="intro" style={{ width: textWidth }} title={listing?.intro}><span>{listing?.intro}</span></p>
          <div ref={noteBox} className="note" data-placed={placed || undefined}
            style={{ transform: `translateY(${noteTop}px)`, visibility: exists && !placed ? 'hidden' : undefined }}>
            {placed && column >= 0 && pointer > textWidth && <i className="pointer" style={{ left: pointer }} />}
            {children}
          </div>
        </div>
      </div>
    </div>
  )
}

/** Colors and fonts of the page, read again only when the theme or the fonts change. */
let painted: { key: string; get: (name: string) => string } | undefined
function paints(key: string): (name: string) => string {
  if (painted?.key !== key) {
    const style = getComputedStyle(document.documentElement)
    const known = new Map<string, string>()
    painted = {
      key,
      get: (name) => {
        const value = known.get(name) ?? style.getPropertyValue(name).trim()
        known.set(name, value)
        return value
      },
    }
    shortened.clear()
  }
  return painted.get
}

/** Text cut to a width with an ellipsis. Measuring is slow, so results are kept. */
const shortened = new Map<string, string>()
function shorten(c: CanvasRenderingContext2D, text: string, width: number): string {
  const key = `${width}|${c.font}|${text}`
  let short = shortened.get(key)
  if (short === undefined) {
    short = text
    while (short && c.measureText(short === text ? text : `${short}…`).width > width) short = short.slice(0, -1).trimEnd()
    if (short !== text) short += '…'
    shortened.set(key, short)
  }
  return short
}

interface Picture {
  rows: DiagramRow[]
  columns: Column[]
  size: { width: number; height: number; measures: Measures }
  now: number
  selected: Selection | null
  hovered: number | null
  listing: Listing | null
  left: number
  top: (seq: number) => number
  marked: Set<number>
  culprit: number | undefined
  paint: (name: string) => string
}

function draw(c: CanvasRenderingContext2D, picture: Picture): void {
  const { rows, columns, size, now, selected, hovered, listing, left, top, marked, culprit, paint } = picture
  const { row: ROW, head: HEADER, gutter, name: nameWidth, comment: commentWidth, cell, text: sizes } = size.measures
  const [ink, ink2, tint, mono, serif] = [paint('--ink'), paint('--ink-2'), paint('--tint'), paint('--mono'), paint('--serif')]
  const textWidth = nameWidth + commentWidth
  const x = (i: number) => textWidth + i * cell - left
  const index = new Map(columns.map((column, i) => [column.cycle, i]))
  const focus = rows.find((r) => r.seq === (hovered ?? selected?.seq))
  const producers = new Set(focus?.forwards.map((f) => f.seq))
  c.fillStyle = paint('--surface')
  c.fillRect(0, 0, size.width, size.height)
  c.textBaseline = 'middle'

  const tinted = (r: DiagramRow) => marked.has(r.seq) || r.seq === culprit || r.seq === selected?.seq || r.seq === hovered || producers.has(r.seq)
  c.save()
  c.beginPath()
  c.rect(0, HEADER, size.width, size.height)
  c.clip()
  c.fillStyle = tint
  for (const row of rows) if (tinted(row)) c.fillRect(0, top(row.seq), size.width, ROW)

  // Cells scroll sideways under the text.
  c.beginPath()
  c.rect(textWidth, 0, size.width - textWidth, size.height)
  c.clip()
  const current = index.get(now)
  if (current !== undefined && columns[current]?.span === 1) c.fillRect(x(current), HEADER, cell, size.height)
  c.textAlign = 'center'
  c.font = `600 ${sizes.cell}px ${mono}`
  for (const row of rows) {
    const y = top(row.seq)
    row.cells.forEach((stage, i) => {
      const column = index.get(row.start + i)
      if (column === undefined || x(column) > size.width) return
      const cause = row.lost[i]
      const folded = (columns[column] as Column).span > 1
      c.fillStyle = paint(cause ? `--cause-${cause}` : `--stage-${stage.startsWith('F') ? 'F' : stage}`)
      c.fillRect(x(column) + 1, y + 2, cell - 2, ROW - 4)
      c.fillStyle = paint(cause ? `--on-cause-${cause}` : stage === 'MEM' || stage === 'WB' ? `--on-stage-${stage}` : '--on-stage')
      c.fillText(folded ? '···' : cause ? infoOf(cause).mark : stage, x(column) + cell / 2, y + ROW / 2 + 0.5)
      const chosen = selected?.seq === row.seq && selected.cycle >= row.start + i && selected.cycle < row.start + i + (columns[column] as Column).span
      if (chosen) {
        c.strokeStyle = ink
        c.lineWidth = 2
        c.strokeRect(x(column) + 1, y + 2, cell - 2, ROW - 4)
      }
    })
  }

  // Forwarding: a line from the instruction that held the value to the start of EX.
  const execute = focus?.cells.indexOf('EX') ?? -1
  const target = focus && execute >= 0 ? index.get(focus.start + execute) : undefined
  if (focus && target !== undefined) {
    c.strokeStyle = c.fillStyle = ink
    c.lineWidth = 1.5
    for (const { seq } of focus.forwards) {
      if (!rows.some((r) => r.seq === seq)) continue
      const [centre, end] = [x(target) + cell / 2, top(focus.seq) + 2]
      c.beginPath()
      c.moveTo(centre, top(seq) + ROW - 3)
      c.lineTo(centre, end)
      c.stroke()
      c.beginPath()
      c.moveTo(centre - 4, end - 5)
      c.lineTo(centre + 4, end - 5)
      c.lineTo(centre, end + 1)
      c.fill()
    }
  }
  c.restore()

  c.save()
  c.beginPath()
  c.rect(0, HEADER, textWidth - 6, size.height)
  c.clip()
  c.textAlign = 'left'
  /** A comment is written once, not again on every trip round a loop. */
  const commented = new Set<number>()
  for (const row of rows) {
    const middle = top(row.seq) + ROW / 2 + 0.5
    const line = listing?.lineAt(row.pc)
    const name = listing?.nameAt(row.pc, row.text) ?? row.text
    const gone = row.end === 'squashed'
    c.fillStyle = ink2
    c.font = `${sizes.number}px ${mono}`
    if (line) c.fillText(String(line.number), 4, middle)
    c.fillStyle = gone ? ink2 : ink
    c.font = `${row.seq === culprit || row.seq === selected?.seq || row.seq === hovered ? '700' : '400'} ${sizes.code}px ${mono}`
    const text = shorten(c, name, nameWidth - gutter - 8)
    c.fillText(text, gutter, middle)
    if (gone) c.fillRect(gutter, middle, c.measureText(text).width, 1)
    if (!commentWidth || !line?.comment || (commented.has(line.number) && !tinted(row))) continue
    commented.add(line.number)
    c.fillStyle = ink2
    c.font = `italic ${sizes.comment}px ${serif}`
    c.fillText(shorten(c, line.comment, commentWidth - 16), nameWidth, middle)
  }
  c.restore()

  c.fillStyle = paint('--line-strong')
  c.fillRect(0, HEADER - 1, size.width, 1)
  c.beginPath()
  c.rect(textWidth, 0, size.width - textWidth, HEADER)
  c.save()
  c.clip()
  c.textAlign = 'center'
  c.font = `${sizes.number}px ${mono}`
  columns.forEach(({ cycle, span }, i) => {
    c.fillStyle = cycle === now ? ink : ink2
    // Numbers wider than a column are shown on every second or fourth one.
    const every = cycle >= 10_000 ? 4 : cycle >= 1000 || (cell < 27 && cycle >= 100) ? 2 : 1
    if (span > 1) c.fillText(`+${span}`, x(i) + cell / 2, HEADER / 2)
    else if (cycle % every === 0 || cycle === now) c.fillText(String(cycle), x(i) + cell / 2, HEADER / 2)
  })
  c.restore()
}
