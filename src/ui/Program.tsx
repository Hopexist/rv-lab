import type { Listing } from './listing.ts'
import { Editor, type EditorProps } from './Editor.tsx'

interface Props extends Omit<EditorProps, 'highlight'> {
  listing: Listing | null
  open: boolean
  edited: boolean
  /** Source lines of the instructions the explanation is about, and of the one that caused it. */
  here: Set<number>
  culprit: number | undefined
  onOpen: () => void
  onClose: () => void
}

/** The program for reading, with comments that wrap, and the editor in its place when it is being changed. */
export function Program({ listing, open, edited, here, culprit, onOpen, onClose, ...editor }: Props) {
  return (
    <section className="program" aria-labelledby="program-title">
      <header>
        <h2 id="program-title">Program</h2>
        {(edited || !editor.diagnostics.length) && <button type="button" onClick={open ? onClose : onOpen}>{!open ? 'Edit' : edited ? 'Assemble and run' : 'Done'}</button>}
      </header>
      {open || !listing
        ? <Editor {...editor} highlight={edited ? 0 : ([...here][0] ?? 0)} />
        : (
          <ol className="listing" tabIndex={0} aria-label="Program listing">
            {listing.lines.map(({ number, code, comment }) => (
              <li key={number} data-line={number === culprit ? 'culprit' : here.has(number) ? 'here' : undefined}>
                <span className="number">{number}</span>
                <span className="text">{code && <code>{code}</code>}{comment && <em>{comment}</em>}</span>
              </li>
            ))}
          </ol>
        )}
    </section>
  )
}
