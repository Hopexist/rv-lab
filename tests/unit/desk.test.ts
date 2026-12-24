import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { describe, expect, test } from 'vitest'
import { defaultCaches } from '../../src/core/index.ts'
import { latestAccess, markOf } from '../../src/ui/access.ts'
import { App } from '../../src/ui/App.tsx'
import { CACHE_TOUR, Desk, SMALL_CACHES } from '../../src/ui/desk.ts'
import { EXAMPLE, PROGRAMS } from '../../src/ui/programs.ts'
import { decodeShare, encodeShare, siteConfig } from '../../src/ui/share.ts'
import { createHandler } from '../../src/worker/protocol.ts'
import type { CacheView, View } from '../../src/worker/session.ts'

/** The page with the real simulator, which here answers in the same thread. `settle` lets it finish. */
function open(fragment = '') {
  const waiting: (() => void)[] = []
  const shared = decodeShare(fragment)
  const desk = new Desk((receive) => {
    const handle = createHandler((update) => waiting.push(() => { receive(update) }), (next) => waiting.push(next), () => 0)
    return (request) => { waiting.push(() => { handle(request) }) }
  }, shared, fragment && !shared ? 'This link is damaged' : '')
  const settle = () => { for (let next = waiting.shift(); next; next = waiting.shift()) next() }
  settle()
  // React splits text with comments, and escapes quotes.
  const text = () => renderToString(createElement(App, { desk })).replace(/<!-- -->|<\/?code>/g, '')
  const view = () => desk.get().sim?.view as View
  return { desk, settle, text, view }
}

const BNEZ = 'bnez s1, next was mispredicted'
/** la is two instructions, two times li makes 4, and the loop from lw to bnez makes 11. The 12th is the first to be thrown away. */
const OPENING = { seq: 12, cycle: 16 }
const endless = 'loop: addi a0, a0, 1\n j loop\n'
const calm = 'li a0, 0\nli a7, 93\necall\n'

describe('the opening', () => {
  test('runs the example and explains its first mispredict in the words of the program', () => {
    const { desk, text, view } = open()
    expect(view().halted).toBe('Finished with exit code 0')
    expect(desk.get().selected).toEqual(OPENING)
    expect(desk.get().sim?.explanation).toMatch(/was mispredicted\. .* so 4 cycles/)
    expect(text()).toContain(BNEZ)
    expect(text()).toContain('Finished with exit code 0')
  })

  test('says nothing about mispredicts for a program without any, until asked', () => {
    const { desk, settle } = open(encodeShare({ source: calm, config: siteConfig }))
    expect(desk.get()).toMatchObject({ selected: null, message: '' })
    desk.nextMispredict()
    settle()
    expect(desk.get().message).toContain('No mispredicts so far')
  })
})

describe('an assembly error', () => {
  test('names the line, keeps the last run on screen and goes away once fixed', () => {
    const { desk, settle, text, view } = open()
    desk.edit('li a0, 0\naddd a0, a0, 1\n')
    desk.toggleRun()
    settle()
    expect(desk.get().diagnostics[0]).toMatchObject({ line: 2 })
    expect(text()).toContain('Line 2 does not assemble')
    expect(text()).toContain('Go to line 2')
    // Nothing on screen may ask for something that cannot work now.
    expect(text()).toContain('Fix the program and run it')
    expect(text()).not.toContain('Choose any cell')
    expect(view().cycle).toBe(97)
    expect(desk.get().listing?.lines).toHaveLength(PROGRAMS.get(EXAMPLE)?.trimEnd().split('\n').length as number)

    desk.edit(calm)
    desk.toggleRun()
    settle()
    expect(desk.get().diagnostics).toEqual([])
    expect(text()).not.toContain('does not assemble')
    expect(view().halted).toBe('Finished with exit code 0')
  })

  test('leaves the time controls without effect', () => {
    const { desk, settle, view } = open()
    desk.edit('nonsense')
    desk.toggleRun()
    settle()
    desk.move({ type: 'reset' })
    desk.nextMispredict()
    settle()
    expect(view().cycle).toBe(97)
    expect(desk.get().message).toBe('')
  })
})

describe('a change of settings', () => {
  test('returns to an explained mispredict, however often it is made', () => {
    const { desk, settle, text } = open()
    for (const [frontEndDepth, lost] of [[7, 9], [0, 2], [3, 5]] as const) {
      desk.configure({ ...desk.get().config, frontEndDepth })
      settle()
      expect(desk.get().selected).not.toBeNull()
      expect(text()).toContain(BNEZ)
      expect(text()).toContain(`${lost} cycles went to the wrong path`)
    }
  })

  test('comes back to the same cycle if the program was paused there', () => {
    const { desk, settle, view } = open()
    desk.move({ type: 'go-to', cycle: 40 })
    settle()
    desk.configure({ ...desk.get().config, frontEndDepth: 4 })
    settle()
    expect(view()).toMatchObject({ cycle: 40, halted: null })
    expect(desk.get().selected).not.toBeNull()
  })

  test('is not confused by news of the old run that was still on its way', () => {
    const { desk, settle, text } = open()
    for (const cycle of [40, 41]) desk.move({ type: 'go-to', cycle })
    desk.configure({ ...desk.get().config, frontEndDepth: 7 })
    settle()
    expect(text()).toContain('9 cycles went to the wrong path')
  })

  test('stays at the start if the program was there', () => {
    const { desk, settle, view } = open()
    desk.move({ type: 'reset' })
    settle()
    desk.configure({ ...desk.get().config, ras: 0 })
    settle()
    expect(view().cycle).toBe(0)
  })
})

