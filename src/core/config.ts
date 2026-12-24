export interface MachineConfig {
  /** Extra fetch stages (F in the timing contract), 0 to 15. */
  frontEndDepth: number
  /** A run that reaches this many cycles stops without halting. */
  maxCycles: number
}

export const defaultConfig: MachineConfig = {
  frontEndDepth: 0,
  maxCycles: 100_000_000,
}

/** Throws a RangeError naming the first bad setting. */
export function validateConfig(config: MachineConfig): void {
  const whole = (name: keyof MachineConfig, min: number, max: number) => {
    const value = config[name]
    if (!Number.isInteger(value) || value < min || value > max) {
      throw new RangeError(`${name} must be a whole number from ${min} to ${max}, got ${value}`)
    }
  }
  whole('frontEndDepth', 0, 15)
  whole('maxCycles', 1, 2 ** 31 - 1)
}
