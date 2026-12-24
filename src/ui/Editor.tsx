import { useRef } from 'react'
import type { Diagnostic } from '../core/index.ts'

interface Props {
  source: string
  diagnostics: Diagnostic[]
  /** Source line of the chosen instruction, or 0. */
  highlight: number
  onChange: (source: string) => void
}

export function Editor({ source, diagnostics, highlight, onChange }: Props) {
  const gutter = useRef<HTMLDivElement>(null)
  const text = useRef<HTMLTextAreaElement>(null)
  const bad = new Set(diagnostics.map((d) => d.line))
  const goTo = ({ line, column }: Diagnostic) => {
    const offset = source.split('\n').slice(0, line - 1).reduce((n, l) => n + l.length + 1, 0) + column - 1
    text.current?.focus()
    text.current?.setSelectionRange(offset, offset)
  }
  return (
    <div className="editor-box">
      <div className="editor">
        <div className="gutter" ref={gutter} aria-hidden="true">
          {source.split('\n').map((_, i) => (
            <div key={i} className={bad.has(i + 1) ? 'bad' : i + 1 === highlight ? 'here' : undefined}>{i + 1}</div>
          ))}
        </div>
        <textarea
          ref={text}
          aria-label="Assembly source"
          aria-invalid={diagnostics.length > 0}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          wrap="off"
          value={source}
          onChange={(event) => { onChange(event.target.value) }}
          onScroll={(event) => { if (gutter.current) gutter.current.scrollTop = event.currentTarget.scrollTop }}
        />
      </div>
      {diagnostics.length > 0 && (
        <ul className="diagnostics" role="alert">
          {diagnostics.slice(0, 5).map((d) => (
            <li key={`${d.line}:${d.column}`}>
              <button type="button" onClick={() => { goTo(d) }}>Line {d.line}</button> {d.message}
            </li>
          ))}
          {diagnostics.length > 5 && <li>and {diagnostics.length - 5} more</li>}
        </ul>
      )}
    </div>
  )
}
