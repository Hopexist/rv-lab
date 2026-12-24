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
createRoot(root).render(
  <StrictMode>
    <App shared={shared} />
  </StrictMode>,
)
