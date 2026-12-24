import { useEffect, useRef, useState, type MouseEvent } from 'react'

interface Props {
  /** One CSS color per cell. */
  colors: string[]
  /** Cells that belong together stay in one column of this height. */
  group: number
  cell: number
  selected?: number | undefined
  label: string
  theme: string
  onSelect?: (index: number) => void
}

/** Many small cells on a canvas, in columns of `group`, wrapping to the width available. */
export function Grid({ colors, group, cell, selected, label, theme, onSelect }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [width, setWidth] = useState(0)
  const band = group * cell + 6
  const perBand = Math.max(1, Math.floor(width / cell))
  const bands = Math.ceil(colors.length / group / perBand)
  const height = bands * band

  useEffect(() => {
    const element = box.current
    if (!element) return
    const observer = new ResizeObserver(() => { setWidth(element.clientWidth) })
    observer.observe(element)
    return () => { observer.disconnect() }
  }, [])

  useEffect(() => {
    const element = canvas.current
    const context = element?.getContext('2d')
    if (!element || !context || !width) return
    const ratio = window.devicePixelRatio || 1
    element.width = width * ratio
    element.height = height * ratio
    context.scale(ratio, ratio)
    const place = (i: number) => {
      const column = Math.floor(i / group)
      return [(column % perBand) * cell, Math.floor(column / perBand) * band + (i % group) * cell] as const
    }
    colors.forEach((color, i) => {
      const [x, y] = place(i)
      context.fillStyle = color
      context.fillRect(x, y, cell - 1, cell - 1)
    })
    if (selected === undefined) return
    const [x, y] = place(selected)
    context.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--ink')
    context.lineWidth = 2
    context.strokeRect(x, y, cell - 1, cell - 1)
  }, [colors, group, cell, selected, width, height, band, perBand, theme])

  const click = (event: MouseEvent<HTMLCanvasElement>) => {
    const { left, top } = event.currentTarget.getBoundingClientRect()
    const [x, y] = [event.clientX - left, event.clientY - top]
    const index = (Math.floor(y / band) * perBand + Math.floor(x / cell)) * group + Math.floor((y % band) / cell)
    if (index < colors.length && y % band < group * cell) onSelect?.(index)
  }
  return (
    <div ref={box} className="grid">
      <canvas ref={canvas} role="img" aria-label={label} style={{ width, height, cursor: onSelect ? 'pointer' : undefined }}
        onClick={onSelect ? click : undefined} />
    </div>
  )
}

/** Resolves CSS custom properties, which a canvas cannot use directly. */
export function tokens<const T extends readonly string[]>(names: T): { [K in keyof T]: string } {
  const style = getComputedStyle(document.documentElement)
  return names.map((name) => style.getPropertyValue(name).trim()) as { [K in keyof T]: string }
}
