import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { CAUSES } from '../../src/core/index.ts'

const css = readFileSync(new URL('../../src/ui/tokens.css', import.meta.url), 'utf8')
const read = (selector: string) => {
  const start = css.indexOf(selector)
  const block = css.slice(css.indexOf('{', start) + 1, css.indexOf('}', start))
  return new Map([...block.matchAll(/(--[\w-]+):\s*(#[0-9a-f]{6});/g)].map((m) => [m[1] as string, m[2] as string]))
}
const light = read(':root {')
const systemDark = read(":root:not([data-theme='light'])")
const dark = read(":root[data-theme='dark']")

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m) as [number, number]
  return (x + 0.05) / (y + 0.05)
}

test('choosing dark gives the same colors as a dark system', () => {
  expect(dark.size).toBeGreaterThan(30)
  expect(dark).toEqual(systemDark)
})

describe.each([['light', light], ['dark', new Map([...light, ...dark])]])('%s text meets WCAG AA', (_, tokens) => {
  test.each([
    ...['--surface', '--page', '--tint'].flatMap((bg) => [['--ink', bg], ['--ink-2', bg], ['--accent', bg]]),
    ['--on-accent', '--accent'], ['--on-accent', '--accent-hover'], ['--bad-ink', '--bad-tint'], ['--bad-ink', '--surface'],
    ...['IF', 'F', 'ID', 'EX'].map((s) => ['--on-stage', `--stage-${s}`]),
    ['--on-stage-MEM', '--stage-MEM'], ['--on-stage-WB', '--stage-WB'],
    // Useful work has no letter, so its color carries no text.
    ...CAUSES.filter((c) => c !== 'base').map((c) => [`--on-cause-${c}`, `--cause-${c}`]),
  ])('%s on %s', (ink, background) => {
    expect(contrast(tokens.get(ink as string) as string, tokens.get(background as string) as string)).toBeGreaterThanOrEqual(4.5)
  })
})
