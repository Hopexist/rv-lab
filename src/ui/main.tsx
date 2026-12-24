import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App.tsx'
import { decodeShare } from './share.ts'
import { applySavedTheme } from './useTheme.ts'
import './tokens.css'
import './app.css'

const root = document.getElementById('root')
if (!root) throw new Error('Missing #root element')

const shared = decodeShare(location.hash.slice(1))
applySavedTheme()
const page = createRoot(root)
const mockup = /\/design\/(a|b|c|caches)\/?$/.exec(location.pathname)?.[1]
if (mockup) {
  void import('./design/Design.tsx').then(({ DESIGNS }) => {
    const Mockup = DESIGNS[mockup as keyof typeof DESIGNS]
    page.render(<StrictMode><Mockup /></StrictMode>)
  })
} else {
  page.render(
    <StrictMode>
      <App shared={shared} />
    </StrictMode>,
  )
}
