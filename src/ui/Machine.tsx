import { useEffect, useRef, useState } from 'react'
import type { View } from '../worker/session.ts'
import { CAUSE_INFO, causeColor, infoOf } from './causes.ts'
import { count, hex, percent, REGISTER_NAMES } from './names.ts'

/** What every stage holds in the coming cycle. */
export function Stages({ view }: { view: View }) {
  return (
    <ol className="stages" aria-label="Pipeline stages">
      {view.stages.map((s) => (
        <li key={s.name} className={s.pc === null ? 'bubble' : undefined} data-stage={s.name.startsWith('F') ? 'F' : s.name}>
          <b>{s.name}</b>
          <span>{s.pc === null ? `empty: ${infoOf(s.cause).label.toLowerCase()}` : s.text}</span>
        </li>
      ))}
    </ol>
  )
}

export function CpiStack({ view }: { view: View }) {
  const { stack, cycle, retired } = view
  const present = CAUSE_INFO.filter(({ cause }) => stack[cause] > 0)
  return (
    <section className="cpi" aria-labelledby="cpi-title">
      <h2 id="cpi-title">Where cycles went</h2>
      <p className="cpi-total">
        <strong>{retired ? (cycle / retired).toFixed(2) : '–'}</strong> cycles per instruction
      </p>
      <div className="stack" aria-hidden="true">
        {present.map(({ cause }) => <i key={cause} style={{ flexGrow: stack[cause], background: causeColor(cause) }} />)}
      </div>
      <table>
        <tbody>
          {present.map(({ cause, label, mark, meaning }) => (
            <tr key={cause} title={meaning}>
              <th scope="row"><i className="key" style={{ background: causeColor(cause), color: `var(--on-cause-${cause})` }} aria-hidden="true">{mark}</i>{label}</th>
              <td>{count(stack[cause])}</td>
              <td>{percent(stack[cause], cycle)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}

export function Registers({ view }: { view: View }) {
  const [decimal, setDecimal] = useState(false)
  const [previous, setPrevious] = useState<{ now: number[]; before: number[] }>({ now: view.regs, before: view.regs })
  if (previous.now !== view.regs) setPrevious({ now: view.regs, before: previous.now })
  return (
    <section className="registers" aria-labelledby="registers-title">
      <h2 id="registers-title">Registers</h2>
      <label className="check"><input type="checkbox" checked={decimal} onChange={(e) => { setDecimal(e.target.checked) }} /> Decimal</label>
      <dl>
        {view.regs.map((value, i) => (
          <div key={i} className={value !== previous.before[i] ? 'changed' : value === 0 ? 'zero' : undefined}>
            <dt title={`x${i}`}>{REGISTER_NAMES[i]}</dt>
            <dd>{decimal ? value | 0 : hex(value)}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

interface MemoryProps {
  start: number
  bytes: number[]
  onStart: (start: number) => void
}

export function MemoryView({ start, bytes, onStart }: MemoryProps) {
  const [text, setText] = useState(hex(start))
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => { if (document.activeElement !== field.current) setText(hex(start)) }, [start])
  const valid = /^(0x)?[0-9a-f]{1,8}$/i.test(text)
  const show = (address: number) => { onStart((address & ~15) >>> 0) }
  return (
    <section className="memory" aria-labelledby="memory-title">
      <h2 id="memory-title">Memory</h2>
      <form onSubmit={(e) => { e.preventDefault(); if (valid) show(parseInt(text, 16)) }}>
        <label>Address <input ref={field} value={text} aria-invalid={!valid} spellCheck={false} onChange={(e) => { setText(e.target.value) }} /></label>
        <button type="submit" disabled={!valid}>Show</button>
        <button type="button" onClick={() => { show(start - 256) }}>Earlier</button>
        <button type="button" onClick={() => { show(start + 256) }}>Later</button>
      </form>
      <div className="scroll-x" tabIndex={0} role="group" aria-label="Memory contents">
        <table>
          <tbody>
            {Array.from({ length: bytes.length / 16 }, (_, r) => (
              <tr key={r}>
                <th scope="row">{hex(start + r * 16)}</th>
                {[0, 4, 8, 12].map((w) => (
                  <td key={w}>{bytes.slice(r * 16 + w, r * 16 + w + 4).map((b) => hex(b, 2)).join(' ')}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
