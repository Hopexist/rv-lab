import type { PredictorKind } from '../core/index.ts'

export const PREDICTOR_NAMES: Record<PredictorKind, string> = {
  'not-taken': 'Always not taken',
  btfn: 'Backward taken',
  'one-bit': '1-bit',
  bimodal: '2-bit bimodal',
  local: 'Two-level local',
  gshare: 'Gshare',
  tournament: 'Tournament',
  perceptron: 'Perceptron',
  tage: 'TAGE-lite',
  perfect: 'Perfect (upper bound)',
}

export const REGISTER_NAMES = [
  'zero', 'ra', 'sp', 'gp', 'tp', 't0', 't1', 't2', 's0', 's1', 'a0', 'a1', 'a2', 'a3', 'a4', 'a5',
  'a6', 'a7', 's2', 's3', 's4', 's5', 's6', 's7', 's8', 's9', 's10', 's11', 't3', 't4', 't5', 't6',
]

export const hex = (n: number, digits = 8) => (n >>> 0).toString(16).padStart(digits, '0')
export const count = (n: number) => n.toLocaleString('en-US')
export const percent = (part: number, whole: number) => (whole ? `${((100 * part) / whole).toFixed(1)}%` : '–')
