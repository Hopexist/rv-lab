import type { CpiCause } from '../core/index.ts'

interface CauseInfo {
  cause: CpiCause
  label: string
  /** Shown in diagram cells, so that color is never the only sign. */
  mark: string
  meaning: string
}

/** In the order they are stacked, which keeps neighbors apart for color-blind readers too. */
export const CAUSE_INFO: readonly CauseInfo[] = [
  { cause: 'base', label: 'Useful work', mark: '', meaning: 'An instruction finished.' },
  { cause: 'id-redirect', label: 'Late jump target', mark: 'j', meaning: 'A jump or taken branch was only recognised once decoded.' },
  { cause: 'icache', label: 'Instruction cache', mark: 'i', meaning: 'Waiting for instructions from L2 or memory.' },
  { cause: 'load-use', label: 'Load-use', mark: 'u', meaning: 'Waiting one cycle for a value that was just loaded.' },
  { cause: 'serialize', label: 'Serialize', mark: 's', meaning: 'A CSR write, fence or trap emptied the pipeline.' },
  { cause: 'dcache', label: 'Data cache', mark: 'd', meaning: 'Waiting for data from L2 or memory.' },
  { cause: 'muldiv', label: 'Multiply, divide', mark: 'm', meaning: 'Arithmetic that takes several cycles.' },
  { cause: 'mispredict', label: 'Mispredict', mark: 'x', meaning: 'The CPU guessed a branch wrong and threw work away.' },
  { cause: 'startup', label: 'Startup', mark: '', meaning: 'Filling the empty pipeline at the beginning.' },
]

export const infoOf = (cause: CpiCause) => CAUSE_INFO.find((c) => c.cause === cause) as CauseInfo
export const causeColor = (cause: CpiCause) => `var(--cause-${cause})`