describe('a share link', () => {
  test('opens the program and the settings it was made with, on an explained mispredict', () => {
    const source = PROGRAMS.get('short-loops') as string
    const config = { ...siteConfig, frontEndDepth: 5, predictor: { kind: 'gshare', bytes: 1024 } } as const
    const { desk, text } = open(encodeShare({ source, config }))
    expect(desk.get()).toMatchObject({ source, config, program: '' })
    expect(desk.get().sim?.explanation).toContain('was mispredicted')
    expect(text()).toContain('Gshare, 1 KiB')
    expect(text()).toContain('your program')
  })

  test('that is damaged says so and shows the example', () => {
    const { desk, text } = open(encodeShare({ source: calm, config: siteConfig }).slice(0, 40))
    expect(desk.get().program).toBe(EXAMPLE)
    expect(text()).toContain('This link is damaged')
    expect(text()).toContain(BNEZ)
  })

  test('with a program that does not assemble shows the error', () => {
    const { text } = open(encodeShare({ source: 'oops', config: siteConfig }))
    expect(text()).toContain('Line 1 does not assemble')
  })
})

describe('the Caches screen', () => {
  test('opens where the sentence, the marks and the key agree, and gives the example back', () => {
    const { desk, settle, text, view } = open()
    desk.open('Caches')
    settle()
    const { caches, cycle } = view()
    const access = latestAccess(caches)
    expect(cycle).toBe(CACHE_TOUR.cycle)
    expect(access).toEqual({ cycle, cache: 'L1D', line: access?.line, hit: false, l2Hit: true })
    // One line is marked in each of the two caches this access went to.
    const marks = caches.map((c) => Array.from(c.state, (_, i) => markOf(c, i, access)).filter((m) => m))
    expect(marks).toEqual([[], ['miss'], ['hit']])
    expect(text()).toContain(`In cycle 123,800 the data cache was asked for the line at ${((access?.line as number) * 16 >>> 0).toString(16)} and did not have it. L2 did`)
    expect(text().match(/data-mark="\w+"[^>]*data-address/g)).toHaveLength(2)
    expect(text()).toContain('Dirty, newer than memory')
    // A 16-byte line ends at its last byte, not at the first one of the next line.
    expect(text()).toContain('holds 801001c0 to 801001cf')

    desk.open('Pipeline')
    settle()
    expect(desk.get()).toMatchObject({ program: EXAMPLE, config: siteConfig, selected: OPENING })
    expect(text()).toContain(BNEZ)
  })

  test('marks an L2 line only if the latest access went there', () => {
    const cache = (name: string, ...events: CacheView['events']) => ({ name, events, state: [1], lines: [5] }) as unknown as CacheView
    const l1 = cache('L1D', { cycle: 3, kind: 'miss', line: 5 }, { cycle: 10, kind: 'miss', line: 5 })
    for (const [cycle, line, l2Hit] of [[10, 5, true], [3, 5, null], [10, 6, null]] as const) {
      const l2 = cache('L2', { cycle, kind: 'hit', line })
      const access = latestAccess([l1, l2])
      expect(access).toMatchObject({ cycle: 10, line: 5, l2Hit })
      expect(markOf(l2, 0, access)).toBe(l2Hit ? 'hit' : null)
    }
  })

  test('explains the D mark only while a dirty line is shown', () => {
    const { desk, settle, text, view } = open(encodeShare({ source: calm, config: { ...siteConfig, caches: SMALL_CACHES } }))
    desk.open('Caches')
    settle()
    expect(view().caches.some((c) => c.state.includes(2))).toBe(false)
    expect(text()).not.toContain('Dirty')
  })

  test('Next mispredict leads to the Pipeline screen and keeps the program it was asked about', () => {
    const { desk, settle, text } = open()
    desk.open('Caches')
    settle()
    expect(text()).toContain('>Next mispredict<')
    desk.nextMispredict()
    settle()
    expect(desk.get()).toMatchObject({ tab: 'Pipeline', program: CACHE_TOUR.program, config: { caches: SMALL_CACHES } })
    expect(desk.get().sim?.explanation).toContain('was mispredicted')
    desk.open('Predictors')
    settle()
    expect(desk.get().program).toBe(CACHE_TOUR.program)
  })

  test('never shows the old caches as the result of a new size', () => {
    const { desk, settle } = open()
    desk.open('Caches')
    settle()
    desk.showMemory(0x80100040) // Leaves news of the old run on its way.
    desk.configure({ ...desk.get().config, caches: defaultCaches })
    const shown = new Set<number | undefined>()
    desk.subscribe(() => {
      const { seeking, sim } = desk.get()
      if (seeking === null) shown.add(sim?.view.caches[0]?.lineBytes)
    })
    settle()
    expect([...shown]).toEqual([64])
  })

  test('keeps the reader’s own program, and settings changed while there', () => {
    const { desk, settle } = open(encodeShare({ source: calm, config: siteConfig }))
    desk.open('Caches')
    settle()
    expect(desk.get()).toMatchObject({ source: calm, config: { caches: SMALL_CACHES } })
    desk.configure({ ...desk.get().config, ras: 0 })
    settle()
    desk.open('Pipeline')
    settle()
    expect(desk.get().config).toMatchObject({ ras: 0, caches: SMALL_CACHES })
  })

  test('does not throw away an edit that was not run yet', () => {
    const { desk, settle } = open()
    desk.edit(endless)
    desk.open('Caches')
    settle()
    expect(desk.get().source).toBe(endless)
    expect(desk.get().config.caches).toBeNull()
  })
})
