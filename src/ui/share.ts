import { defaultConfig, validateConfig, type MachineConfig } from '../core/index.ts'

export interface Shared {
  source: string
  config: MachineConfig
}

/** The program and settings as text for the part of the URL after #, which is never sent to a server. */
export function encodeShare({ source, config }: Shared): string {
  const bytes = new TextEncoder().encode(JSON.stringify({ source, config }))
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
}

/** Returns null for anything that is not a valid link. The link may come from anyone, so everything is checked. */
export function decodeShare(fragment: string): Shared | null {
  try {
    const binary = atob(fragment.replaceAll('-', '+').replaceAll('_', '/'))
    const text = new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0)))
    const { source, config } = JSON.parse(text) as Shared
    if (typeof source !== 'string') return null
    // Our own limit applies, whatever the link says, or one could ask for an endless run.
    const checked = { ...config, maxCycles: SITE_MAX_CYCLES }
    validateConfig(checked)
    return { source, config: checked }
  } catch {
    return null
  }
}

/** Long enough for every kernel, short enough that an endless loop stops within a minute. */
export const SITE_MAX_CYCLES = 20_000_000

export const siteConfig: MachineConfig = {
  ...defaultConfig,
  frontEndDepth: 2,
  predictor: { kind: 'bimodal', bytes: 4096 },
  btb: { entries: 512, ways: 4 },
  ras: 16,
  maxCycles: SITE_MAX_CYCLES,
}
