/** CPI-stack causes, in the order they are stored. Every cycle is charged to exactly one. */
export const CAUSES = [
  'base', 'startup', 'load-use', 'muldiv', 'mispredict', 'id-redirect', 'icache', 'dcache', 'serialize',
] as const
export type CpiCause = (typeof CAUSES)[number]

/** Indexes into CAUSES. */
export const Bubble = {
  BASE: 0, STARTUP: 1, LOAD_USE: 2, MULDIV: 3, MISPREDICT: 4, ID_REDIRECT: 5, ICACHE: 6, DCACHE: 7, SERIALIZE: 8,
} as const
export type Bubble = (typeof Bubble)[keyof typeof Bubble]
