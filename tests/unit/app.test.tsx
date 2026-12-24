import { renderToString } from 'react-dom/server'
import { expect, test } from 'vitest'
import { App } from '../../src/ui/App.tsx'

test('placeholder page renders its heading', () => {
  expect(renderToString(<App />)).toContain('<h1>rv-lab</h1>')
})
